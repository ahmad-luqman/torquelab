import { rpmRad } from "../../common";
import { arcPoints, arrow, circle, line, polar, text } from "../shapes";
import {
  check,
  choice,
  control,
  near,
  reading,
  type Bench,
  type Params,
  type Shape,
  type Tone,
  type Vec,
} from "../types";

// Single-phase induction motor by double revolving field theory. The main
// winding lies on the α axis. The auxiliary winding, with `turns` times as
// many effective turns, lies a quarter pole pitch behind it, so that an
// auxiliary current that leads in time turns the field forwards. A pulsating
// winding current is the sum of a forward and a backward rotating wave:
//   I₊ = I_main − j·turns·I_aux     I₋ = I_main + j·turns·I_aux
// Each wave sees its own rotor branch, Z(s) forwards and Z(2 − s)
// backwards, with every rotor value referred to the main winding.

type C = [number, number];
const add = (a: C, b: C): C => [a[0] + b[0], a[1] + b[1]];
const sub = (a: C, b: C): C => [a[0] - b[0], a[1] - b[1]];
const mul = (a: C, b: C): C => [
  a[0] * b[0] - a[1] * b[1],
  a[0] * b[1] + a[1] * b[0],
];
const div = (a: C, b: C): C => {
  const d = b[0] * b[0] + b[1] * b[1];
  return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
};
const times = (a: C, k: number): C => [a[0] * k, a[1] * k];
const conj = (a: C): C => [a[0], -a[1]];
const abs = (a: C) => Math.hypot(a[0], a[1]);
const j: C = [0, 1];

export type SplitPhase = {
  volts: number; // RMS
  hz: number;
  pairs: number;
  mainOhms: number;
  mainLeak_H: number;
  auxOhms: number;
  auxLeak_H: number;
  turns: number; // auxiliary to main. A negative value reverses the winding.
  magnet_H: number; // magnetising inductance seen by the main winding
  rotorOhms: number;
  rotorLeak_H: number;
  farads: number; // 0 means no capacitor in the auxiliary branch
  aux: boolean; // is the auxiliary branch connected?
  auxVolts?: C; // only for the balanced two-phase reference case
};

// Assumed round values for a four-pole motor of roughly half a kilowatt
// on 230 V, 50 Hz. They are not measurements of a product.
export const assumedMotor: SplitPhase = {
  volts: 230,
  hz: 50,
  pairs: 2,
  mainOhms: 4,
  mainLeak_H: 5 / (100 * Math.PI), // 5 Ω at 50 Hz
  auxOhms: 12,
  auxLeak_H: 6 / (100 * Math.PI), // 6 Ω
  turns: 1.2,
  magnet_H: 110 / (100 * Math.PI), // 110 Ω
  rotorOhms: 4,
  rotorLeak_H: 4 / (100 * Math.PI), // 4 Ω
  farads: 120e-6,
  aux: true,
};

// jXm in parallel with R/s + jX, written so that s = 0 needs no division.
export function fieldBranch(m: SplitPhase, slip: number): C {
  const w = 2 * Math.PI * m.hz;
  return div(
    mul([0, w * m.magnet_H], [m.rotorOhms, w * m.rotorLeak_H * slip]),
    [m.rotorOhms, w * (m.rotorLeak_H + m.magnet_H) * slip],
  );
}

export function splitPhasePoint(m: SplitPhase, rpm: number) {
  const w = 2 * Math.PI * m.hz,
    sync = w / m.pairs,
    speed = rpm * rpmRad,
    slip = 1 - speed / sync;
  const forwardZ = fieldBranch(m, slip),
    backwardZ = fieldBranch(m, 2 - slip);
  const sum = times(add(forwardZ, backwardZ), 0.5),
    difference = times(sub(forwardZ, backwardZ), 0.5);
  const V: C = [m.volts, 0];
  // The β axis is a quarter pitch ahead of the main winding, so the
  // auxiliary winding contributes −turns · I_aux along it.
  const a = -m.turns;
  const capacitor: C = m.farads > 0 ? [0, -1 / (w * m.farads)] : [0, 0];
  // V = A11·Im + A12·Ia on the main winding and Va = A21·Im + A22·Ia on
  // the auxiliary branch.
  const A11 = add([m.mainOhms, w * m.mainLeak_H], sum),
    A12 = times(mul(j, difference), a),
    A21 = times(mul(j, difference), -a),
    A22 = add(add([m.auxOhms, w * m.auxLeak_H], capacitor), times(sum, a * a));
  let main: C, aux: C;
  if (m.aux) {
    const Va = m.auxVolts ?? V;
    const det = sub(mul(A11, A22), mul(A12, A21));
    main = div(sub(mul(V, A22), mul(Va, A12)), det);
    aux = div(sub(mul(Va, A11), mul(V, A21)), det);
  } else {
    main = div(V, A11);
    aux = [0, 0];
  }
  const plus = add(main, times(mul(j, aux), a)),
    minus = sub(main, times(mul(j, aux), a));
  const forward_W = 0.5 * abs(plus) ** 2 * forwardZ[0],
    backward_W = 0.5 * abs(minus) ** 2 * backwardZ[0];
  const forward_Nm = forward_W / sync,
    backward_Nm = -backward_W / sync;
  // Rotor currents of the two waves, then of the two rotor axes.
  const rotorWave = (wave: C, s: number) =>
    div(mul([0, -w * m.magnet_H * s], wave), [
      m.rotorOhms,
      w * (m.rotorLeak_H + m.magnet_H) * s,
    ]);
  const rotorPlus = rotorWave(plus, slip),
    rotorMinus = rotorWave(minus, 2 - slip);
  const rotorAlpha = times(add(rotorPlus, rotorMinus), 0.5),
    rotorBeta = div(sub(rotorPlus, rotorMinus), [0, 2]);
  // Second route to the torque: the two windings acting on the rotor
  // currents directly, T = pairs · Lm · (i_β,stator·i_α,rotor − i_α·i_β).
  const steady = sub(
    mul(times(aux, a), conj(rotorAlpha)),
    mul(main, conj(rotorBeta)),
  );
  const pulsing = sub(mul(times(aux, a), rotorAlpha), mul(main, rotorBeta));
  const lineAmps = add(main, aux);
  const auxInput = m.auxVolts ? mul(m.auxVolts, conj(aux))[0] : V[0] * aux[0];
  const torque_Nm = forward_Nm + backward_Nm + 0; // + 0 turns −0 into 0
  return {
    slip,
    main,
    aux,
    plus,
    minus,
    rotorAlpha,
    rotorBeta,
    main_A: abs(main),
    aux_A: abs(aux),
    line_A: abs(lineAmps),
    // Angle by which the auxiliary current leads the main current.
    lead_deg:
      abs(aux) > 0 && abs(main) > 0
        ? (Math.atan2(mul(aux, conj(main))[1], mul(aux, conj(main))[0]) * 180) /
          Math.PI
        : 0,
    capacitor_V: abs(mul(aux, capacitor)),
    forward_Nm,
    backward_Nm,
    torque_Nm,
    windingTorque_Nm: m.pairs * m.magnet_H * steady[0],
    pulsation_Nm: m.pairs * m.magnet_H * abs(pulsing),
    pulsing: times(pulsing, m.pairs * m.magnet_H),
    input_W: V[0] * main[0] + auxInput,
    stator_W: abs(main) ** 2 * m.mainOhms + abs(aux) ** 2 * m.auxOhms,
    rotor_W: m.rotorOhms * 0.5 * (abs(rotorPlus) ** 2 + abs(rotorMinus) ** 2),
    shaft_W: torque_Nm * speed,
  };
}

// The same machine as instantaneous flux-linkage equations in the stator
// frame, stepped with classical Runge–Kutta at a held speed. It shares no
// algebra with the revolving-field circuit above. Starting from "steady"
// uses the phasor solution as the initial state, so one cycle is enough to
// show that it repeats. Starting from "rest" lets the transient die away.
export function timeStepped(
  m: SplitPhase,
  rpm: number,
  cycles: number,
  steps = 400,
  from: "rest" | "steady" = "rest",
) {
  const w = 2 * Math.PI * m.hz,
    electrical = rpm * rpmRad * m.pairs,
    a = -m.turns; // the auxiliary winding points along −β
  const Lm = m.magnet_H,
    Ls = m.mainLeak_H + Lm,
    La = m.auxLeak_H + a * a * Lm,
    Lr = m.rotorLeak_H + Lm;
  const detAlpha = Ls * Lr - Lm * Lm,
    detBeta = La * Lr - a * a * Lm * Lm;
  const peak = Math.SQRT2 * m.volts;
  // State: flux linkages of main, auxiliary, rotor α, rotor β, then the
  // capacitor voltage.
  const currents = (x: number[]) => {
    const main = (Lr * x[0] - Lm * x[2]) / detAlpha,
      rotorAlpha = (Ls * x[2] - Lm * x[0]) / detAlpha;
    const aux = m.aux ? (Lr * x[1] - a * Lm * x[3]) / detBeta : 0,
      rotorBeta = m.aux ? (La * x[3] - a * Lm * x[1]) / detBeta : x[3] / Lr;
    return { main, aux, rotorAlpha, rotorBeta };
  };
  const slope = (t: number, x: number[]) => {
    const i = currents(x),
      v = peak * Math.cos(w * t);
    return [
      v - m.mainOhms * i.main,
      m.aux ? v - x[4] - m.auxOhms * i.aux : 0,
      -m.rotorOhms * i.rotorAlpha - electrical * x[3],
      -m.rotorOhms * i.rotorBeta + electrical * x[2],
      m.aux && m.farads > 0 ? i.aux / m.farads : 0,
    ];
  };
  const torque = (x: number[]) => {
    const i = currents(x);
    return m.pairs * (x[3] * i.rotorAlpha - x[2] * i.rotorBeta);
  };
  let x = [0, 0, 0, 0, 0];
  if (from === "steady") {
    const s = splitPhasePoint(m, rpm);
    const real = (c: C) => Math.SQRT2 * c[0];
    x = [
      Ls * real(s.main) + Lm * real(s.rotorAlpha),
      La * real(s.aux) + a * Lm * real(s.rotorBeta),
      Lm * real(s.main) + Lr * real(s.rotorAlpha),
      a * Lm * real(s.aux) + Lr * real(s.rotorBeta),
      // The capacitor voltage is I_aux / (jωC), whose real part is this.
      m.farads > 0 ? (Math.SQRT2 * s.aux[1]) / (w * m.farads) : 0,
    ];
  }
  const h = 1 / (m.hz * steps);
  const move = (y: number[], k: number[], f: number) =>
    y.map((v, n) => v + f * k[n]);
  let mean = 0,
    main = 0,
    aux = 0,
    before = x;
  for (let n = 0; n < cycles * steps; n++) {
    const t = n * h;
    if (n === (cycles - 1) * steps) before = x;
    if (n >= (cycles - 1) * steps) {
      const i = currents(x);
      mean += torque(x) / steps;
      main += i.main ** 2 / steps;
      aux += i.aux ** 2 / steps;
    }
    const k1 = slope(t, x),
      k2 = slope(t + h / 2, move(x, k1, h / 2)),
      k3 = slope(t + h / 2, move(x, k2, h / 2)),
      k4 = slope(t + h, move(x, k3, h));
    x = x.map((v, i) => v + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
  }
  // How far the state is from repeating after the last cycle, as a
  // fraction of the peak flux linkage V√2 / ω.
  const drift =
    Math.max(...x.slice(0, 4).map((v, i) => Math.abs(v - before[i]))) /
    (peak / w);
  return {
    torque_Nm: mean,
    main_A: Math.sqrt(main),
    aux_A: Math.sqrt(aux),
    drift,
  };
}

// Fan load (assumed): torque rises with the square of speed and is zero
// at rest, so any positive starting torque gets the shaft moving.
export const fanLoad = (m: SplitPhase, rpm: number, atSync_Nm: number) =>
  atSync_Nm * ((rpm * m.pairs) / (60 * m.hz)) ** 2;

// Run-up from rest on the mean torque. The centrifugal switch opens once
// when the speed first reaches its setting and then stays open.
export function runUp(
  m: SplitPhase,
  switch_rpm: number,
  load_Nm: number,
  inertia: number,
  seconds = 3,
  points = 151,
  substeps = 8,
) {
  let rpm = 0,
    closed = m.aux;
  const h = seconds / ((points - 1) * substeps);
  const net = (speed: number, connected: boolean) =>
    splitPhasePoint({ ...m, aux: connected }, speed).torque_Nm -
    fanLoad(m, speed, load_Nm);
  return Array.from({ length: points }, (_, n) => {
    if (n)
      for (let i = 0; i < substeps; i++) {
        if (rpm >= switch_rpm) closed = false;
        const half = rpm + ((h / 2) * net(rpm, closed)) / inertia / rpmRad;
        rpm += (h * net(half, closed)) / inertia / rpmRad;
      }
    if (rpm >= switch_rpm) closed = false;
    const now = splitPhasePoint({ ...m, aux: closed }, rpm);
    return {
      t: (n * seconds) / (points - 1),
      rpm,
      closed,
      main_A: now.main_A,
      aux_A: now.aux_A,
      line_A: now.line_A,
    };
  });
}

const syncRpm = (m: SplitPhase) => (60 * m.hz) / m.pairs;

function state(p: Params) {
  const circuit: SplitPhase = {
    ...assumedMotor,
    volts: p.volts,
    rotorOhms: p.rotor,
    farads: p.start === 0 ? p.cap * 1e-6 : 0,
    aux: p.start !== 2,
  };
  const switch_rpm = (p.cutout / 100) * syncRpm(circuit);
  const closed = circuit.aux && p.speed < switch_rpm;
  const now = { ...circuit, aux: closed };
  const mainOnly = { ...circuit, aux: false };
  return {
    circuit,
    now,
    mainOnly,
    switch_rpm,
    closed,
    point: splitPhasePoint(now, p.speed),
    start: splitPhasePoint(circuit, 0),
    startMain: splitPhasePoint(mainOnly, 0),
  };
}

// A conductor seen end on: dot towards the viewer, cross away.
function conductor(at: Vec, level: number, r: number): Shape[] {
  const tone: Tone = level >= 0 ? "hot" : "cool";
  const size = r * Math.min(1, Math.abs(level));
  const ring = circle(at, r, { fill: "dark", stroke: tone, width: 0.6 });
  if (size < 0.08 * r)
    return [circle(at, r, { fill: "dark", stroke: "muted" })];
  if (level >= 0) return [ring, circle(at, 0.45 * size, { fill: tone })];
  const d = 0.6 * size;
  return [
    ring,
    line(
      [
        [at[0] - d, at[1] - d],
        [at[0] + d, at[1] + d],
      ],
      { stroke: tone, width: 0.7 },
    ),
    line(
      [
        [at[0] - d, at[1] + d],
        [at[0] + d, at[1] - d],
      ],
      { stroke: tone, width: 0.7 },
    ),
  ];
}

function turnArrow(
  at: Vec,
  r: number,
  from: number,
  sweep: number,
  tone: Tone,
): Shape[] {
  if (Math.abs(sweep) * r < 1) return [];
  const head = Math.min(Math.abs(sweep), 9 / r) * Math.sign(sweep);
  const body = arcPoints(at, r, from, from + sweep - head, 14);
  return [
    line(body, { stroke: tone, width: 1.3 }),
    arrow(body.at(-1)!, polar(r, from + sweep, at), tone),
  ];
}

// A winding in the circuit sketch: a row of bumps down a vertical wire.
function winding(x: number, top: number, bottom: number, tone: Tone): Shape {
  const loops = 4,
    pitch = (top - bottom) / loops;
  const points: Vec[] = [];
  for (let i = 0; i < loops; i++)
    points.push(
      ...arcPoints(
        [x, top - (i + 0.5) * pitch],
        pitch / 2,
        Math.PI / 2,
        -Math.PI / 2,
        8,
      ),
    );
  return line(points, { stroke: tone, width: 1.1 });
}

const bars = 16;

export const capacitorStartMotor: Bench = {
  id: "capacitor-start-motor",
  name: "Capacitor-start induction motor",
  family: "Motors and drives",
  question:
    "Why can a single-phase induction motor run but not start on its main winding alone?",
  summary:
    "Hold the rotor at rest and disconnect the start winding: the forward and backward fields pull equally and the torque is zero. Reconnect the capacitor, then follow the currents as the centrifugal switch opens during run-up.",
  source: {
    label: "MathWorks · Induction Machine (Single-Phase)",
    url: "https://www.mathworks.com/help/simscape-electrical/ref/inductionmachinesinglephase.html",
  },
  related: "induction",
  limits: [
    "The winding constants are assumed round values for a four-pole motor of about half a kilowatt. They are not measurements of a product.",
    "Iron loss, saturation, friction, space harmonics and skin effect in the rotor bars are left out. The capacitor is ideal.",
    "The run-up uses the cycle-averaged torque at each speed. The electrical transients when the supply is applied and when the switch opens are not followed.",
    "The load is an assumed fan law with no torque at rest. A load with stiction needs more starting torque than this bench asks for.",
  ],
  controls: [
    {
      title: "Supply and shaft",
      items: [
        control("volts", "Supply voltage (RMS)", 230, 180, 250, "V", 5),
        control("speed", "Held speed", 0, 0, 1500, "rpm", 10),
      ],
    },
    {
      title: "Start circuit",
      items: [
        choice("start", "Auxiliary branch", [
          "Capacitor start",
          "No capacitor",
          "Disconnected",
        ]),
        control("cap", "Start capacitor", 120, 20, 400, "µF", 5),
        control("cutout", "Switch opens at", 75, 40, 95, "% of sync", 5),
      ],
    },
    {
      title: "Rotor and load",
      items: [
        control("rotor", "Rotor resistance", 4, 2, 10, "Ω", 0.5),
        control("load", "Fan torque at 1,500 rpm", 3, 0, 6, "N·m", 0.1),
        control("inertia", "Inertia", 0.08, 0.01, 0.2, "kg·m²", 0.01),
      ],
    },
  ],
  solve(p) {
    const { point, start, startMain, switch_rpm, closed, circuit } = state(p);
    const run = runUp(circuit, switch_rpm, p.load, p.inertia);
    const started = run.at(-1)!.rpm > 0.5 * syncRpm(circuit);
    return {
      readings: [
        {
          label: "Starting torque, this circuit",
          value: start.torque_Nm,
          unit: "N·m",
          digits: 2,
        },
        {
          label: "Starting torque, main only",
          value: startMain.torque_Nm,
          unit: "N·m",
          digits: 2,
        },
        {
          label: "Torque at held speed",
          value: point.torque_Nm,
          unit: "N·m",
          digits: 2,
        },
        {
          label: "Forward field torque",
          value: point.forward_Nm,
          unit: "N·m",
          digits: 2,
        },
        {
          label: "Backward field torque",
          value: point.backward_Nm,
          unit: "N·m",
          digits: 2,
        },
        {
          label: "Torque pulsation at 100 Hz",
          value: point.pulsation_Nm,
          unit: "N·m",
          digits: 2,
        },
        { label: "Main current", value: point.main_A, unit: "A", digits: 2 },
        {
          label: "Auxiliary current",
          value: point.aux_A,
          unit: "A",
          digits: 2,
        },
        {
          label: "Auxiliary leads main by",
          value: point.lead_deg,
          unit: "°",
          digits: 1,
        },
        { label: "Line current", value: point.line_A, unit: "A", digits: 2 },
        {
          label: "Capacitor voltage",
          value: point.capacitor_V,
          unit: "V",
          digits: 0,
        },
        { label: "Slip", value: point.slip * 100, unit: "%", digits: 1 },
        {
          label: "Electrical input",
          value: point.input_W,
          unit: "W",
          digits: 0,
        },
        {
          label: "Speed after 3 s from rest",
          value: run.at(-1)!.rpm,
          unit: "rpm",
          digits: 0,
        },
      ],
      warning: !started
        ? circuit.aux
          ? "The motor has not reached running speed 3 s after switch-on."
          : "No start. On the main winding alone the two fields cancel at rest."
        : closed
          ? undefined
          : circuit.aux
            ? "The start switch is open. The motor runs on its main winding."
            : undefined,
    };
  },
  plots(p) {
    const { circuit, mainOnly, switch_rpm } = state(p);
    const speeds = Array.from({ length: 76 }, (_, i) => i * 20);
    const run = runUp(circuit, switch_rpm, p.load, p.inertia);
    const alone = runUp(mainOnly, switch_rpm, p.load, p.inertia);
    return [
      {
        title: "Mean torque against speed",
        axis: "Shaft speed (rpm)",
        unit: "N·m",
        lines: [
          {
            label: "With start winding",
            points: speeds.map((x) => ({
              x,
              y: splitPhasePoint(circuit, x).torque_Nm,
            })),
          },
          {
            label: "Main only",
            points: speeds.map((x) => ({
              x,
              y: splitPhasePoint(mainOnly, x).torque_Nm,
            })),
          },
          {
            label: "Fan load",
            points: speeds.map((x) => ({ x, y: fanLoad(circuit, x, p.load) })),
          },
        ],
        marker: { x: p.speed, label: "Held speed" },
      },
      {
        title: "Winding currents during run-up",
        axis: "Time (s)",
        unit: "A",
        lines: [
          { label: "Main", points: run.map((r) => ({ x: r.t, y: r.main_A })) },
          {
            label: "Auxiliary",
            points: run.map((r) => ({ x: r.t, y: r.aux_A })),
          },
          { label: "Line", points: run.map((r) => ({ x: r.t, y: r.line_A })) },
        ],
      },
      {
        title: "Speed during run-up",
        axis: "Time (s)",
        unit: "rpm",
        lines: [
          {
            label: "This start circuit",
            points: run.map((r) => ({ x: r.t, y: r.rpm })),
          },
          {
            label: "Main only",
            points: alone.map((r) => ({ x: r.t, y: r.rpm })),
          },
        ],
      },
    ];
  },
  draw(p, phase) {
    const { point, closed, circuit, switch_rpm } = state(p);
    const hub: Vec = [-48, 2];
    // One loop is one supply cycle, drawn as a two-pole machine so the
    // field arrows turn once per cycle. The offset keeps frame 0 lively.
    const angle = 2 * Math.PI * phase + 0.5;
    const turn = (c: C, by: number): C => mul(c, [Math.cos(by), Math.sin(by)]);
    // Conductor marks are sized against the larger winding current now.
    const unit = Math.max(point.main_A, point.aux_A) || 1;
    const main = turn(point.main, angle)[0] / unit,
      aux = turn(point.aux, angle)[0] / unit;
    // The rotor advances a whole number of bar pitches per loop.
    const steps = Math.round((1 - point.slip) * bars);
    const rotorAngle = (2 * Math.PI * phase * steps) / bars;
    const shapes: Shape[] = [
      circle(hub, 46, { fill: "dark", stroke: "metal", width: 1.2 }),
      circle(hub, 29, { fill: "dark", stroke: "metal", width: 0.6 }),
      circle(hub, 27, { fill: "dark", stroke: "metal", width: 1 }),
      ...Array.from({ length: bars }, (_, i) =>
        circle(polar(23.5, rotorAngle + (2 * Math.PI * i) / bars, hub), 1.7, {
          fill: "metal",
          opacity: 0.8,
        }),
      ),
    ];
    // Main winding: its axis is horizontal, so its coil sides sit at the
    // top and bottom. The auxiliary winding is a quarter turn round.
    for (const offset of [-0.32, 0, 0.32]) {
      shapes.push(
        ...conductor(polar(37, Math.PI / 2 + offset, hub), main, 3.4),
        ...conductor(polar(37, -Math.PI / 2 + offset, hub), -main, 3.4),
      );
      shapes.push(
        ...conductor(polar(37, Math.PI + offset * 0.8, hub), -aux, 2.6),
        ...conductor(polar(37, offset * 0.8, hub), aux, 2.6),
      );
    }
    // Forward and backward waves of the stator current, drawn head to
    // tail, with the path their sum traces over the cycle: a line when it
    // only pulsates, an ellipse or circle when it rotates.
    const reach = (abs(point.plus) + abs(point.minus)) / 2 || 1;
    const waves = (at: number) => {
      const forward = times(turn(point.plus, at), (0.5 * 18) / reach),
        backward = times(conj(turn(point.minus, at)), (0.5 * 18) / reach);
      const tip: Vec = [hub[0] + forward[0], hub[1] + forward[1]];
      return { tip, end: [tip[0] + backward[0], tip[1] + backward[1]] as Vec };
    };
    const { tip, end } = waves(angle);
    shapes.push(
      line(
        Array.from({ length: 49 }, (_, i) => waves((2 * Math.PI * i) / 48).end),
        { stroke: "accent", width: 0.6, dash: true, opacity: 0.8 },
      ),
      arrow(hub, tip, "field"),
      arrow(tip, end, "cool"),
      circle(end, 1.6, { fill: "accent" }),
      circle(hub, 1.6, { fill: "metal" }),
    );
    // Mean torque on the rotor.
    const reference = Math.max(
      1,
      Math.abs(splitPhasePoint(circuit, 0).torque_Nm),
    );
    shapes.push(
      ...turnArrow(
        hub,
        50,
        2.2,
        Math.max(-1, Math.min(1, point.torque_Nm / reference)) * 0.9,
        "force",
      ),
      text([-98, 54], "mean torque", "force", 4, "start"),
      text([hub[0], 53], "main", "muted", 4),
      text([hub[0] + 47, 16], "aux", "muted", 4, "start"),
      text([hub[0], -55], p.speed.toFixed(0) + " rpm", "accent", 5),
    );

    // Circuit sketch: supply, main winding, and the auxiliary branch with
    // its capacitor and centrifugal switch.
    const left = 18,
      mainX = 40,
      auxX = 70,
      top = 40,
      bottom = -22;
    const wire = { stroke: "metal" as Tone, width: 0.8 };
    shapes.push(
      line(
        [
          [left, 14],
          [left, top],
          [auxX, top],
        ],
        wire,
      ),
      line(
        [
          [left, 4],
          [left, bottom],
          [auxX, bottom],
        ],
        wire,
      ),
      circle([left, 9], 5, { stroke: "metal", width: 0.8 }),
      text([left, 7.5], "~", "metal", 6),
      line(
        [
          [mainX, top],
          [mainX, 22],
        ],
        wire,
      ),
      winding(mainX, 22, -4, "metal"),
      line(
        [
          [mainX, -4],
          [mainX, bottom],
        ],
        wire,
      ),
      text([mainX + 6, 7], "main", "muted", 4, "start"),
    );
    const live: Tone = closed ? "good" : "muted";
    shapes.push(
      // Switch: the blade swings away when it opens.
      line(
        [
          [auxX, top],
          [auxX, 36],
        ],
        wire,
      ),
      circle([auxX, 36], 0.9, { fill: live }),
      circle([auxX, 28], 0.9, { fill: live }),
      line(
        closed
          ? [
              [auxX, 36],
              [auxX, 28],
            ]
          : [
              [auxX + 6, 34],
              [auxX, 28],
            ],
        { stroke: closed ? "good" : "hot", width: 1.3 },
      ),
      text(
        [auxX + 8, 31],
        closed ? "closed" : "open",
        closed ? "good" : "hot",
        4,
        "start",
      ),
      line(
        [
          [auxX, 28],
          [auxX, 21],
        ],
        wire,
      ),
    );
    if (p.start === 0)
      shapes.push(
        line(
          [
            [auxX - 5, 21],
            [auxX + 5, 21],
          ],
          { stroke: "gas", width: 1.4 },
        ),
        line(
          [
            [auxX - 5, 18],
            [auxX + 5, 18],
          ],
          { stroke: "gas", width: 1.4 },
        ),
        text([auxX + 8, 18], p.cap + " µF", "gas", 4, "start"),
      );
    else
      shapes.push(
        line(
          [
            [auxX, 21],
            [auxX, 18],
          ],
          wire,
        ),
      );
    shapes.push(
      line(
        [
          [auxX, 18],
          [auxX, 12],
        ],
        wire,
      ),
      winding(auxX, 12, -10, "metal"),
      line(
        [
          [auxX, -10],
          [auxX, bottom],
        ],
        wire,
      ),
      text([auxX + 6, 0], "aux", "muted", 4, "start"),
      text(
        [left - 4, -33],
        `main ${point.main_A.toFixed(1)} A`,
        "muted",
        4.5,
        "start",
      ),
      text(
        [left - 4, -41],
        p.start === 2
          ? "aux disconnected"
          : closed
            ? `aux ${point.aux_A.toFixed(1)} A, ${point.lead_deg.toFixed(0)}° ahead`
            : `aux off above ${switch_rpm.toFixed(0)} rpm`,
        closed ? "good" : "hot",
        4.5,
        "start",
      ),
      text([left - 4, -51], "forward", "field", 4, "start"),
      text([left + 16, -51], "+ backward", "cool", 4, "start"),
      text([left + 43, -51], "= stator field", "accent", 4, "start"),
    );
    return shapes;
  },
  checks(p) {
    const { circuit, now, point, startMain } = state(p);
    const stepped = timeStepped(now, p.speed, 1, 400, "steady");
    const scale = Math.max(1, Math.abs(startMain.forward_Nm));
    const losses = point.stator_W + point.rotor_W + point.shaft_W;
    // Balanced reference: two identical windings a quarter cycle apart.
    const twin: SplitPhase = {
      ...circuit,
      aux: true,
      farads: 0,
      turns: 1,
      auxOhms: circuit.mainOhms,
      auxLeak_H: circuit.mainLeak_H,
      auxVolts: [0, circuit.volts], // leading by a quarter cycle
    };
    const balanced = splitPhasePoint(twin, 1200);
    const w = 2 * Math.PI * twin.hz;
    const branch = fieldBranch(twin, 1 - (1200 * twin.pairs) / (60 * twin.hz));
    const perPhase = div(
      [twin.volts, 0],
      add([twin.mainOhms, w * twin.mainLeak_H], branch),
    );
    const classic = (2 * abs(perPhase) ** 2 * branch[0] * twin.pairs) / w;
    // The start circuit as a capacitor branch, whatever the choice is now.
    const wired = { ...circuit, aux: true };
    const normal = splitPhasePoint(wired, 0),
      reversed = splitPhasePoint({ ...wired, turns: -wired.turns }, 0);
    return [
      check(
        "A symmetric single-phase motor at rest has zero mean starting torque with only the main winding energized.",
        startMain.torque_Nm === 0 &&
          startMain.forward_Nm > 0 &&
          Math.abs(startMain.windingTorque_Nm) < 1e-9 * scale,
        `Forward field ${startMain.forward_Nm.toFixed(3)} N·m, backward field ${startMain.backward_Nm.toFixed(3)} N·m, sum ${startMain.torque_Nm.toFixed(3)} N·m. From the winding currents directly: ${Math.abs(startMain.windingTorque_Nm).toFixed(3)} N·m.`,
      ),
      check(
        "Real input power equals stator loss, rotor loss and shaft power. The capacitor absorbs none.",
        near(point.input_W, losses, 1e-9, 1e-6),
        `Input ${point.input_W.toFixed(1)} W = ${point.stator_W.toFixed(1)} + ${point.rotor_W.toFixed(1)} + ${point.shaft_W.toFixed(1)} W.`,
      ),
      check(
        "The forward and backward field torques add up to the torque of the winding currents on the rotor currents",
        near(point.torque_Nm, point.windingTorque_Nm, 1e-9, 1e-9 * scale),
        `Revolving fields ${point.torque_Nm.toFixed(4)} N·m, winding currents ${point.windingTorque_Nm.toFixed(4)} N·m.`,
      ),
      check(
        "Stepping the instantaneous equations through one cycle repeats the state and averages to the same torque",
        Math.abs(stepped.torque_Nm - point.torque_Nm) < 1e-5 * scale &&
          stepped.drift < 1e-6 &&
          near(stepped.main_A, point.main_A, 1e-6, 1e-9),
        `Time-stepped mean ${stepped.torque_Nm.toFixed(4)} N·m against ${point.torque_Nm.toFixed(4)} N·m. The state returns to within ${(stepped.drift * 1e6).toFixed(2)} millionths of the peak flux linkage.`,
      ),
      check(
        "Two identical windings fed a quarter cycle apart leave no backward field, and match the per-phase circuit of a balanced motor",
        abs(balanced.minus) < 1e-9 * abs(balanced.plus) &&
          near(balanced.torque_Nm, classic, 1e-9),
        `At 1,200 rpm the backward wave is ${abs(balanced.minus).toExponential(1)} A beside ${abs(balanced.plus).toFixed(2)} A forward. Torque ${balanced.torque_Nm.toFixed(4)} N·m against ${classic.toFixed(4)} N·m.`,
      ),
      check(
        "Reversing the auxiliary winding reverses the starting torque",
        near(reversed.torque_Nm, -normal.torque_Nm, 1e-9, 1e-12) &&
          normal.torque_Nm !== 0,
        `${normal.torque_Nm.toFixed(3)} N·m as wired and ${reversed.torque_Nm.toFixed(3)} N·m reversed, with the auxiliary branch connected.`,
      ),
    ];
  },
  predict: {
    question:
      "With the shaft at rest, increase the start capacitor to 400 µF. What happens to starting torque?",
    choices: [
      { id: "rise", label: "It rises by more than 1%" },
      { id: "close", label: "It stays within 1% of the original" },
      { id: "fall", label: "It falls by more than 1%" },
    ],
    test: {
      label: "Fit the 400 µF capacitor",
      apply: (p) => ({ ...p, cap: 400 }),
    },
    unready(p) {
      if (p.start !== 0 || p.speed !== 0)
        return "Choose Capacitor start and hold the shaft at 0 rpm to compare the winding currents at rest.";
      if (p.cap >= 400)
        return "The start capacitor is already at 400 µF. Choose a smaller one to try a prediction.";
    },
    answer(before, after) {
      const read = (p: Params) => {
        const out = capacitorStartMotor.solve(p);
        return {
          torque: reading(out, "Starting torque, this circuit"),
          current: reading(out, "Auxiliary current"),
          lead: reading(out, "Auxiliary leads main by"),
        };
      };
      const a = read(before),
        b = read(after),
        change = a.torque ? (100 * (b.torque - a.torque)) / a.torque : 0;
      const id = Math.abs(change) <= 1 ? "close" : change > 0 ? "rise" : "fall";
      const result =
        id === "close" ? "changes little" : id === "rise" ? "rises" : "falls";
      return {
        id,
        explain: [
          `Auxiliary current goes from ${a.current.toFixed(2)} to ${b.current.toFixed(2)} A. Its lead over the main current goes from ${a.lead.toFixed(1)}° to ${b.lead.toFixed(1)}°.`,
          "At rest, torque depends on that current times the sine of the lead angle.",
          `Starting torque ${result} from ${a.torque.toFixed(2)} to ${b.torque.toFixed(2)} N·m (${Math.abs(change).toFixed(2)}% change).`,
        ].join(" "),
      };
    },
  },
};

export { state as capacitorState, bars };
