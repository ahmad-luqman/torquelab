import { clamp } from "../../common";
import { arrow, circle, line, rect, text } from "../shapes";
import {
  check,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
} from "../types";

// A single free piston between a combustion chamber and a sealed bounce
// chamber, carrying the magnets of a linear generator. x is the length of
// the combustion chamber, from the cylinder head to the piston crown, and
// v = dx/dt. There is no crank, so the turning points follow from
//   m dv/dt = A (p_c − p_b) − (c_gen + c_fric) v.
// Combustion chamber, air-standard with constant γ:
//   x ≥ port          ports uncovered, p_c = scavenge pressure
//   compression       p_c = p_s (port/x)^γ from port closure
//   inner turning     fuel heat Q added at constant volume
//   expansion         p_c = p₃ (x_turn/x)^γ until the ports open again
// Opening the ports drops the gas to scavenge pressure. The internal
// energy that leaves, (p₄ − p_s) A port / (γ − 1), is the rejected heat.
// Bounce chamber: p_b = p_b0 (L / (L − (x − port)))^γ, never vented.
const gamma = 1.4; // assumed ratio of specific heats in both chambers
const scavenge_Pa = 120e3; // assumed pressure in the cylinder while the ports are open
const bore = 0.07; // m, assumed

export type FreePiston = {
  mass: number; // kg, piston with rod and magnets
  area: number; // m²
  port: number; // m, crown distance from the head at which the ports open
  bounceLength: number; // m, bounce chamber length with the crown at the ports
  bouncePressure: number; // Pa, bounce pressure with the crown at the ports
  fuel: number; // J of heat released per cycle
  load: number; // N·s/m, generator force per unit speed
  friction: number; // N·s/m, viscous friction
};

export const bounce_Pa = (s: FreePiston, x: number) =>
  s.bouncePressure *
  Math.pow(s.bounceLength / (s.bounceLength - (x - s.port)), gamma);
export const compression_Pa = (s: FreePiston, x: number) =>
  x >= s.port ? scavenge_Pa : scavenge_Pa * Math.pow(s.port / x, gamma);

// Where the two gas springs balance with the ports shut, by bisection.
export function equilibrium(s: FreePiston) {
  let lo = 1e-6 * s.port,
    hi = s.port;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (compression_Pa(s, mid) > bounce_Pa(s, mid)) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// Small-amplitude gas-spring formula: each adiabatic chamber has stiffness
// γ p A / length, and the two act in parallel on the piston.
export function springFrequency_Hz(s: FreePiston) {
  const x = equilibrium(s),
    p = compression_Pa(s, x),
    stiffness = gamma * s.area * (p / x + p / (s.bounceLength - (x - s.port)));
  return Math.sqrt(stiffness / s.mass) / (2 * Math.PI);
}

const coarse = 0.1; // step fineness for scans and sweeps; 0.02 for results
type Gas = (x: number) => number;
type State = { x: number; v: number; t: number; loss: number; gasWork: number };

// One classical Runge–Kutta step. `loss` accumulates ∫(c_gen + c_fric) v² dt
// and `gasWork` accumulates ∫ p_c A v dt.
function step(s: FreePiston, gas: Gas, q: State, h: number): State {
  const drag = s.load + s.friction;
  const p1 = gas(q.x),
    a1 = (s.area * (p1 - bounce_Pa(s, q.x)) - drag * q.v) / s.mass,
    x2 = q.x + (h / 2) * q.v,
    v2 = q.v + (h / 2) * a1,
    p2 = gas(x2),
    a2 = (s.area * (p2 - bounce_Pa(s, x2)) - drag * v2) / s.mass,
    x3 = q.x + (h / 2) * v2,
    v3 = q.v + (h / 2) * a2,
    p3 = gas(x3),
    a3 = (s.area * (p3 - bounce_Pa(s, x3)) - drag * v3) / s.mass,
    x4 = q.x + h * v3,
    v4 = q.v + h * a3,
    p4 = gas(x4),
    a4 = (s.area * (p4 - bounce_Pa(s, x4)) - drag * v4) / s.mass;
  return {
    x: q.x + (h / 6) * (q.v + 2 * v2 + 2 * v3 + v4),
    v: q.v + (h / 6) * (a1 + 2 * a2 + 2 * a3 + a4),
    t: q.t + h,
    loss:
      q.loss +
      (h / 6) * drag * (q.v * q.v + 2 * v2 * v2 + 2 * v3 * v3 + v4 * v4),
    gasWork:
      q.gasWork +
      (h / 6) * s.area * (p1 * q.v + 2 * p2 * v2 + 2 * p3 * v3 + p4 * v4),
  };
}

// Step size as a fraction of the local gas-spring time and of the time to
// cross what is left of either chamber.
function pace(s: FreePiston, gas: Gas, q: State, fineness: number) {
  const room = s.bounceLength - (q.x - s.port),
    stiffness = gamma * s.area * (gas(q.x) / q.x + bounce_Pa(s, q.x) / room),
    speed = Math.abs(q.v) + 1e-9;
  return (
    fineness *
    Math.min(Math.sqrt(s.mass / stiffness), q.x / speed, room / speed)
  );
}

// Advance until `event` turns positive, then shorten the last step by
// false position so the state lands on the event. Returns nothing if the
// piston leaves the cylinder, `fails` or never gets there.
function advance(
  s: FreePiston,
  gas: Gas,
  from: State,
  event: (q: State) => number,
  fineness: number,
  trace?: State[],
  fails?: (q: State) => boolean,
) {
  // Coarse runs, used for the sweeps, land on events less exactly.
  const exact = fineness >= coarse ? 1e-8 : 1e-13;
  let q = from;
  for (let i = 0; i < 20000; i++) {
    const h = pace(s, gas, q, fineness),
      next = step(s, gas, q, h);
    if (!(next.x > 0) || !(next.x < s.port + s.bounceLength) || fails?.(next))
      return undefined;
    const ahead = event(next);
    if (ahead >= 0) {
      let lo = 0,
        hi = h,
        fLo = event(q),
        fHi = ahead,
        landed = next;
      for (let k = 0; k < 30 && fHi > 0 && hi - lo > exact * h; k++) {
        const mid =
            fLo < 0 ? (lo * fHi - hi * fLo) / (fHi - fLo) : (lo + hi) / 2,
          trial = step(s, gas, q, mid),
          f = event(trial);
        if (f >= 0) {
          hi = mid;
          fHi = f;
          fLo /= 2;
          landed = trial;
        } else {
          lo = mid;
          fLo = f;
          fHi /= 2;
        }
      }
      trace?.push(landed);
      return landed;
    }
    q = next;
    trace?.push(q);
  }
  return undefined;
}

export type Cycle = {
  speed: number; // m/s inwards at port closure
  returnSpeed: number; // the same one cycle later
  turn: number; // m, inner turning point
  reach: number; // m, outer turning point
  ratio: number; // port / turn
  period: number; // s
  peak_Pa: number;
  release_Pa: number; // cylinder pressure as the ports open
  rejected: number; // J
  electric: number; // J
  friction: number; // J
  gasWork: number; // J, ∮ p_c dV from the integration
  kinetic: number; // J gained by the piston over the cycle
  fired: number; // s, time of the heat release
  opened: number; // s, time at which the ports open
  trace: State[];
};

// One cycle from port closure, the crown moving inwards at `speed`.
// Returns nothing when the piston cannot complete it.
export function cycle(
  s: FreePiston,
  speed: number,
  fineness = 0.02,
  keep = false,
): Cycle | undefined {
  const trace: State[] | undefined = keep ? [] : undefined;
  const start: State = {
    x: s.port,
    v: -Math.abs(speed),
    t: 0,
    loss: 0,
    gasWork: 0,
  };
  trace?.push(start);
  const squeeze: Gas = (x) => scavenge_Pa * Math.pow(s.port / x, gamma);
  // A piston that creeps to rest on a heavy load counts as turned.
  const turned = advance(s, squeeze, start, (q) => q.v + 1e-7, fineness, trace);
  if (!turned) return undefined;
  const turn = turned.x,
    peak = squeeze(turn) + ((gamma - 1) * s.fuel) / (s.area * turn);
  const expand: Gas = (x) => peak * Math.pow(turn / x, gamma);
  // Falling back before the ports open would leave burnt gas in the cylinder.
  const opened = advance(
    s,
    expand,
    turned,
    (q) => q.x - s.port,
    fineness,
    trace,
    (q) => q.v < 0,
  );
  if (!opened) return undefined;
  const release = expand(s.port);
  let reach = s.port;
  const back = advance(
    s,
    () => scavenge_Pa,
    opened,
    (q) => {
      reach = Math.max(reach, q.x);
      return q.v < 0 ? s.port - q.x : -1;
    },
    fineness,
    trace,
  );
  if (!back) return undefined;
  const drag = s.load + s.friction,
    share = drag > 0 ? s.load / drag : 0;
  return {
    speed: Math.abs(speed),
    returnSpeed: -back.v,
    turn,
    reach,
    ratio: s.port / turn,
    period: back.t,
    peak_Pa: peak,
    release_Pa: release,
    rejected: ((release - scavenge_Pa) * s.area * s.port) / (gamma - 1),
    electric: share * back.loss,
    friction: (1 - share) * back.loss,
    gasWork: back.gasWork,
    kinetic: (s.mass * (back.v * back.v - speed * speed)) / 2,
    fired: turned.t,
    opened: opened.t,
    trace: trace ?? [],
  };
}

// Port-closure kinetic energies tried when hunting for a steady cycle, J.
const energies = [0.05, 0.2, 0.8, 3, 10, 25, 60, 120, 250, 500, 1000, 2000];

export type Steady =
  ({ kind: "steady" | "runaway" } & Cycle) | { kind: "stalled" };

// The steady cycle is a fixed point of the map from one port-closure
// speed to the next. Scan for the fastest stable one, then close in on it
// by false position. With `guess`, look next to a neighbouring solution.
export function steady(
  s: FreePiston,
  fineness = 0.02,
  guess?: number,
  tolerance = 1e-7,
): Steady {
  const gain = (v: number, fine: number) => {
    const c = cycle(s, v, fine);
    return c ? c.returnSpeed - v : -v;
  };
  const refine = (
    lo: number,
    hi: number,
    fLo: number,
    fHi: number,
    fine: number,
    tolerance: number,
  ) => {
    for (let i = 0; i < 60 && hi - lo > tolerance * hi; i++) {
      const mid = (lo * fHi - hi * fLo) / (fHi - fLo),
        f = gain(mid, fine);
      if (f > 0) {
        lo = mid;
        fLo = f;
        fHi /= 2;
      } else {
        hi = mid;
        fHi = f;
        fLo /= 2;
      }
    }
    return (lo + hi) / 2;
  };
  let lo = 0,
    hi = 0,
    fLo = 0,
    fHi = 0;
  if (guess && guess > 0) {
    // Secant iteration from a neighbouring solution, accepted only if the
    // fixed point is stable (the gain falls as the speed rises).
    let v0 = guess,
      c0 = cycle(s, v0, fineness);
    let v1 = c0 ? c0.returnSpeed : 0;
    for (let i = 0; c0 && i < 8 && v1 > 0 && Number.isFinite(v1); i++) {
      const c1 = cycle(s, v1, fineness);
      if (!c1) break;
      const g0 = c0.returnSpeed - v0,
        g1 = c1.returnSpeed - v1,
        slope = (g1 - g0) / (v1 - v0);
      if (Math.abs(g1) <= tolerance * v1) {
        if (slope < 0 || v1 === v0) return { kind: "steady", ...c1 };
        break;
      }
      [v0, c0, v1] = [v1, c1, v1 - g1 / slope];
    }
  }
  if (!hi) {
    const speeds = energies.map((e) => Math.sqrt((2 * e) / s.mass)),
      gains = speeds.map((v) => gain(v, coarse));
    if (gains.at(-1)! > 0) {
      const wild = cycle(s, speeds.at(-1)!, fineness, true);
      return wild ? { kind: "runaway", ...wild } : { kind: "stalled" };
    }
    for (let i = speeds.length - 2; i >= 0 && !hi; i--)
      if (gains[i] > 0)
        [lo, hi, fLo, fHi] = [speeds[i], speeds[i + 1], gains[i], gains[i + 1]];
    if (!hi) return { kind: "stalled" };
  }
  let speed = refine(lo, hi, fLo, fHi, coarse, tolerance);
  if (fineness < coarse) {
    // Close in again with the finer integration.
    let width = 1e-4;
    for (let i = 0; i < 6; i++, width *= 10) {
      const a = gain(speed * (1 - width), fineness),
        b = gain(speed * (1 + width), fineness);
      if (a > 0 && b < 0) {
        speed = refine(
          speed * (1 - width),
          speed * (1 + width),
          a,
          b,
          fineness,
          1e-12,
        );
        break;
      }
    }
  }
  const found = cycle(s, speed, fineness, true);
  return found ? { kind: "steady", ...found } : { kind: "stalled" };
}

// Free oscillation on the two gas springs with the ports shut: no fuel,
// no load and no friction, released a little way from equilibrium.
export function freeOscillation_Hz(s: FreePiston, offset = 0.002) {
  const quiet = { ...s, fuel: 0, load: 0, friction: 0 },
    rest = equilibrium(quiet),
    squeeze: Gas = (x) => scavenge_Pa * Math.pow(quiet.port / x, gamma);
  const released: State = {
    x: rest * (1 - offset),
    v: 0,
    t: 0,
    loss: 0,
    gasWork: 0,
  };
  // Half a period later the piston is momentarily at rest again.
  const away = advance(quiet, squeeze, released, (q) => q.x - rest, 0.01);
  const halted = away && advance(quiet, squeeze, away, (q) => -q.v, 0.01);
  return halted ? 1 / (2 * halted.t) : 0;
}

const setupOf = (p: Params): FreePiston => ({
  mass: p.mass,
  area: (Math.PI * bore * bore) / 4,
  port: p.port / 1000,
  bounceLength: p.blen / 1000,
  bouncePressure: p.bpress * 1e5,
  fuel: p.fuel,
  load: p.load,
  friction: p.friction,
});

const ratioCap = 60; // plotted compression ratios are clamped here
const fuelStep = 50; // J between the plotted fuel lines
// Plotted loads, with the current load added so each curve passes through
// the operating point.
const loads = (now: number) => {
  const grid = Array.from({ length: 31 }, (_, i) => 45 + 2.5 * i);
  return grid.includes(now) ? grid : [...grid, now].sort((a, b) => a - b);
};

type Point = { ratio: number; hz: number };
// Follow the steady cycle outwards from the current load, so each solve
// starts next to its neighbour.
function sweep(s: FreePiston, xs: number[], guess?: number): Point[] {
  const rest = s.port / equilibrium(s),
    first = xs.indexOf(s.load),
    points: Point[] = [];
  const walk = (start: number, end: number, by: number) => {
    let near = guess,
      kind = "";
    for (let i = start; i !== end; i += by) {
      // More load cannot restart a stalled piston, and less cannot steady
      // one that has already run away.
      const settled =
        (kind === "stalled" && by > 0) || (kind === "runaway" && by < 0);
      const found = settled
        ? undefined
        : steady({ ...s, load: xs[i] }, 0.15, near, 1e-4);
      if (found) {
        kind = found.kind;
        near = found.kind === "steady" ? found.speed : undefined;
      }
      points[i] =
        !found || found.kind === "runaway"
          ? kind === "stalled"
            ? { ratio: rest, hz: 0 }
            : {
                ratio: ratioCap,
                hz:
                  points[i - by]?.hz ??
                  (found?.kind === "runaway" ? 1 / found.period : 0),
              }
          : found.kind === "stalled"
            ? { ratio: rest, hz: 0 }
            : {
                ratio: Math.min(ratioCap, found.ratio),
                hz: 1 / found.period,
              };
    }
  };
  walk(first, xs.length, 1);
  walk(first - 1, -1, -1);
  return points;
}

type Solved = {
  s: FreePiston;
  run: Steady;
  rest: number;
  sweeps?: { loads: number[]; fuels: number[]; lines: Point[][] };
};
let cached: { key: string; value: Solved } | undefined;
function state(p: Params) {
  const key = [
    p.fuel,
    p.load,
    p.friction,
    p.mass,
    p.port,
    p.bpress,
    p.blen,
  ].join();
  if (cached?.key !== key) {
    const s = setupOf(p);
    cached = { key, value: { s, run: steady(s), rest: equilibrium(s) } };
  }
  return cached.value;
}

// Piston position and speed at a time within the steady cycle.
function locate(run: Cycle, time: number) {
  const trace = run.trace;
  let lo = 0,
    hi = trace.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (trace[mid].t <= time) lo = mid;
    else hi = mid;
  }
  const a = trace[lo],
    b = trace[hi],
    f = b.t > a.t ? clamp((time - a.t) / (b.t - a.t)) : 0;
  return { x: a.x + f * (b.x - a.x), v: a.v + f * (b.v - a.v) };
}

const peakSpeed = (run: Cycle) =>
  run.trace.reduce((peak, q) => Math.max(peak, Math.abs(q.v)), 0);

// Assumed thresholds for the two warnings.
const lowRatio = 6,
  highPressure_Pa = 250e5;

export function freeFrame(p: Params, phase: number) {
  const { s, run, rest } = state(p);
  const moving = run.kind !== "stalled";
  // The paused frame shows the expansion stroke, just after firing.
  const time = moving
    ? (phase * run.period + run.fired + 0.1 * run.period) % run.period
    : 0;
  const at = moving ? locate(run, time) : { x: rest, v: 0 };
  const fast = moving ? peakSpeed(run) : 1;

  const squeeze = compression_Pa(s, at.x),
    peak = moving ? run.peak_Pa : squeeze,
    burning = moving && time >= run.fired && time < run.opened,
    open = at.x >= s.port,
    pressure = burning ? peak * Math.pow(run.turn / at.x, gamma) : squeeze;
  const glow =
    0.25 +
    0.55 *
      clamp(
        Math.log(pressure / scavenge_Pa) /
          Math.log(Math.max(peak / scavenge_Pa, 1.001)),
      );
  const spring = bounce_Pa(s, at.x),
    stiffest = bounce_Pa(s, moving ? run.reach : rest),
    softest = bounce_Pa(s, moving ? run.turn : rest);
  return {
    s,
    run,
    moving,
    time,
    at,
    fast,
    burning,
    open,
    glow,
    spring,
    stiffest,
    softest,
  };
}

export const freePiston: Bench = {
  id: "free-piston",
  name: "Free-piston engine generator",
  family: "Heat engines and cycles",
  question:
    "With no crank to fix the stroke, what sets a free piston's compression ratio and running frequency?",
  summary:
    "Add fuel or lighten the generator load and watch the piston drive deeper into the cylinder. Small changes move the compression ratio a long way, which is why these engines need active control.",
  source: {
    label:
      "Sandia National Laboratories · Free-piston linear alternator engine",
    url: "https://www.sandia.gov/research/publications/details/free-piston-linear-alternator-engine-2010-08-01/",
  },
  period_s: 3,
  limits: [
    "Air-standard gas with an assumed γ = 1.4 in both chambers, no heat loss and no leakage. All the fuel heat is released at the inner turning point, whatever the compression.",
    "Scavenging is ideal: the cylinder returns to an assumed 1.2 bar whenever the ports are open. The bore is an assumed 70 mm.",
    "The generator force is proportional to speed and friction is viscous. A real machine shapes the generator current each stroke to hold the turning points.",
    "Plotted compression ratios stop at 60 : 1. Where the piston would run away, the plotted frequency is held flat at the nearest value the solver found, which is not a steady one if the current setting itself runs away.",
    "This is a single-piston idealisation with no control system. The warnings use assumed thresholds of 6 : 1 and 250 bar. No figure here is taken from the cited work.",
  ],
  controls: [
    {
      title: "Fuel and load",
      items: [
        control("fuel", "Fuel heat per cycle", 400, 250, 500, "J", 5),
        control("load", "Generator load", 60, 45, 120, "N·s/m"),
        control("friction", "Friction", 12, 2, 30, "N·s/m"),
      ],
    },
    {
      title: "Piston and chambers",
      items: [
        control("mass", "Moving mass", 2.5, 1.5, 3.5, "kg", 0.1),
        control("port", "Ports from the head", 80, 65, 100, "mm"),
        control(
          "bpress",
          "Bounce pressure at port closure",
          3,
          2,
          5,
          "bar",
          0.1,
        ),
        control("blen", "Bounce chamber length", 100, 70, 150, "mm", 5),
      ],
    },
  ],
  solve(p) {
    const { s, run, rest } = state(p);
    const moving = run.kind !== "stalled";
    const hz = moving ? 1 / run.period : 0;
    return {
      readings: [
        {
          label: "Compression ratio",
          value: moving ? run.ratio : s.port / rest,
          unit: ": 1",
          digits: 2,
        },
        { label: "Frequency", value: hz, unit: "Hz", digits: 2 },
        {
          label: "Stroke",
          value: moving ? 1000 * (run.reach - run.turn) : 0,
          unit: "mm",
        },
        {
          label: "Electrical power",
          value: moving ? (run.electric * hz) / 1000 : 0,
          unit: "kW",
          digits: 2,
        },
        {
          label: "Electrical work per cycle",
          value: moving ? run.electric : 0,
          unit: "J",
        },
        {
          label: "Friction per cycle",
          value: moving ? run.friction : 0,
          unit: "J",
        },
        {
          label: "Heat rejected per cycle",
          value: moving ? run.rejected : 0,
          unit: "J",
        },
        {
          label: "Fuel to electricity",
          value: moving && s.fuel > 0 ? (100 * run.electric) / s.fuel : 0,
          unit: "%",
        },
        {
          label: "Peak pressure",
          value: (moving ? run.peak_Pa : compression_Pa(s, rest)) / 1e5,
          unit: "bar",
        },
        {
          label: "Peak piston speed",
          value: moving ? peakSpeed(run) : 0,
          unit: "m/s",
          digits: 2,
        },
        {
          label: "Inner turning point from the head",
          value: 1000 * (moving ? run.turn : rest),
          unit: "mm",
          digits: 2,
        },
        {
          label: "Outer turning point from the head",
          value: 1000 * (moving ? run.reach : rest),
          unit: "mm",
        },
        {
          label: "Gas-spring frequency with no fuel or load",
          value: springFrequency_Hz(s),
          unit: "Hz",
          digits: 2,
        },
      ],
      warning:
        run.kind === "stalled"
          ? "No steady cycle. The fuel cannot carry the piston out to the ports, so it comes to rest between the gas springs."
          : run.kind === "runaway"
            ? "Runaway. The load takes less than each cycle adds, so the piston drives deeper every stroke. The readings are for the fastest cycle tried, which is not steady."
            : run.peak_Pa > highPressure_Pa
              ? "Over-compression. The load takes too little energy, so the piston drives almost to the head."
              : run.ratio < lowRatio
                ? "Compression is too low to ignite a real charge. The model releases the fuel heat regardless."
                : undefined,
    };
  },
  plots(p) {
    const solved = state(p),
      { s, run, rest } = solved;
    if (!solved.sweeps) {
      const xs = loads(s.load),
        fuels = [s.fuel - fuelStep, s.fuel, s.fuel + fuelStep],
        guess = run.kind === "steady" ? run.speed : undefined;
      solved.sweeps = {
        loads: xs,
        fuels,
        lines: fuels.map((fuel) => sweep({ ...s, fuel }, xs, guess)),
      };
    }
    const { loads: xs, fuels, lines } = solved.sweeps;
    const byFuel = (value: (q: Point) => number) =>
      lines.map((points, i) => ({
        label: `${fuels[i].toFixed(0)} J`,
        points: points.map((q, j) => ({ x: xs[j], y: value(q) })),
      }));
    const shares = Array.from({ length: 101 }, (_, i) => i);
    const moving = run.kind !== "stalled";
    const middle = moving ? (run.turn + run.reach) / 2 : rest,
      swing = moving ? (run.reach - run.turn) / 2 : 0;
    return [
      {
        title: "Compression ratio against generator load at three fuel heats",
        axis: "Load (N·s/m)",
        unit: ": 1",
        lines: byFuel((q) => q.ratio),
        marker: { x: p.load, label: "Now" },
      },
      {
        title: "Frequency against generator load at three fuel heats",
        axis: "Load (N·s/m)",
        unit: "Hz",
        lines: byFuel((q) => q.hz),
        marker: { x: p.load, label: "Now" },
      },
      {
        title: "Piston position over one cycle",
        axis: "Time (% of cycle)",
        unit: "mm",
        lines: [
          {
            label: "Free piston",
            points: shares.map((x) => ({
              x,
              y: 1000 * (moving ? locate(run, (x / 100) * run.period).x : rest),
            })),
          },
          {
            // A crank would trace a sinusoid between the same turning points.
            label: "Crank",
            points: shares.map((x) => ({
              x,
              y:
                1000 *
                (middle -
                  swing *
                    Math.cos(
                      moving
                        ? (2 * Math.PI * ((x / 100) * run.period - run.fired)) /
                            run.period
                        : 0,
                    )),
            })),
          },
        ],
      },
    ];
  },
  draw(p, phase) {
    const {
      s,
      run,
      time,
      at,
      fast,
      burning,
      open,
      glow,
      spring,
      stiffest,
      softest,
    } = freeFrame(p, phase);
    const moving = run.kind !== "stalled";
    // Scene units per metre. The crown can travel `reach` at most.
    const reach = 50,
      k = reach / (s.port + s.bounceLength);
    const y = 2,
      half = 11,
      head = -94,
      body = 10,
      magnets = 12;
    const crown = head + k * at.x,
      liner = head + reach + body,
      stator = liner + 2,
      statorEnd = stator + reach + magnets,
      link = body + 2 * reach + 4 + magnets + body, // crown to bounce-piston face
      face = crown + link,
      end = head + link + reach,
      ports = head + k * s.port;
    const wall = (yy: number, from: number, to: number) =>
      line(
        [
          [from, yy],
          [to, yy],
        ],
        { width: 2 },
      );
    const shapes: Shape[] = [
      // Combustion chamber gas and bounce chamber gas.
      rect(head, y - half, crown - head, 2 * half, {
        fill: burning ? "hot" : "cool",
        opacity: glow,
      }),
      rect(face, y - half, end - face, 2 * half, {
        fill: "gas",
        opacity:
          0.25 +
          0.5 * clamp((spring - softest) / Math.max(stiffest - softest, 1)),
      }),
      // Combustion liner with an exhaust port above and a scavenge port below.
      ...[1, -1].flatMap((side) => [
        wall(y + side * half, head, ports),
        wall(y + side * half, ports + 4, liner),
        line(
          [
            [ports, y + side * half],
            [ports, y + side * (half + 7)],
          ],
          { width: 1.2 },
        ),
        line(
          [
            [ports + 4, y + side * half],
            [ports + 4, y + side * (half + 7)],
          ],
          { width: 1.2 },
        ),
        // Bounce cylinder.
        wall(y + side * half, head + link - body - 1, end),
        // Stator coils of the linear generator.
        rect(stator, y + side * 9.5 - 3.5, statorEnd - stator, 7, {
          fill: "dark",
          stroke: "metal",
          width: 0.6,
        }),
        ...Array.from({ length: 8 }, (_, i) =>
          rect(
            stator + 2 + (i * (statorEnd - stator - 4)) / 8,
            y + side * 9.5 - 2,
            (statorEnd - stator - 4) / 8 - 1.5,
            4,
            {
              fill: "field",
              opacity: 0.15 + (0.85 * Math.abs(at.v)) / fast,
            },
          ),
        ),
      ]),
      line(
        [
          [head, y - half],
          [head, y + half],
        ],
        { width: 2 },
      ),
      line(
        [
          [end, y - half],
          [end, y + half],
        ],
        { width: 2 },
      ),
      rect(head - 4, y - 1.2, 4, 2.4, { fill: "metal" }),
      // The moving assembly: piston, rod with magnets, bounce piston.
      line(
        [
          [crown + body, y],
          [face - body, y],
        ],
        { width: 2.2 },
      ),
      rect(crown, y - half + 0.8, body, 2 * half - 1.6, { fill: "accent" }),
      rect(face - body, y - half + 0.8, body, 2 * half - 1.6, {
        fill: "accent",
      }),
      ...Array.from({ length: 4 }, (_, i) =>
        rect(crown + body + reach + 2 + i * 3, y - 4.5, 3, 9, {
          fill: i % 2 ? "cool" : "hot",
        }),
      ),
      text([head, y + half + 10], "combustion", "hot", 4, "start"),
      text([end, y - half - 8], "bounce chamber", "gas", 4, "end"),
      text(
        [(stator + statorEnd) / 2, y + half + 6],
        "linear generator",
        "field",
        4,
      ),
      text([ports + 2, y - half - 12], "ports", "muted", 4),
      text(
        [0, 50],
        moving
          ? `${run.ratio.toFixed(1)} : 1 at ${(1 / run.period).toFixed(1)} Hz`
          : "at rest between the gas springs",
        "accent",
        6,
      ),
      text(
        [0, 42],
        moving
          ? `${(run.electric / run.period / 1000).toFixed(2)} kW electric from ${s.fuel.toFixed(0)} J of fuel heat per cycle`
          : "no steady cycle at these settings",
        "muted",
        4.5,
      ),
    ];
    if (moving) {
      // The generator force opposes the motion.
      const middle = crown + body + reach + 2 + magnets / 2,
        pull = (-16 * at.v) / fast;
      // Near a turning point the force is too small to draw.
      if (Math.abs(pull) > 4)
        shapes.push(
          arrow([middle, y - half - 9], [middle + pull, y - half - 9], "force"),
        );
      shapes.push(
        text(
          [(stator + statorEnd) / 2, y - half - 18],
          "generator force",
          "force",
          4,
        ),
      );
      if (burning && time - run.fired < 0.04 * run.period)
        shapes.push(circle([head + 3, y], 3, { fill: "force" }));
      if (open)
        shapes.push(
          arrow([ports + 2, y + half - 2], [ports + 2, y + half + 8], "hot"),
          arrow([ports + 2, y - half - 8], [ports + 2, y - half + 2], "cool"),
        );
    }
    return shapes;
  },
  checks(p) {
    const { s, run } = state(p);
    // With nothing cycling here, check the balance at a fixed fuel and load.
    const fixed = { ...s, fuel: 400, load: 60 };
    let own: Cycle | undefined,
      basis = s,
      note = "";
    if (run.kind !== "stalled") {
      own = run;
      if (run.kind === "runaway") note = " (not yet steady)";
    } else {
      const again = steady(fixed);
      own =
        again.kind !== "stalled"
          ? again
          : cycle(fixed, Math.sqrt(200 / s.mass));
      basis = fixed;
      note = " (at 400 J and 60 N·s/m, since nothing cycles at these settings)";
    }
    const quiet = { ...s, fuel: 0, load: 0, friction: 0 };
    const formula = springFrequency_Hz(quiet),
      swung = freeOscillation_Hz(quiet);
    const speed = own?.speed ?? Math.sqrt(200 / s.mass),
      bounced = cycle(quiet, speed);
    const out = own
        ? own.electric + own.friction + own.rejected + own.kinetic
        : 0,
      otto = own ? basis.fuel * (1 - Math.pow(own.ratio, 1 - gamma)) : 0;
    return [
      check(
        "Over a steady cycle the fuel heat equals electrical work plus friction plus rejected heat; with no fuel and no load the piston oscillates on the gas springs at the small-amplitude frequency",
        !!own &&
          near(out, basis.fuel, 1e-6) &&
          (note !== "" || Math.abs(own.kinetic) < 1e-6 * basis.fuel) &&
          near(swung, formula, 1e-4),
        own
          ? `${basis.fuel.toFixed(1)} J of fuel heat against ${own.electric.toFixed(3)} + ${own.friction.toFixed(3)} + ${own.rejected.toFixed(3)} J, with ${own.kinetic.toExponential(1)} J gained by the piston${note}. Free oscillation: ${swung.toFixed(4)} Hz integrated, ${formula.toFixed(4)} Hz from γ p A / length for each chamber.`
          : "No cycle could be completed.",
      ),
      check(
        "The gas does the work of an Otto cycle at whatever compression ratio the piston reaches, Q (1 − r^(1 − γ))",
        !!own && near(own.gasWork, otto, 1e-6),
        own
          ? `∮p dV along the integrated motion is ${own.gasWork.toFixed(3)} J. The closed form at ${own.ratio.toFixed(3)} : 1 gives ${otto.toFixed(3)} J${note}.`
          : "No cycle could be completed.",
      ),
      check(
        "With no fuel, load or friction the two gas springs return the piston to port closure at the speed it left",
        !!bounced && near(bounced.returnSpeed, speed, 1e-7),
        `Sent in at ${speed.toFixed(5)} m/s, back at ${(bounced?.returnSpeed ?? 0).toFixed(5)} m/s after turning ${(1000 * (bounced?.turn ?? 0)).toFixed(3)} mm from the head.`,
      ),
    ];
  },
};
