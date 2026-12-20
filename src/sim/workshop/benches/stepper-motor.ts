import { rad } from "../../common";
import { arrow, circle, line, rect, text } from "../shapes";
import {
  check,
  choice,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
  type Vec,
} from "../types";

// A two-phase hybrid stepper with Nr rotor teeth. With x = Nr·θ the
// electrical rotor angle and phase currents a, b as fractions of rated
// current, the torque of the MathWorks Stepper Motor block (detent torque
// and core loss left out) is
//
//   T = T_hold·(−a·sin x + b·cos x)
//
// so one electrical cycle is four full steps and one rotor tooth pitch.
// The rotor obeys J·θ″ = T − B·θ′ − T_load, where T_load is a constant
// torque that opposes forward motion, such as a hanging weight.
export type Stepper = {
  teeth: number; // Nr. 50 teeth give 200 full steps per turn.
  hold_Nm: number; // holding torque with one phase at rated current
  inertia_kgm2: number; // rotor plus load
  damping: number; // viscous, N·m·s/rad
  load_Nm: number;
};

export const modes = ["one", "two", "half"] as const;
export type Mode = (typeof modes)[number];

// Phase currents step by step. Half stepping interleaves the other two.
const tables: Record<Mode, [number, number][]> = {
  one: [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ],
  two: [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ],
  half: [
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
  ],
};

export function excitation(mode: Mode, step: number) {
  const table = tables[mode];
  const [a, b] = table[((step % table.length) + table.length) % table.length];
  return { a, b, strength: Math.hypot(a, b), angle: Math.atan2(b, a) };
}

export const stepsPerTurn = (m: Stepper, mode: Mode) =>
  m.teeth * tables[mode].length;

export const stepperTorque = (m: Stepper, a: number, b: number, x: number) =>
  m.hold_Nm * (-a * Math.sin(x) + b * Math.cos(x));

// Electrical lag behind the commanded angle at rest under load.
// Without a solution the load exceeds the holding torque.
export function staticLag(load_Nm: number, hold_Nm: number) {
  const ratio = hold_Nm > 0 ? load_Nm / hold_Nm : Infinity;
  return ratio < 1 ? Math.asin(Math.max(-1, ratio)) : Math.PI / 2;
}

// Small-oscillation frequency about the loaded rest position, rad/s.
export function naturalFrequency(m: Stepper, strength = 1) {
  const lag = staticLag(m.load_Nm, strength * m.hold_Nm);
  return Math.sqrt(
    (m.teeth * strength * m.hold_Nm * Math.cos(lag)) / m.inertia_kgm2,
  );
}

// Rest position by relaxation: follow the net torque downhill, without
// inertia, until it vanishes. Independent of the asin formula.
export function relaxedLag(load_Nm: number, hold_Nm: number) {
  let x = 0;
  for (let i = 0; i < 4000; i++)
    x += (0.5 * (-hold_Nm * Math.sin(x) - load_Nm)) / hold_Nm;
  return -x;
}

// Walks a step sequence through its rest positions with no load, always
// moving to the nearest stable position of the new excitation. Returns
// the rotor's total travel in mechanical radians.
export function walk(m: Stepper, mode: Mode, steps: number) {
  let x = excitation(mode, 0).angle,
    start = x;
  for (let n = 1; n <= steps; n++) {
    const target = excitation(mode, n).angle;
    let move = target - (x % (2 * Math.PI));
    move -= 2 * Math.PI * Math.round(move / (2 * Math.PI));
    x += move;
  }
  return (x - start) / m.teeth;
}

type Sample = { t: number; x: number; w: number; command: number };

// Fourth-order Runge–Kutta in the electrical angle x. `schedule` gives the
// step index at time t. Integration stops following once the rotor is
// more than four cycles from its command, which means it has lost step.
export function simulate(
  m: Stepper,
  mode: Mode,
  schedule: (t: number) => number,
  x0: number,
  duration: number,
  samples: number,
  substeps: number,
) {
  const k = m.teeth / m.inertia_kgm2,
    c = m.damping / m.inertia_kgm2;
  const scale = Math.sqrt(k * m.hold_Nm); // no-load natural frequency
  let x = x0,
    w = 0,
    lost = false,
    settled = false,
    dissipated_J = 0,
    command = excitation(mode, schedule(0)).angle,
    last = schedule(0);
  const dt = duration / (samples * substeps);
  const out: Sample[] = [{ t: 0, x, w, command }];
  for (let i = 1; i <= samples; i++) {
    for (let j = 0; j < substeps; j++) {
      const t = ((i - 1) * substeps + j) * dt;
      const step = schedule(t);
      if (step !== last) {
        // Unwrap the commanded angle so it keeps counting upwards.
        let move = excitation(mode, step).angle - (command % (2 * Math.PI));
        move -= 2 * Math.PI * Math.round(move / (2 * Math.PI));
        if (move < 0) move += 2 * Math.PI;
        command += move;
        last = step;
        settled = false;
      }
      if (lost || settled) continue;
      const e = excitation(mode, step);
      const acc = (px: number, pw: number) =>
        k * (stepperTorque(m, e.a, e.b, px) - m.load_Nm) - c * pw;
      const a1 = acc(x, w),
        a2 = acc(x + 0.5 * dt * w, w + 0.5 * dt * a1),
        a3 = acc(x + 0.5 * dt * (w + 0.5 * dt * a1), w + 0.5 * dt * a2),
        a4 = acc(x + dt * (w + 0.5 * dt * a2), w + dt * a3);
      const before = w;
      x += dt * (w + (dt * (a1 + a2 + a3)) / 6);
      w += (dt * (a1 + 2 * a2 + 2 * a3 + a4)) / 6;
      // Loss in the damper, B·θ′², with θ′ = w/Nr.
      dissipated_J +=
        (0.5 * dt * m.damping * (before * before + w * w)) / m.teeth ** 2;
      if (Math.abs(x - command) > 8 * Math.PI) lost = true;
      // At rest nothing changes until the next step, so skip ahead.
      settled = Math.abs(w) < 1e-7 * scale && Math.abs(a4) < 1e-7 * scale ** 2;
    }
    out.push({ t: i * substeps * dt, x, w, command });
  }
  return { samples: out, lost, dissipated_J };
}

// Stored energy: kinetic, magnetic and the work done against the load.
export function energy_J(
  m: Stepper,
  e: { a: number; b: number },
  x: number,
  w: number,
) {
  return (
    0.5 * m.inertia_kgm2 * (w / m.teeth) ** 2 -
    (m.hold_Nm / m.teeth) * (e.a * Math.cos(x) + e.b * Math.sin(x)) +
    (m.load_Nm * x) / m.teeth
  );
}

export function restAngle(m: Stepper, mode: Mode, step: number) {
  const e = excitation(mode, step);
  return e.angle - staticLag(m.load_Nm, e.strength * m.hold_Nm);
}

// One step from rest at step `from`, watched for eight no-load periods.
export function singleStep(m: Stepper, mode: Mode, from = 0) {
  const period =
    (2 * Math.PI) / Math.sqrt((m.teeth * m.hold_Nm) / m.inertia_kgm2);
  return simulate(
    m,
    mode,
    () => from + 1,
    restAngle(m, mode, from),
    8 * period,
    320,
    5,
  );
}

// A step starts forwards only if the next excitation, applied at the
// present rest position, out-pulls the load. On the static torque curves
// that is the crossover of adjacent steps.
export function canStart(m: Stepper, mode: Mode) {
  return tables[mode].every(([a, b], n) => {
    if (m.load_Nm >= Math.hypot(a, b) * m.hold_Nm) return false;
    const next = excitation(mode, n + 1);
    return stepperTorque(m, next.a, next.b, restAngle(m, mode, n)) > m.load_Nm;
  });
}

// Largest load the sequence can step against from rest, by bisection.
export function startLimit(m: Stepper, mode: Mode) {
  let low = 0,
    high =
      m.hold_Nm * Math.min(...tables[mode].map(([a, b]) => Math.hypot(a, b)));
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (canStart({ ...m, load_Nm: mid }, mode)) low = mid;
    else high = mid;
  }
  return low;
}

// Period of a small undamped swing about the loaded rest position.
export function measuredFrequency(m: Stepper, mode: Mode) {
  const free = { ...m, damping: 0 };
  const expected = naturalFrequency(m, excitation(mode, 0).strength);
  if (!(expected > 0)) return 0;
  const rest = restAngle(m, mode, 0);
  const run = simulate(
    free,
    mode,
    () => 0,
    rest + 0.01,
    (2.6 * 2 * Math.PI) / expected,
    2600,
    1,
  ).samples;
  const crossings: number[] = [];
  for (let i = 1; i < run.length; i++) {
    const a = run[i - 1].x - rest,
      b = run[i].x - rest;
    if (a < 0 && b >= 0)
      crossings.push(run[i - 1].t + ((run[i].t - run[i - 1].t) * -a) / (b - a));
  }
  return crossings.length > 1
    ? (2 * Math.PI) / (crossings[1] - crossings[0])
    : 0;
}

const runSteps = 16;
const modeOf = (p: Params): Mode => modes[p.mode];
const stepperOf = (p: Params): Stepper => {
  const teeth = p.steps === 1 ? 100 : 50,
    inertia_kgm2 = (p.inertia + p.loadj) * 1e-7, // g·cm² to kg·m²
    hold_Nm = p.hold;
  return {
    teeth,
    hold_Nm,
    inertia_kgm2,
    // Damping ratio defined on the no-load, one-phase stiffness Nr·T_hold.
    damping: 2 * p.zeta * Math.sqrt(teeth * hold_Nm * inertia_kgm2),
    load_Nm: p.load,
  };
};

function compute(p: Params) {
  const m = stepperOf(p),
    mode = modeOf(p);
  const table = tables[mode];
  const weakest = Math.min(...table.map(([a, b]) => Math.hypot(a, b))),
    strongest = Math.max(...table.map(([a, b]) => Math.hypot(a, b)));
  const pulledOut = m.load_Nm >= weakest * m.hold_Nm;
  const limit = startLimit(m, mode);
  const stuck = !pulledOut && !canStart(m, mode);
  const step = singleStep(m, mode);
  // A run of steps at the chosen rate, sampled 20 times per step.
  const period = 1 / p.rate;
  const natural =
    (2 * Math.PI) / Math.sqrt((m.teeth * m.hold_Nm) / m.inertia_kgm2);
  const substeps = Math.min(
    400,
    Math.max(4, Math.ceil((60 * period) / 20 / natural)),
  );
  const run = simulate(
    m,
    mode,
    (t) => Math.min(runSteps, Math.floor(t / period + 1e-9)),
    restAngle(m, mode, 0),
    (runSteps + 4) * period,
    20 * (runSteps + 4),
    substeps,
  );
  const end = run.samples.at(-1)!;
  // A shortfall of a whole electrical cycle is four full steps lost.
  const cycles = Math.round(
    (end.command -
      staticLag(m.load_Nm, excitation(mode, runSteps).strength * m.hold_Nm) -
      end.x) /
      (2 * Math.PI),
  );
  return {
    m,
    mode,
    weakest,
    strongest,
    pulledOut,
    limit,
    stuck, // holds the load but cannot step against it
    step,
    run,
    lostSteps: run.lost || pulledOut ? runSteps : cycles * table.length,
    stepAngle_deg: 360 / stepsPerTurn(m, mode),
  };
}
let memo: { key: string; value: ReturnType<typeof compute> } | undefined;
function state(p: Params) {
  const key = JSON.stringify(p);
  if (memo?.key !== key) memo = { key, value: compute(p) };
  return memo.value;
}

// Overshoot and settling of the single-step response.
function stepShape(s: ReturnType<typeof compute>) {
  const { m, mode, step } = s;
  const from = restAngle(m, mode, 0);
  let to = restAngle(m, mode, 1);
  while (to < from) to += 2 * Math.PI;
  const size = to - from;
  const peakX = Math.max(...step.samples.map((v) => v.x));
  let settled = 0;
  for (const v of step.samples)
    if (Math.abs(v.x - to) > 0.05 * size) settled = v.t;
  return {
    from,
    to,
    size,
    overshoot: step.lost ? 0 : Math.max(0, (peakX - to) / size),
    settled_s: settled,
  };
}

const fixed = (v: number, digits = 2) => v.toFixed(digits);
const mech = (m: Stepper, x: number) => x / m.teeth / rad; // degrees

export function stepFrame(s: ReturnType<typeof state>, phase: number) {
  const { m, mode } = s;
  const table = tables[mode];
  // One electrical cycle per loop: four full steps or eight half steps.
  const index = Math.min(table.length - 1, Math.floor(phase * table.length));
  const within = phase * table.length - index;
  const e = excitation(mode, index);
  // The rotor's position replays the single-step response for each
  // step, scaled to that step's size and eased to rest so the loop closes.
  const shape = stepShape(s);
  const sample =
    s.step.samples[
      Math.min(
        s.step.samples.length - 1,
        Math.floor(within * s.step.samples.length),
      )
    ];
  const lagNow = staticLag(m.load_Nm, e.strength * m.hold_Nm);
  const rest = e.angle - lagNow;
  let size = rest - restAngle(m, mode, index - 1);
  size -= 2 * Math.PI * Math.floor(size / (2 * Math.PI));
  const settle = Math.min(1, 4 * (1 - within));
  const x = s.pulledOut
    ? excitation(mode, 0).angle - Math.PI / 2
    : s.stuck
      ? restAngle(m, mode, 0)
      : rest + (settle * size * (sample.x - shape.to)) / shape.size;
  return { e, x, lagNow, index };
}

export const stepperMotor: Bench = {
  id: "stepper-motor",
  name: "Hybrid stepper motor",
  family: "Motors and drives",
  question:
    "How far does a load pull a stepper motor off its step, and when does it lose the step altogether?",
  summary:
    "Add load torque and watch the rotor sag behind the commanded position until it lets go at the holding torque. Then set the step rate near the natural frequency and see the rotor ring instead of settling.",
  source: {
    label: "MathWorks · Stepper Motor",
    url: "https://www.mathworks.com/help/simscape-electrical/ref/steppermotor.html",
  },
  period_s: 6,
  limits: [
    "Phase currents switch instantly to their rated values. Winding inductance and back EMF, which make the available torque fall as the step rate rises, are left out, so there is no pull-out curve against speed.",
    "Torque is a pure sinusoid in rotor angle. Detent torque, tooth harmonics and microstepping are not modelled.",
    "The load is a constant torque that opposes forward motion, plus viscous damping set by a damping ratio. Dry friction is not modelled.",
    "The default 0.40 N·m holding torque and 57 g·cm² rotor inertia are assumed values of the order of a small 42 mm frame motor, not a datasheet.",
  ],
  controls: [
    {
      title: "Drive",
      items: [
        choice("mode", "Step sequence", [
          "Full step, one phase on",
          "Full step, two phases on",
          "Half step",
        ]),
        control("rate", "Step rate", 120, 1, 2000, "steps/s"),
      ],
    },
    {
      title: "Motor",
      items: [
        choice("steps", "Full steps per turn", ["200 (1.8°)", "400 (0.9°)"]),
        control("hold", "Holding torque, one phase", 0.4, 0.1, 2, "N·m", 0.05),
        control("inertia", "Rotor inertia", 57, 10, 500, "g·cm²"),
        control("zeta", "Damping ratio", 0.1, 0.02, 1, "", 0.01),
      ],
    },
    {
      title: "Load",
      items: [
        control("load", "Load torque", 0.1, 0, 1, "N·m", 0.01),
        control("loadj", "Load inertia", 0, 0, 1000, "g·cm²", 10),
      ],
    },
  ],
  solve(p) {
    const s = state(p),
      { m, mode } = s;
    const lag = staticLag(m.load_Nm, s.weakest * m.hold_Nm);
    const shape = stepShape(s);
    const natural = naturalFrequency(m, s.weakest);
    return {
      readings: [
        {
          label: "Static error under load",
          value: lag / rad / m.teeth,
          unit: "°",
          digits: 3,
        },
        {
          label: "Static error, electrical",
          value: lag / rad,
          unit: "°",
          digits: 2,
        },
        { label: "Step angle", value: s.stepAngle_deg, unit: "°", digits: 2 },
        {
          label: "Holding torque, weakest step",
          value: s.weakest * m.hold_Nm,
          unit: "N·m",
          digits: 3,
        },
        {
          label: "Holding torque, strongest step",
          value: s.strongest * m.hold_Nm,
          unit: "N·m",
          digits: 3,
        },
        {
          label: "Largest load it can step against",
          value: s.limit,
          unit: "N·m",
          digits: 3,
        },
        {
          label: "Torque margin before pull-out",
          value: s.weakest * m.hold_Nm - m.load_Nm,
          unit: "N·m",
          digits: 3,
        },
        {
          label: "Natural frequency under load",
          value: natural / (2 * Math.PI),
          unit: "Hz",
          digits: 1,
        },
        {
          label: "Overshoot of one step",
          value: 100 * shape.overshoot,
          unit: "%",
        },
        {
          label: "Settled within 5% after",
          value: 1000 * shape.settled_s,
          unit: "ms",
          digits: 2,
        },
        {
          label: "Speed at this step rate",
          value: (p.rate * s.stepAngle_deg) / 6,
          unit: "rpm",
          digits: 1,
        },
        {
          label: "Steps per turn in this sequence",
          value: stepsPerTurn(m, mode),
          unit: "",
        },
        {
          label: "Steps lost in a run of " + runSteps,
          value: s.lostSteps,
          unit: "",
        },
      ],
      warning: s.pulledOut
        ? "The load exceeds the holding torque. The rotor is pulled out of step."
        : s.stuck
          ? "The motor holds this load but cannot step against it."
          : s.lostSteps !== 0
            ? "The rotor loses step at this rate."
            : undefined,
    };
  },
  plots(p) {
    const s = state(p),
      { m, mode } = s;
    // One electrical cycle of rotor angle, in mechanical degrees.
    const cycle = 360 / m.teeth;
    const angles = Array.from(
      { length: 121 },
      (_, i) => ((i - 60) * cycle) / 120,
    );
    const first = excitation(mode, 0),
      next = excitation(mode, 1);
    const lag = staticLag(m.load_Nm, first.strength * m.hold_Nm);
    const shape = stepShape(s);
    const start = s.run.samples[0].x;
    return [
      {
        title: "Holding torque around the commanded position",
        axis: "Rotor angle (°)",
        unit: "N·m",
        lines: [
          {
            label: "This step",
            points: angles.map((x) => ({
              x,
              y: -first.strength * m.hold_Nm * Math.sin(x * rad * m.teeth),
            })),
          },
          {
            label: "Next step",
            points: angles.map((x) => ({
              x,
              y: stepperTorque(
                m,
                next.a,
                next.b,
                first.angle + x * rad * m.teeth,
              ),
            })),
          },
          {
            label: "Load",
            points: angles.map((x) => ({ x, y: m.load_Nm })),
          },
        ],
        marker: { x: -lag / rad / m.teeth, label: "Rest position" },
      },
      {
        title: "One step from rest",
        axis: "Time (ms)",
        unit: "°",
        lines: [
          {
            label: "Rotor",
            points: s.step.samples.map((v) => ({
              x: 1000 * v.t,
              y: mech(m, v.x - shape.from),
            })),
          },
          {
            label: "Rest position",
            points: s.step.samples.map((v) => ({
              x: 1000 * v.t,
              y: mech(m, shape.size),
            })),
          },
        ],
      },
      {
        title: "A run of " + runSteps + " steps at " + p.rate + " steps/s",
        axis: "Time (ms)",
        unit: "°",
        lines: [
          {
            label: "Rotor",
            points: s.run.samples.map((v) => ({
              x: 1000 * v.t,
              y: mech(m, v.x - start),
            })),
          },
          {
            label: "Commanded",
            points: s.run.samples.map((v) => ({
              x: 1000 * v.t,
              y: mech(m, v.command - s.run.samples[0].command),
            })),
          },
        ],
      },
    ];
  },
  draw(p, phase) {
    const s = state(p),
      { m } = s;
    const { e, x, lagNow } = stepFrame(s, phase);
    const pitch = 12; // drawing units per rotor tooth pitch
    const shift = (x / (2 * Math.PI)) * pitch;
    const shapes: Shape[] = [rect(-98, 40, 196, 7, { fill: "dark" })];
    // Four stator pole groups, each a quarter tooth pitch further along.
    const names = ["A", "B", "A′", "B′"];
    for (let j = 0; j < 4; j++) {
      const centre = -72 + 48 * j + (pitch / 4) * j;
      // How strongly this pole group pulls the teeth of this end cap.
      const pull = Math.max(
        0,
        e.a * Math.cos((j * Math.PI) / 2) + e.b * Math.sin((j * Math.PI) / 2),
      );
      shapes.push(
        rect(centre - 15, 26, 30, 14, { fill: "metal" }),
        rect(centre - 18, 29, 36, 8, {
          fill: "field",
          opacity: 0.15 + 0.85 * Math.min(1, pull),
        }),
        text([centre, 50], names[j], pull > 0.01 ? "field" : "muted", 5),
      );
      for (const k of [-1, 0, 1])
        shapes.push(rect(centre + k * pitch - 3, 20, 6, 6, { fill: "metal" }));
    }
    // Rotor teeth of one end cap, unrolled.
    shapes.push(rect(-98, 2, 196, 8, { fill: "accent", opacity: 0.85 }));
    const offset = ((shift % pitch) + pitch) % pitch;
    for (let n = -9; n <= 8; n++) {
      const left = Math.max(-98, n * pitch + offset - 3),
        right = Math.min(98, n * pitch + offset + 3);
      if (right > left)
        shapes.push(rect(left, 10, right - left, 6, { fill: "accent" }));
    }
    shapes.push(
      text(
        [-98, -4],
        "rotor teeth, unrolled · one tooth pitch = " +
          fixed(360 / m.teeth, 1) +
          "°",
        "accent",
        4,
        "start",
      ),
    );

    // Electrical dial: where the stator pulls and where the rotor is.
    const dial: Vec = [70, -30],
      r = 17;
    const tip = (angle: number, length: number): Vec => [
      dial[0] + length * Math.cos(angle),
      dial[1] + length * Math.sin(angle),
    ];
    shapes.push(
      circle(dial, r, { stroke: "muted", width: 0.6 }),
      line([tip(Math.PI, r), tip(0, r)], {
        stroke: "muted",
        width: 0.4,
        dash: true,
      }),
      line([tip(-Math.PI / 2, r), tip(Math.PI / 2, r)], {
        stroke: "muted",
        width: 0.4,
        dash: true,
      }),
      arrow(dial, tip(e.angle, (r * e.strength) / Math.SQRT2), "field"),
      arrow(dial, tip(x, r * 0.92), "accent"),
      text(
        [dial[0] - r - 4, dial[1] - 4],
        "stator pull (electrical angle)",
        "field",
        4,
        "end",
      ),
      text(
        [dial[0] - r - 4, dial[1] - 12],
        s.pulledOut || s.stuck
          ? "rotor"
          : "rotor lags " + fixed(lagNow / rad, 1) + "° at rest",
        "accent",
        4,
        "end",
      ),
    );
    shapes.push(
      text(
        [-98, -20],
        s.pulledOut
          ? "pulled out of step"
          : s.stuck
            ? "holds, but cannot step"
            : "sag under load " + fixed(lagNow / rad / m.teeth, 3) + "°",
        s.pulledOut || s.stuck ? "hot" : "accent",
        6,
        "start",
      ),
    );
    return shapes;
  },
  checks(p) {
    const s = state(p),
      { m, mode } = s;
    // Out of step there is no rest position, so the static checks then
    // run at half the holding torque instead of the slider's load.
    const load = s.pulledOut ? 0.5 * s.weakest * m.hold_Nm : m.load_Nm;
    const held: Stepper = { ...m, load_Nm: load };
    const amplitude = s.weakest * m.hold_Nm;
    const closed = Math.asin(load / amplitude),
      relaxed = relaxedLag(load, amplitude);
    const reference: Stepper = { ...m, teeth: 50, load_Nm: 0 };
    const turn = walk(reference, "one", 200) / rad,
      here = walk(m, mode, stepsPerTurn(m, mode)) / rad;

    const formula = naturalFrequency(held, excitation(mode, 0).strength),
      measured = measuredFrequency(held, mode);

    // Largest torque over rotor angle with both phases at rated current.
    let both = 0;
    for (let i = 0; i < 7200; i++)
      both = Math.max(both, stepperTorque(m, 1, 1, (i * Math.PI) / 3600));

    // The energy check needs a step that settles, so it also falls back
    // to half the holding torque when the motor cannot step.
    const settles: Stepper = s.stuck
      ? { ...m, load_Nm: 0.5 * amplitude }
      : held;
    const step = s.pulledOut || s.stuck ? singleStep(settles, mode) : s.step;
    // One step simulated just below and just above the starting limit,
    // for both kinds of step in the sequence.
    const moved = (factor: number) =>
      [0, 1].map((from) => {
        const run = singleStep({ ...m, load_Nm: factor * s.limit }, mode, from);
        return run.samples.at(-1)!.x - run.samples[0].x;
      });
    const below = moved(0.95),
      above = moved(1.05);
    const first = step.samples[0],
      last = step.samples.at(-1)!;
    const after = excitation(mode, 1);
    const before_J = energy_J(settles, after, first.x, first.w),
      after_J = energy_J(settles, after, last.x, last.w);
    const scale = (m.hold_Nm / m.teeth) * after.strength;
    return [
      check(
        "A load torque below the holding torque displaces the rotor by the static angle asin(T_load/T_hold) in electrical terms; a step sequence of 200 full steps turns a 1.8° motor exactly once",
        near(relaxed, closed, 1e-9, 1e-12) &&
          Math.abs(turn - 360) < 1e-9 &&
          Math.abs(here - 360) < 1e-9,
        `${s.pulledOut ? "At half the holding torque, " : ""}${fixed(load, 3)} N·m against ${fixed(amplitude, 3)} N·m: asin gives ${fixed(closed / rad, 4)}° electrical and relaxing the torque balance gives ${fixed(relaxed / rad, 4)}°. Walking 200 full steps of a 50-tooth motor turns it ${fixed(turn, 6)}°; ${stepsPerTurn(m, mode)} steps of this sequence turn this motor ${fixed(here, 6)}°.`,
      ),
      check(
        "The natural frequency √(Nr·T·cos δ / J) matches the period of a small simulated swing",
        near(measured, formula, 2e-3),
        `${fixed(formula / (2 * Math.PI), 2)} Hz from stiffness and inertia against ${fixed(measured / (2 * Math.PI), 2)} Hz timed between zero crossings.`,
      ),
      check(
        "Two phases on hold √2 times the torque of one phase",
        near(both, Math.SQRT2 * m.hold_Nm, 1e-6),
        `Largest torque over a cycle with both phases on ${fixed(both, 4)} N·m against √2 × ${fixed(m.hold_Nm, 3)} = ${fixed(Math.SQRT2 * m.hold_Nm, 4)} N·m.`,
      ),
      check(
        "A step starts forwards only while the next step’s torque at the rest position exceeds the load",
        Math.min(...below) > 0 && Math.min(...above) < 0,
        `Crossover of adjacent torque curves at ${fixed(s.limit, 4)} N·m. Simulated steps move ${below.map((v) => fixed(v / rad, 0) + "°").join(" and ")} electrical at 95% of it, and ${above.map((v) => fixed(v / rad, 0) + "°").join(" and ")} at 105%.`,
      ),
      check(
        "During a step the energy lost in damping equals the fall in kinetic, magnetic and load energy",
        Math.abs(before_J - after_J - step.dissipated_J) <= 2e-3 * scale,
        `Stored energy falls by ${fixed(1000 * (before_J - after_J), 4)} mJ and the damper takes ${fixed(1000 * step.dissipated_J, 4)} mJ.`,
      ),
    ];
  },
};

export { state as stepperState, runSteps };
