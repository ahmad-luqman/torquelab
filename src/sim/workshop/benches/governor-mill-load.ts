import { defaults, getMachine } from "../../catalog";
import { clamp, rpmRad } from "../../common";
import { flywheel } from "../../flywheel";
import { steam, steamWheel } from "../../steam";
import { circle, line, polar, rect, text } from "../shapes";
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

// The Watt beam preset supplies every engine number. This bench adds a
// flywheel, a mill and a governor around it and leaves the solver alone.
const machine = getMachine("beam");
const engine = defaults(machine);

// Assumed travel of the cut-off gear, in percent of the stroke.
export const cutFloor = 5,
  cutCeiling = 90;

// One parameter object per cut-off, so steam.ts reuses its pressure paths.
// Torque at a fixed cut-off is sampled at three speeds. The solver's only
// speed term is a mechanical efficiency that is quadratic in rpm, so the
// parabola through those samples reproduces it. Between rows a Catmull–Rom
// spline keeps the cut-off slope continuous.
const gridLow = 1,
  gridStep = 2,
  gridCount = 47,
  probe_rpm = 34;
type Row = { p: Params; t: number[]; swingPerTorque: number };
let table: Row[] | undefined;

// Largest rise minus largest fall of the work done by a torque trace
// against its own mean, per turn. Samples are one degree apart.
export function workSwing_J(torque: number[]) {
  const n = torque.length,
    mean = torque.reduce((a, b) => a + b, 0) / n,
    step = (2 * Math.PI) / n;
  let sum = 0,
    low = 0,
    high = 0;
  for (let i = 0; i < n; i++) {
    sum += step * ((torque[i] + torque[(i + 1) % n]) / 2 - mean);
    low = Math.min(low, sum);
    high = Math.max(high, sum);
  }
  return high - low;
}

function rows() {
  table ??= Array.from({ length: gridCount }, (_, i) => {
    const p = { ...engine, cutoff: gridLow + i * gridStep };
    return {
      p,
      t: [0, probe_rpm, 2 * probe_rpm].map((n) => steam(machine, p, n).torque),
      swingPerTorque: workSwing_J(steamWheel(machine, p, 1, 1).torque),
    };
  });
  return table;
}

const spline = (a: number, b: number, c: number, d: number, u: number) =>
  b +
  0.5 *
    u *
    (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));

function across(cut_pct: number, value: (row: Row) => number) {
  const all = rows();
  const f =
    (clamp(cut_pct, gridLow + gridStep, gridLow + (gridCount - 2) * gridStep) -
      gridLow) /
    gridStep;
  const i = Math.min(Math.floor(f), gridCount - 3);
  return spline(
    value(all[i - 1]),
    value(all[i]),
    value(all[i + 1]),
    value(all[i + 2]),
    f - i,
  );
}

// Mean shaft torque of the beam engine over one turn, in N·m.
export function engineTorque(cut_pct: number, rpm: number) {
  const u = rpm / probe_rpm;
  return across(
    cut_pct,
    ({ t }) =>
      (t[0] * (u - 1) * (u - 2)) / 2 -
      t[1] * u * (u - 2) +
      (t[2] * u * (u - 1)) / 2,
  );
}

export type MillSetup = {
  load_Nm: number; // mill torque at the set speed before the step
  step_Nm: number; // torque added at the set speed
  at_s: number;
  constant: boolean; // true: torque independent of speed
  inertia: number; // kg·m²
  set_rpm: number;
  gain: number; // percent of cut-off per rpm of speed error
  lag_s: number;
};

// The mill resists and never drives. "Rises with speed" is torque in
// proportion to speed, an assumed stand-in for stones and line shafting.
export const millLoad = (s: MillSetup, rpm: number, after: boolean) =>
  (s.load_Nm + (after ? s.step_Nm : 0)) *
  (s.constant ? 1 : Math.max(0, rpm) / s.set_rpm);

// The cut-off that balances the mill at the set speed before the step.
export function restCutoff(s: MillSetup) {
  let low = cutFloor,
    high = cutCeiling;
  for (let i = 0; i < 50; i++) {
    const mid = (low + high) / 2;
    if (engineTorque(mid, s.set_rpm) < s.load_Nm) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

export const governorTarget = (s: MillSetup, rest: number, rpm: number) =>
  clamp(rest + s.gain * (s.set_rpm - rpm), cutFloor, cutCeiling);

// Where the turn-mean speed comes to rest after the step: the first
// balance of engine and mill torque below the set speed, or standstill.
export function balanceSpeed(s: MillSetup, governed: boolean) {
  const rest = restCutoff(s);
  const net = (rpm: number) =>
    engineTorque(governed ? governorTarget(s, rest, rpm) : rest, rpm) -
    millLoad(s, rpm, true);
  if (net(s.set_rpm) >= 0) return s.set_rpm;
  let high = s.set_rpm,
    low = high;
  for (let i = 1; i <= 400; i++) {
    low = s.set_rpm * (1 - i / 400);
    if (net(low) >= 0) break;
    high = low;
  }
  if (net(low) < 0) return 0;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (net(mid) >= 0) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

// Small-signal slopes at the set speed, in N·m per rpm and per percent.
export function slopes(s: MillSetup) {
  const rest = restCutoff(s),
    n = s.set_rpm;
  return {
    engine:
      (engineTorque(rest, n + 0.01) - engineTorque(rest, n - 0.01)) / 0.02,
    cut: (engineTorque(rest + 0.01, n) - engineTorque(rest - 0.01, n)) / 0.02,
    mill: (millLoad(s, n + 0.01, true) - millLoad(s, n - 0.01, true)) / 0.02,
  };
}
// Droop for a small step, from the slopes alone.
export function linearDroop_rpm(s: MillSetup, governed: boolean) {
  const k = slopes(s);
  return s.step_Nm / (k.mill - k.engine + (governed ? s.gain * k.cut : 0));
}

// State: shaft speed (rad/s), cut-off (%), work in (J), work out (J).
type State = [number, number, number, number];

function stepper(s: MillSetup, governed: boolean) {
  const rest = restCutoff(s);
  const slope = (y: State, after: boolean): State => {
    const w = Math.max(0, y[0]),
      rpm = w / rpmRad;
    const drive = engineTorque(y[1], rpm),
      load = millLoad(s, rpm, after);
    // A stopped mill holds the shaft until the engine can lift it again.
    const net = y[0] <= 0 && drive < load ? 0 : drive - load;
    return [
      net / s.inertia,
      governed ? (governorTarget(s, rest, rpm) - y[1]) / s.lag_s : 0,
      drive * w,
      load * w,
    ];
  };
  const add = (y: State, k: State, h: number): State => [
    y[0] + h * k[0],
    y[1] + h * k[1],
    y[2] + h * k[2],
    y[3] + h * k[3],
  ];
  const rk4 = (y: State, h: number, after: boolean): State => {
    const a = slope(y, after),
      b = slope(add(y, a, h / 2), after),
      c = slope(add(y, b, h / 2), after),
      d = slope(add(y, c, h), after);
    return y.map(
      (v, i) => v + (h * (a[i] + 2 * b[i] + 2 * c[i] + d[i])) / 6,
    ) as State;
  };
  // Land on standstill instead of stepping through it.
  const advance = (y: State, h: number, after: boolean): State => {
    let next = rk4(y, h, after);
    if (next[0] < 0) {
      const part = y[0] / (y[0] - next[0]);
      const stop = rk4(y, part * h, after);
      stop[0] = 0;
      next = rk4(stop, (1 - part) * h, after);
      if (next[0] < 0) next[0] = 0;
    }
    return next;
  };
  const start: State = [s.set_rpm * rpmRad, rest, 0, 0];
  return { advance, start, rest };
}

const kinetic_J = (s: MillSetup, w: number) => 0.5 * s.inertia * w * w;

// The turn-mean response over many turns. Steps of 10 ms land exactly on
// the load step. Samples are kept every quarter second.
export function millRun(s: MillSetup, governed: boolean, after_s = 60) {
  const dt = 0.01,
    every = 25;
  const { advance, start } = stepper(s, governed);
  const switchAt = Math.round(s.at_s / dt),
    steps = switchAt + Math.round(after_s / dt);
  const time: number[] = [],
    rpm: number[] = [],
    cut: number[] = [];
  let y = start,
    stall_s = -1;
  for (let i = 0; i <= steps; i++) {
    if (i % every === 0) {
      time.push(i * dt);
      rpm.push(y[0] / rpmRad);
      cut.push(y[1]);
    }
    if (i === steps) break;
    y = advance(y, dt, i >= switchAt);
    if (y[0] === 0 && stall_s < 0) stall_s = (i + 1) * dt;
  }
  return {
    time,
    rpm,
    cut,
    stall_s,
    workIn_J: y[2],
    workOut_J: y[3],
    kineticChange_J: kinetic_J(s, y[0]) - kinetic_J(s, start[0]),
  };
}

// March the stepped load until nothing moves any more. The resting state
// does not depend on the step size, so coarse steps are enough.
export function settle(s: MillSetup, governed: boolean) {
  const dt = 0.1,
    block = 100;
  const { advance, start, rest } = stepper(s, governed);
  let y = start,
    time = 0,
    settled = false;
  while (!settled && time < 6000) {
    let low = y[0],
      high = y[0];
    for (let i = 0; i < block; i++) {
      y = advance(y, dt, true);
      low = Math.min(low, y[0]);
      high = Math.max(high, y[0]);
    }
    time += block * dt;
    settled =
      high - low < 1e-9 * start[0] &&
      (!governed ||
        Math.abs(governorTarget(s, rest, y[0] / rpmRad) - y[1]) < 1e-7);
  }
  return { rpm: y[0] / rpmRad, cut: y[1], time, settled };
}

// Time for the ungoverned shaft to cover half of its fall, in seconds.
// A fall that is not half done within the limit returns the limit.
export const fallLimit_s = 1000;
export function halfFall_s(s: MillSetup) {
  const end = balanceSpeed(s, false);
  const half = ((s.set_rpm + end) / 2) * rpmRad;
  const { advance, start } = stepper(s, false);
  if (s.step_Nm <= 0 || !(start[0] - half > 1e-6 * start[0])) return 0;
  const dt = 0.02;
  let y = start;
  for (let i = 0; i * dt < fallLimit_s; i++) {
    const next = advance(y, dt, true);
    if (next[0] <= half) return (i + (y[0] - half) / (y[0] - next[0])) * dt;
    y = next;
  }
  return fallLimit_s;
}

const cache = new Map<number, Params>();
function paramsAt(cut_pct: number) {
  const key = Math.round(cut_pct * 1000);
  let p = cache.get(key);
  if (!p) {
    if (cache.size > 200) cache.clear();
    p = { ...engine, cutoff: key / 1000 };
    cache.set(key, p);
  }
  return p;
}

// Speed inside one turn at a steady state, from the existing flywheel
// solver: the engine's cyclic torque works against its own mean.
export function withinTurn(
  cut_pct: number,
  rpm: number,
  torque_Nm: number,
  inertia: number,
) {
  const shape = steamWheel(machine, paramsAt(cut_pct), 1, torque_Nm).torque;
  const wheel = flywheel(shape, Math.max(0, rpm), inertia);
  const work_J = workSwing_J(shape);
  const fastest = Math.max(...wheel.speed),
    slowest = Math.min(...wheel.speed);
  return {
    shape,
    speed: wheel.speed,
    continuous: wheel.continuous,
    work_J,
    fastest,
    slowest,
    // Without a continuous turn, quote the first-order estimate ΔE / (J ω).
    swing_rpm: wheel.continuous
      ? fastest - slowest
      : rpm > 0
        ? work_J / (inertia * rpm * rpmRad) / rpmRad
        : 0,
  };
}

// An independent march through one turn in time: J dω/dt = τ(θ) − mean.
export function marchTurn(
  shape: number[],
  inertia: number,
  start_rpm: number,
  period_s: number,
) {
  const n = shape.length,
    mean = shape.reduce((a, b) => a + b, 0) / n;
  const torque = (angle: number) => {
    const f = (((angle / (2 * Math.PI)) % 1) + 1) % 1,
      i = Math.floor(f * n),
      u = f * n - i;
    return shape[i] + u * (shape[(i + 1) % n] - shape[i]) - mean;
  };
  const steps = 4000,
    h = period_s / steps;
  let angle = 0,
    w = start_rpm * rpmRad,
    low = w,
    high = w;
  for (let i = 0; i < steps; i++) {
    const a1 = torque(angle) / inertia,
      w2 = w + (h / 2) * a1,
      a2 = torque(angle + (h / 2) * w) / inertia,
      w3 = w + (h / 2) * a2,
      a3 = torque(angle + (h / 2) * w2) / inertia,
      w4 = w + h * a3,
      a4 = torque(angle + h * w3) / inertia;
    angle += (h * (w + 2 * w2 + 2 * w3 + w4)) / 6;
    w += (h * (a1 + 2 * a2 + 2 * a3 + a4)) / 6;
    low = Math.min(low, w);
    high = Math.max(high, w);
  }
  return {
    turns: angle / (2 * Math.PI),
    end_rpm: w / rpmRad,
    fastest: high / rpmRad,
    slowest: low / rpmRad,
  };
}

const setupOf = (p: Params): MillSetup => ({
  load_Nm: p.load,
  step_Nm: p.step,
  at_s: p.at,
  constant: p.law === 1,
  inertia: p.inertia,
  set_rpm: p.speed,
  gain: p.gain,
  lag_s: p.lag,
});

function memo<T>(size: number) {
  const store = new Map<string, T>();
  return (p: Params, make: () => T) => {
    const key = JSON.stringify(p);
    let value = store.get(key);
    if (value === undefined) {
      if (store.size >= size) store.delete(store.keys().next().value!);
      value = make();
      store.set(key, value);
    }
    return value;
  };
}

const window_s = 60;
const states = memo<ReturnType<typeof build>>(6);
const state = (p: Params) => states(p, () => build(p));

function build(p: Params) {
  const s = setupOf(p);
  const rest = restCutoff(s);
  const free = millRun(s, false, window_s),
    governed = millRun(s, true, window_s);
  const freeEnd = balanceSpeed(s, false),
    end = balanceSpeed(s, true);
  const endCut = governorTarget(s, rest, end);
  const before = withinTurn(rest, s.set_rpm, s.load_Nm, s.inertia);
  const after = withinTurn(endCut, end, millLoad(s, end, true), s.inertia);
  const first = Math.round(s.at_s / 0.25);
  let sag = s.set_rpm,
    last = first;
  governed.rpm.forEach((n, i) => {
    sag = Math.min(sag, n);
    if (i >= first && Math.abs(n - end) > 0.02 * s.set_rpm) last = i + 1;
  });
  const settling_s = Math.min(last, governed.time.length - 1) * 0.25 - s.at_s;
  return {
    s,
    rest,
    free,
    governed,
    freeEnd,
    end,
    endCut,
    before,
    after,
    sag,
    settling_s,
  };
}

// The checks run the model at inputs of their own, so they are kept apart.
const audits = memo<ReturnType<typeof audit>>(6);
function audit(p: Params) {
  const s = setupOf(p);
  const { rest, before } = state(p);
  const heavy = { ...s, inertia: 2 * s.inertia };
  // A step of 0.1% of the load keeps the response in the linear range. The
  // lightest wheel and the quickest governor shorten the march. Neither
  // moves the place where the shaft comes to rest.
  const small = { ...s, step_Nm: 0.001 * s.load_Nm, inertia: 1000, lag_s: 0.2 };
  const turn = before.continuous
    ? marchTurn(before.shape, s.inertia, before.speed[0], 60 / s.set_rpm)
    : undefined;
  return {
    s,
    rest,
    heavy,
    small,
    turn,
    settled: settle(s, true),
    settledHeavy: settle(heavy, true),
    swingHeavy: withinTurn(rest, s.set_rpm, s.load_Nm, heavy.inertia),
    smallFree: settle(small, false),
    smallGoverned: settle(small, true),
    fall: halfFall_s(s),
    fallHeavy: halfFall_s(heavy),
  };
}

// Angle of the crank after a fraction of one turn's time, in degrees.
function crankAngle(speed: number[], continuous: boolean, fraction: number) {
  if (!continuous) return 360 * fraction;
  const n = speed.length;
  const times = [0];
  for (let i = 0; i < n; i++)
    times.push(times[i] + 2 / (speed[i] + speed[(i + 1) % n]));
  const goal = fraction * times[n];
  let i = 0;
  while (i < n - 1 && times[i + 1] < goal) i++;
  return (360 / n) * (i + (goal - times[i]) / (times[i + 1] - times[i]));
}

const fixed = (v: number, digits = 1) => v.toFixed(digits);

export const governorMillLoad: Bench = {
  id: "governor-mill-load",
  name: "Governor and mill load",
  family: "Power systems",
  question:
    "When a mill suddenly loads a steam engine, what does a heavy flywheel do and what does a governor do?",
  summary:
    "Add load to the Watt engine and compare the two runs. Then double the flywheel: the swing inside each turn halves, but the speed still ends where the torques balance. Raise the governor gain to shrink the droop. Lengthen its lag and the sag deepens, and against a constant mill torque the speed hunts before it settles.",
  source: {
    label: "Åström and Murray · Feedback Systems, the centrifugal governor",
    url: "https://fbswiki.org/wiki/index.php/Feedback_Systems:_An_Introduction_for_Scientists_and_Engineers",
  },
  related: "beam",
  limits: [
    "The response over many turns uses engine torque averaged over a turn, and the governor senses that mean speed. The swing inside a turn is solved separately at the steady states before and after the load. The band on the first plot is a first-order estimate of it.",
    "Engine torque falls with speed only through the preset's assumed mechanical efficiency, 0.94 − 0.14 (rpm / 68)². Steam pressure is held, so the boiler never limits the engine.",
    "The mill torque is either constant or proportional to speed. Both are assumed forms, not measurements of a mill.",
    "The governor is a proportional law with one lag and an assumed travel of 5–90% cut-off. Ball inertia, friction, dead band and valve-gear timing within a stroke are left out.",
  ],
  controls: [
    {
      title: "Mill",
      items: [
        control("load", "Mill load before", 4200, 2000, 5000, "N·m", 100),
        control("step", "Added load", 1200, 0, 2500, "N·m", 50),
        control("at", "Load applied at", 10, 5, 30, "s"),
        choice("law", "Mill torque", ["Rises with speed", "Constant"]),
      ],
    },
    {
      title: "Flywheel",
      items: [
        control("inertia", "Flywheel inertia", 2100, 1000, 8000, "kg·m²", 100),
      ],
    },
    {
      title: "Governor",
      items: [
        control("speed", "Set speed", 30, 20, 45, "rpm"),
        control("gain", "Governor gain", 6, 0.5, 20, "%/rpm", 0.5),
        control("lag", "Governor lag", 1.5, 0.2, 5, "s", 0.1),
      ],
    },
  ],
  solve(p) {
    const st = state(p);
    const { s, free, governed, before, after } = st;
    const power = (rpm: number) =>
      (millLoad(s, rpm, true) * rpm * rpmRad) / 1000;
    return {
      readings: [
        {
          label: "Governed speed under load",
          value: st.end,
          unit: "rpm",
          digits: 2,
        },
        {
          label: "Governor droop",
          value: s.set_rpm - st.end,
          unit: "rpm",
          digits: 2,
        },
        {
          label: "Flywheel only, speed under load",
          value: st.freeEnd,
          unit: "rpm",
          digits: 2,
        },
        {
          label: "Droop from the gain, linear",
          value: linearDroop_rpm(s, true),
          unit: "rpm",
          digits: 2,
        },
        {
          label: "Deepest governed sag",
          value: st.sag,
          unit: "rpm",
          digits: 2,
        },
        {
          label: "Governed settling time",
          value: st.settling_s,
          unit: "s",
          digits: 1,
        },
        {
          label: "Swing within one turn, before",
          value: before.swing_rpm,
          unit: "rpm",
          digits: 2,
        },
        {
          label: "Swing within one turn, governed",
          value: after.swing_rpm,
          unit: "rpm",
          digits: 2,
        },
        { label: "Cut-off before", value: st.rest, unit: "%", digits: 1 },
        {
          label: "Cut-off under load, governed",
          value: st.endCut,
          unit: "%",
          digits: 1,
        },
        {
          label: "Mill power, governed",
          value: power(st.end),
          unit: "kW",
          digits: 2,
        },
        {
          label: "Mill power, flywheel only",
          value: power(st.freeEnd),
          unit: "kW",
          digits: 2,
        },
        {
          label: "Flywheel energy at set speed",
          value: kinetic_J(s, s.set_rpm * rpmRad) / 1000,
          unit: "kJ",
          digits: 2,
        },
      ],
      warning: !before.continuous
        ? `This flywheel cannot carry the crank over dead centre at ${s.set_rpm} rpm. Its ${fixed(kinetic_J(s, s.set_rpm * rpmRad) / 1000)} kJ is less than the ${fixed(before.work_J / 1000)} kJ the torque swings by.`
        : st.end === 0
          ? "Even fully open, the governor cannot carry this load. The engine stops."
          : st.endCut >= cutCeiling
            ? "The governor is fully open. The speed now follows the load."
            : free.stall_s >= 0 && st.freeEnd === 0
              ? `Without the governor the engine stops ${fixed(free.stall_s - s.at_s)} s after the load comes on.`
              : governed.stall_s >= 0
                ? "The governed engine stops for a moment before the governor catches it."
                : undefined,
    };
  },
  plots(p) {
    const { s, rest, free, governed, before, after, end } = state(p);
    // First-order band: ω swings by ± ΔE / (2 J ω) about the turn mean.
    const half = governed.rpm.map((n, i) => {
      const work =
        across(governed.cut[i], (r) => r.swingPerTorque) *
        engineTorque(governed.cut[i], n);
      return n > 0
        ? Math.min(n, Math.abs(work) / (2 * s.inertia * n * rpmRad) / rpmRad)
        : 0;
    });
    const series = (label: string, ys: number[]) => ({
      label,
      points: ys.map((y, i) => ({ x: governed.time[i], y })),
    });
    const degrees = Array.from({ length: 361 }, (_, i) => i);
    const turn = (label: string, speed: number[]) => ({
      label,
      points: degrees.map((x) => ({ x, y: speed[x % 360] })),
    });
    const top = Math.ceil(Math.max(60, 1.4 * s.set_rpm));
    const speeds = Array.from({ length: 2 * top + 1 }, (_, i) => i / 2);
    const curve = (label: string, y: (rpm: number) => number) => ({
      label,
      points: speeds.map((x) => ({ x, y: Math.max(0, y(x)) })),
    });
    return [
      {
        title: "Speed over each turn: mean, fastest and slowest",
        axis: "Time (s)",
        unit: "rpm",
        lines: [
          series("No governor", free.rpm),
          series("Governed", governed.rpm),
          series(
            "Fastest",
            governed.rpm.map((n, i) => n + half[i]),
          ),
          series(
            "Slowest",
            governed.rpm.map((n, i) => n - half[i]),
          ),
        ],
        marker: { x: s.at_s, label: "Load applied" },
      },
      {
        title: "Speed within one turn",
        axis: "Crank (°)",
        unit: "rpm",
        lines: [
          turn("Before the load", before.speed),
          turn("Governed under load", after.speed),
        ],
      },
      {
        title: "Engine and mill torque",
        axis: "Speed (rpm)",
        unit: "N·m",
        lines: [
          curve("Fixed cut-off", (n) => engineTorque(rest, n)),
          curve("With governor", (n) =>
            engineTorque(governorTarget(s, rest, n), n),
          ),
          curve("Mill", (n) => millLoad(s, n, true)),
        ],
        marker: { x: end, label: "Governed" },
      },
    ];
  },
  draw(p, phase) {
    const { s, rest, freeEnd, end, endCut, after } = state(p);
    // The engine is shown at its governed state under load, in real time
    // when the period is four seconds.
    const turns = end > 0 ? Math.max(1, Math.round(end / 15)) : 0;
    const local = (phase * turns) % 1;
    const crank =
      (crankAngle(after.speed, after.continuous, local) * Math.PI) / 180;
    const pivot: Vec = [-22, 30],
      hub: Vec = [18, -24],
      span = 40,
      throw_ = 9,
      rod = 54;
    const pin: Vec = [
      hub[0] + throw_ * Math.sin(crank),
      hub[1] - throw_ * Math.cos(crank),
    ];
    // The beam tip lies on its own circle and one rod length from the pin.
    const dx = pin[0] - pivot[0],
      dy = pin[1] - pivot[1],
      reach = Math.hypot(dx, dy);
    const tilt =
      Math.atan2(dy, dx) +
      Math.acos((span * span + reach * reach - rod * rod) / (2 * span * reach));
    const right = polar(span, tilt, pivot),
      left = polar(-span, tilt, pivot);
    const piston = left[1] - 52;
    const admitting = Math.sin(crank) >= 0;
    // Governor balls: a conical pendulum, drawn against its set-speed pose.
    const top: Vec = [-40, 9],
      arm = 15;
    const pose = (rpm: number) =>
      (clamp(18 + 34 * (rpm / s.set_rpm), 12, 62) * Math.PI) / 180;
    const open = pose(end),
      side = Math.cos(2 * Math.PI * phase * turns);
    const ball = (angle: number, sign: number, turn = 1): Vec => [
      top[0] + sign * arm * Math.sin(angle) * turn,
      top[1] - arm * Math.cos(angle),
    ];
    const sleeve = top[1] - 2 * arm * Math.cos(open) + 6;
    const bar = (y: number, rpm: number, tone: "accent" | "metal"): Shape[] => [
      rect(52, y, 40, 4, { fill: "dark" }),
      rect(52, y, clamp((40 * rpm) / (1.25 * s.set_rpm), 0, 40), 4, {
        fill: tone,
      }),
    ];
    const weight = 4 + (10 * (s.load_Nm + s.step_Nm)) / 7500;
    const stone = -2 * Math.PI * phase * turns;
    return [
      // Floor, cylinder and piston.
      line(
        [
          [-98, -52],
          [98, -52],
        ],
        { stroke: "dark", width: 1.2 },
      ),
      rect(-72, -48, 20, 40, { fill: "dark", stroke: "metal" }),
      rect(-71, piston, 18, -9 - piston, {
        fill: admitting ? "hot" : "gas",
        opacity: 0.55,
      }),
      rect(-71, -47, 18, piston + 47, {
        fill: admitting ? "gas" : "hot",
        opacity: 0.55,
      }),
      rect(-71, piston - 1.5, 18, 3, { fill: "accent" }),
      line([[-62, piston], left], { stroke: "metal", width: 1.4 }),
      // Beam on its column.
      line(
        [
          [-22, -52],
          [-22, 30],
        ],
        { stroke: "dark", width: 4 },
      ),
      line([left, right], { stroke: "metal", width: 3.4 }),
      circle(pivot, 2.4, { fill: "metal" }),
      // Connecting rod, crank and flywheel.
      circle(hub, 24, { stroke: "metal", width: 3.2 }),
      ...Array.from({ length: 6 }, (_, i) =>
        line([hub, polar(22.5, -crank + (i * Math.PI) / 3, hub)], {
          stroke: "metal",
          width: 0.9,
        }),
      ),
      line([hub, pin], { stroke: "accent", width: 2.4 }),
      line([right, pin], { stroke: "metal", width: 1.8 }),
      circle(pin, 1.8, { fill: "accent" }),
      circle(hub, 2.6, { fill: "metal" }),
      // Governor: spindle, set-speed ghost, balls, sleeve and link to the valve.
      line(
        [
          [top[0], -52],
          [top[0], top[1] + 3],
        ],
        { stroke: "metal", width: 1.2 },
      ),
      ...[-1, 1].flatMap((sign) => [
        line([top, ball(pose(s.set_rpm), sign)], {
          stroke: "muted",
          dash: true,
          width: 0.6,
        }),
        line([top, ball(open, sign, side)], { stroke: "metal", width: 1.1 }),
        line([ball(open, sign, side), [top[0], sleeve]], {
          stroke: "metal",
          width: 0.8,
        }),
        circle(ball(open, sign, side), 3, { fill: "accent" }),
      ]),
      rect(top[0] - 2.5, sleeve - 1.5, 5, 3, { fill: "metal" }),
      line(
        [
          [top[0], sleeve],
          [-49.5, -12],
        ],
        { stroke: "good", width: 0.9 },
      ),
      rect(-52, -16, 5, 8, { fill: endCut >= cutCeiling ? "hot" : "good" }),
      // Belt to the mill, the stone and its load.
      line(
        [
          [hub[0], hub[1]],
          [72, -40],
        ],
        { stroke: "muted", dash: true, width: 0.7 },
      ),
      circle([72, -40], 10, { fill: "dark", stroke: "metal", width: 1.2 }),
      ...Array.from({ length: 4 }, (_, i) =>
        line(
          [
            polar(2, stone + (i * Math.PI) / 2, [72, -40]),
            polar(9, stone + (i * Math.PI) / 2, [72, -40]),
          ],
          { stroke: "muted", width: 0.8 },
        ),
      ),
      rect(72 - weight / 2, -29.5, weight, weight * 0.7, { fill: "hot" }),
      text(
        [72, -16],
        "mill " + (s.load_Nm + s.step_Nm).toFixed(0) + " N·m",
        "hot",
        4.5,
      ),
      // Speed under load, with and without the governor.
      ...bar(40, end, "accent"),
      ...bar(22, freeEnd, "metal"),
      ...[38, 20].map((y) =>
        line(
          [
            [84, y],
            [84, y + 8],
          ],
          { stroke: "muted", width: 0.6 },
        ),
      ),
      text([84, 51], "set " + s.set_rpm, "muted", 4),
      text([92, 34.5], "governed " + fixed(end) + " rpm", "accent", 4.5, "end"),
      text(
        [92, 16.5],
        "flywheel only " + fixed(freeEnd) + " rpm",
        "muted",
        4.5,
        "end",
      ),
      text([-40, 15.5], "governor", "muted", 4),
      text(
        [-62, 52],
        "cut-off " + fixed(rest, 0) + " → " + fixed(endCut, 0) + "%",
        "good",
        4.5,
      ),
      text(
        [92, 3],
        "± " + fixed(after.swing_rpm / 2) + " rpm within a turn",
        "accent",
        4.5,
        "end",
      ),
    ];
  },
  checks(p) {
    const st = state(p);
    const a = audits(p, () => audit(p));
    const { s, before } = st;
    const slope = slopes(a.small);
    const freeDroop = a.small.set_rpm - a.smallFree.rpm,
      governedDroop = a.small.set_rpm - a.smallGoverned.rpm;
    const freeLinear = linearDroop_rpm(a.small, false),
      governedLinear = linearDroop_rpm(a.small, true);
    const energy = [st.free, st.governed].map((r) => ({
      ...r,
      net: r.workIn_J - r.workOut_J,
    }));
    const kineticSwing =
      0.5 *
      s.inertia *
      rpmRad ** 2 *
      (before.fastest ** 2 - before.slowest ** 2);
    return [
      check(
        "Speed variation within one turn is separate from governor response over many turns",
        Math.abs(a.settled.rpm - a.settledHeavy.rpm) < 1e-4 &&
          (!before.continuous || a.swingHeavy.swing_rpm < before.swing_rpm),
        `Doubling the flywheel to ${a.heavy.inertia} kg·m² takes the swing within a turn from ${fixed(before.swing_rpm, 3)} to ${fixed(a.swingHeavy.swing_rpm, 3)} rpm${before.continuous ? "" : " (first-order estimates, no continuous turn)"}. The governed speed under load stays at ${fixed(a.settled.rpm, 4)} against ${fixed(a.settledHeavy.rpm, 4)} rpm.`,
      ),
      check(
        "Over each run, work in minus work out equals the change in kinetic energy",
        energy.every((r) =>
          near(r.net, r.kineticChange_J, 1e-6, 1e-6 * r.workIn_J),
        ),
        energy
          .map(
            (r, i) =>
              `${i ? "Governed" : "Flywheel only"}: ${fixed(r.workIn_J / 1000, 3)} − ${fixed(r.workOut_J / 1000, 3)} = ${fixed(r.net / 1000, 4)} kJ against ${fixed(r.kineticChange_J / 1000, 4)} kJ.`,
          )
          .join(" "),
      ),
      check(
        "With the governor off, the steady droop follows the torque–speed slopes",
        a.smallFree.settled && near(freeDroop, freeLinear, 0.02),
        `A ${fixed(a.small.step_Nm, 2)} N·m step settles ${fixed(freeDroop, 5)} rpm low. The slopes give ${fixed(a.small.step_Nm, 2)} / (${fixed(slope.mill, 2)} + ${fixed(-slope.engine, 2)}) = ${fixed(freeLinear, 5)} rpm.`,
      ),
      check(
        "A proportional governor leaves a steady droop that its gain predicts",
        a.settled.settled &&
          Math.abs(a.settled.rpm - st.end) < 1e-4 &&
          a.smallGoverned.settled &&
          near(governedDroop, governedLinear, 0.02),
        `The run settles at ${fixed(a.settled.rpm, 4)} rpm and the torque balance gives ${fixed(st.end, 4)} rpm. For a ${fixed(a.small.step_Nm, 2)} N·m step the droop is ${fixed(governedDroop, 5)} rpm against ${fixed(a.small.step_Nm, 2)} / (${s.gain} × ${fixed(slope.cut, 2)} + ${fixed(slope.mill - slope.engine, 2)}) = ${fixed(governedLinear, 5)} rpm.`,
      ),
      check(
        "Without a governor, a heavier flywheel only delays the fall",
        a.fall === 0 ||
          (a.fallHeavy < fallLimit_s
            ? near(a.fallHeavy, 2 * a.fall, 1e-3)
            : 2 * a.fall >= 0.999 * fallLimit_s),
        a.fall === 0
          ? "No load is added, so the speed does not fall."
          : a.fallHeavy < fallLimit_s
            ? `Half of the fall to ${fixed(st.freeEnd, 2)} rpm takes ${fixed(a.fall, 3)} s with ${s.inertia} kg·m² and ${fixed(a.fallHeavy, 3)} s with twice that.`
            : `Half of the fall takes ${fixed(a.fall, 1)} s with ${s.inertia} kg·m² and more than ${fallLimit_s} s with twice that.`,
      ),
      check(
        "Within one turn the flywheel solver’s speeds repeat when marched through time",
        a.turn
          ? near(a.turn.turns, 1, 2e-3) &&
              near(a.turn.end_rpm, before.speed[0], 2e-3) &&
              near(a.turn.fastest - a.turn.slowest, before.swing_rpm, 0.01)
          : kinetic_J(s, s.set_rpm * rpmRad) < before.work_J,
        a.turn
          ? `In ${fixed(60 / s.set_rpm, 3)} s the march covers ${fixed(a.turn.turns, 5)} turns and swings ${fixed(a.turn.fastest - a.turn.slowest, 3)} rpm against ${fixed(before.swing_rpm, 3)} rpm. Kinetic energy swings ${fixed(kineticSwing, 0)} J for ${fixed(before.work_J, 0)} J of work.`
          : `No continuous turn: the wheel holds ${fixed(kinetic_J(s, s.set_rpm * rpmRad), 0)} J at the mean speed and the torque swings ${fixed(before.work_J, 0)} J.`,
      ),
    ];
  },
};

export { state as millState, paramsAt as beamAt };
