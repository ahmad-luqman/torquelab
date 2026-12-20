import { evaluate } from "../../bench";
import { defaults, getMachine } from "../../catalog";
import { clamp, rpmRad } from "../../common";
import { materialInertia } from "../../materials";
import { roadRun } from "../../road";
import { roadDefaults, vehicle } from "../../roadPlan";
import { arrow, circle, line, polar, rect, text } from "../shapes";
import {
  check,
  control,
  type Bench,
  type Params,
  type Shape,
  type Vec,
} from "../types";

// The engine is the existing inline-four at full throttle, called through
// evaluate() and left unchanged. The car is the one the road model uses.
// This file adds a clutch, a grip limit and a gearbox between them.
const machine = getMachine("i4");
const engine: Params = { ...defaults(machine), throttle: 100 };
// The road model's shaft inertia: the preset's flywheel plus the pistons.
export const engineInertia = engine.inertia + materialInertia(machine, engine);
const {
  mass_kg,
  radius_m,
  efficiency,
  dragArea_m2,
  density_kg_m3,
  rolling,
  gravity_m_s2,
} = vehicle;

// Assumed overall ratios, gearbox times final drive. Second and third are
// the two ratios the road model compares.
export const overallRatios = [13, 8, 5, 3.6];
// Assumed lowest speed the driver lets the engine fall to before easing
// the clutch.
export const floor_rad_s = 1000 * rpmRad;
export const target_m_s = 100 / 3.6;
const step_s = 0.005,
  limit_s = 60;

export const weight_N = mass_kg * gravity_m_s2;
export const roadLoad_N = (v: number) =>
  weight_N * rolling + 0.5 * density_kg_m3 * dragArea_m2 * v * v;

// Full-throttle torque with every cylinder firing and with fuel cut to all
// four, and the full fuel flow, every 100 rpm. A time step interpolates.
const tableStep_rpm = 100;
type EnginePoint = { fired: number; motored: number; fuel: number };
let table: EnginePoint[] | undefined;
function rows() {
  table ??= Array.from(
    { length: machine.limit / tableStep_rpm + 1 },
    (_, i) => {
      const rpm = i * tableStep_rpm;
      const on = evaluate(machine, engine, rpm),
        off = evaluate(machine, { ...engine, cut: 15 }, rpm);
      return { fired: on.torque, motored: off.torque, fuel: on.fuel };
    },
  );
  return table;
}
export function engineAt(omega: number): EnginePoint {
  const all = rows();
  const s = clamp(omega / rpmRad / tableStep_rpm, 0, all.length - 1);
  const i = Math.min(all.length - 2, Math.floor(s)),
    f = s - i;
  const a = all[i],
    b = all[i + 1];
  return {
    fired: a.fired + f * (b.fired - a.fired),
    motored: a.motored + f * (b.motored - a.motored),
    fuel: a.fuel + f * (b.fuel - a.fuel),
  };
}
// The share of firing events that gives a torque between motored and fired.
// The engine model adds cylinders linearly, so the blend is exact for it.
export const firingShare = (e: EnginePoint, torque: number) =>
  clamp((torque - e.motored) / (e.fired - e.motored));

export type LaunchSetup = {
  ratios: number[]; // overall ratios, first gear first
  launch_rad_s: number; // engine speed as the clutch starts to bite
  slip_Nm: number; // clutch torque while it slips
  grip_N: number; // largest wheel force the tyres carry
  shift_rad_s: number; // engine speed that triggers an upshift
  shift_s: number; // time the clutch stays open in a shift
  start_m_s: number; // 0 for a standing start, else a locked rolling start
  target_m_s: number;
  limit_s: number;
};

// Slipping with the engine above the gearbox input: "launch", "held" once
// the engine has reached its floor, and "resync" after an upshift. "drag" is
// the car pulling a slow engine up. Each mode has smooth rates, so a step
// can run through a meeting of speeds and be brought back onto it.
export type Mode = "launch" | "held" | "resync" | "drag" | "locked" | "open";
const slips = (mode: Mode) => mode !== "locked" && mode !== "open";

// State: road speed, distance, engine speed, fuel (kg), crank work, road
// work, transmission loss, clutch heat (J) and time at the grip limit (s).
type State = number[];

// Forces, torques and the rate of every state in one mode.
export function driveline(s: LaunchSetup, mode: Mode, gear: number, y: State) {
  const k = s.ratios[gear] / radius_m,
    J = engineInertia,
    eta = efficiency;
  const v = Math.max(0, y[0]),
    w = Math.max(0, y[2]);
  const e = engineAt(w);
  const road = roadLoad_N(v);
  let torque = 0, // brake torque at the crank
    clutch = 0, // torque into the gearbox, positive when driving
    force = 0, // at the driven wheels
    dw = 0,
    a = 0,
    gripped = false;
  if (mode === "open") {
    // Fuel is cut and the engine coasts down against its own losses.
    torque = e.motored;
    dw = w > 0 ? torque / J : 0;
    a = -road / mass_kg;
  } else if (mode === "locked") {
    // The road model's locked gear, including its back-drive rule.
    torque = e.fired;
    const factor = mass_kg * torque + J * k * road >= 0 ? eta : 1 / eta;
    a = (torque - road / (factor * k)) / ((J + mass_kg / (factor * k * k)) * k);
    clutch = torque - J * k * a;
    force = clutch * k * factor;
    if (force > s.grip_N) {
      // Fuel is cut on some firing events until the tyres just hold.
      gripped = true;
      force = s.grip_N;
      a = (force - road) / mass_kg;
      clutch = force / (eta * k);
      torque = clutch + J * k * a;
    }
    dw = k * a;
  } else {
    const above = mode !== "drag";
    const gripTorque = above ? s.grip_N / (eta * k) : (s.grip_N * eta) / k;
    let c = Math.min(s.slip_Nm, gripTorque);
    if (above) {
      if (mode === "resync")
        torque = e.motored; // fuel stays cut until the speeds meet
      else {
        // At the floor the driver eases the clutch so the engine holds.
        if (mode === "held") c = Math.min(c, Math.max(0, e.fired));
        // Fuel is cut as needed so the engine never runs away from the car.
        torque = Math.min(e.fired, c);
      }
      dw = (torque - c) / J;
      clutch = c;
      force = eta * k * c;
    } else {
      // The car drags the engine up to speed.
      torque = e.fired;
      dw = (torque + c) / J;
      clutch = -c;
      force = (-k * c) / eta;
    }
    gripped = c >= gripTorque;
    a = (force - road) / mass_kg;
  }
  if (v <= 0 && a < 0) a = 0; // a stopped car stays put
  const heat_W = slips(mode) ? Math.abs(clutch * (w - k * v)) : 0;
  return {
    k,
    torque,
    clutch,
    force,
    road,
    gripped,
    rates: [
      a,
      v,
      dw,
      firingShare(e, torque) * e.fuel,
      torque * w,
      road * v,
      (clutch * k - force) * v,
      heat_W,
      gripped ? 1 : 0,
    ],
  };
}

function rk4(f: (y: State) => State, y: State, h: number): State {
  const add = (k: State, c: number) => y.map((v, i) => v + c * k[i]);
  const a = f(y),
    b = f(add(a, h / 2)),
    c = f(add(b, h / 2)),
    d = f(add(c, h));
  return y.map((v, i) => v + (h * (a[i] + 2 * b[i] + 2 * c[i] + d[i])) / 6);
}

export type LaunchSample = {
  t: number;
  v: number;
  x: number;
  w: number;
  shaft: number; // gearbox input speed in the selected gear, rad/s
  gear: number;
  mode: Mode;
  force: number;
  road: number;
  heat: number;
  gripped: boolean;
};

// What one gear change did, with the rates a small change in shift time
// acts through.
export type ShiftRecord = {
  start_s: number;
  engage_s: number;
  lock_s: number; // −1 while the clutch has not locked again
  coast: number; // car deceleration with the clutch open, m/s²
  spin: number; // engine deceleration with the clutch open, rad/s²
  k: number; // rad/s of gearbox input per m/s in the new gear
  closing: number; // rate of change of the speed gap just before locking
  slipAccel: number; // car acceleration just before locking
  lockedAccel: number; // and just after
};

// From rest (or a rolling locked start) to the target speed.
export function launchRun(s: LaunchSetup) {
  const last = s.ratios.length - 1;
  const k = (g: number) => s.ratios[g] / radius_m;
  let gear = 0,
    mode: Mode = s.start_m_s > 0 ? "locked" : "launch";
  let y: State = [
    s.start_m_s,
    0,
    mode === "locked" ? k(0) * s.start_m_s : s.launch_rad_s,
    0,
    0,
    0,
    0,
    0,
    0,
  ];
  const start = [...y];
  let t = 0,
    openUntil = 0,
    reached = false,
    lock_s = -1,
    lock_rad_s = y[2],
    resync_s = 0,
    peak_N = 0;
  const samples: LaunchSample[] = [];
  const shifts: ShiftRecord[] = [];
  const record = () => {
    const now = driveline(s, mode, gear, y);
    peak_N = Math.max(peak_N, now.force);
    samples.push({
      t,
      v: y[0],
      x: y[1],
      w: y[2],
      shaft: now.k * y[0],
      gear,
      mode,
      force: now.force,
      road: now.road,
      heat: y[7],
      gripped: now.gripped,
    });
  };
  const lock = () => {
    const before = driveline(s, mode, gear, y);
    y[2] = k(gear) * y[0];
    if (mode === "launch" || mode === "held") {
      lock_s = t;
      lock_rad_s = y[2];
    } else {
      const shift = shifts.at(-1)!;
      shift.lock_s = t;
      shift.closing = before.rates[2] - before.k * before.rates[0];
      shift.slipAccel = before.rates[0];
      shift.lockedAccel = driveline(s, "locked", gear, y).rates[0];
      resync_s += t - shift.engage_s;
    }
    mode = "locked";
  };
  // The clutch closes on the next gear.
  const engage = () => {
    const open = driveline(s, "open", gear, y);
    const shift = shifts.at(-1)!;
    shift.engage_s = t;
    shift.coast = -open.rates[0];
    shift.spin = -open.rates[2];
    const gap = y[2] - k(gear) * y[0];
    mode = gap >= 0 ? "resync" : "drag";
    if (Math.abs(gap) < 1e-9) lock();
  };
  record();
  for (let guard = 0; guard < 1e6 && !reached; guard++) {
    if (t >= s.limit_s - 1e-12) break;
    if (mode === "locked" && gear < last && y[2] >= s.shift_rad_s) {
      gear++;
      shifts.push({
        start_s: t,
        engage_s: t,
        lock_s: -1,
        coast: 0,
        spin: 0,
        k: k(gear),
        closing: 0,
        slipAccel: 0,
        lockedAccel: 0,
      });
      mode = "open";
      openUntil = t + s.shift_s;
      record();
    }
    if (mode === "open" && t >= openUntil - 1e-12) {
      engage();
      record();
      continue;
    }
    const now = mode as Mode,
      g = gear,
      ratio = k(gear);
    const f = (q: State) => driveline(s, now, g, q).rates;
    let h = Math.min(
      step_s,
      s.limit_s - t,
      now === "open" ? openUntil - t : Infinity,
    );
    // Each event is negative before it happens.
    const events: [(q: State) => number, () => void][] = [
      [(q) => q[0] - s.target_m_s, () => (reached = true)],
    ];
    if (now === "launch")
      events.push([
        (q) => floor_rad_s - q[2],
        () => {
          y[2] = floor_rad_s;
          mode = "held";
        },
      ]);
    if (slips(now))
      events.push([
        (q) => (now === "drag" ? -1 : 1) * (ratio * q[0] - q[2]),
        lock,
      ]);
    else if (now === "locked" && g < last)
      events.push([(q) => q[2] - s.shift_rad_s, () => {}]);
    let next = rk4(f, y, h),
      hit: (() => void) | undefined;
    for (const [event, apply] of events)
      if (event(y) < 0 && event(next) >= 0) {
        // Land on the event instead of stepping through it.
        let low = 0,
          high = h;
        for (let i = 0; i < 50; i++) {
          const mid = (low + high) / 2;
          if (event(rk4(f, y, mid)) >= 0) high = mid;
          else low = mid;
        }
        h = high;
        next = rk4(f, y, h);
        hit = apply;
      }
    y = next;
    t += h;
    hit?.();
    record();
  }
  const kinetic = (v: number) => 0.5 * mass_kg * v * v,
    spinning = (w: number) => 0.5 * engineInertia * w * w;
  const car_J = kinetic(y[0]) - kinetic(start[0]),
    engine_J = spinning(y[2]) - spinning(start[2]);
  return {
    setup: s,
    samples,
    shifts,
    reached,
    time_s: t,
    speed_m_s: y[0],
    distance_m: y[1],
    engine_rad_s: y[2],
    fuel_kg: y[3],
    crank_J: y[4],
    road_J: y[5],
    loss_J: y[6],
    heat_J: y[7],
    grip_s: y[8],
    car_J,
    engine_J,
    residual_J: y[4] - car_J - engine_J - y[5] - y[6] - y[7],
    launchSlip_s: s.start_m_s > 0 ? 0 : lock_s < 0 ? t : lock_s,
    lock_rad_s,
    locked: lock_s >= 0 || s.start_m_s > 0,
    resync_s,
    peak_N,
  };
}
export type LaunchRun = ReturnType<typeof launchRun>;

// First-order time a longer shift costs: the extra coasting, the speed lost
// while coasting, and the change in how long the clutch takes to lock again.
export function shiftCost_s(shift: ShiftRecord, extra_s: number) {
  const gapRate = shift.k * shift.coast - shift.spin;
  const relock = shift.closing ? (-extra_s * gapRate) / shift.closing : 0;
  return (
    extra_s +
    relock +
    (shift.coast * extra_s - shift.slipAccel * relock) / shift.lockedAccel
  );
}

// The road model's test: one locked ratio from 40 to 80 km/h at full throttle.
export const rollingPull = (ratio: number) =>
  launchRun({
    ratios: [ratio],
    launch_rad_s: 0,
    slip_Nm: 0,
    grip_N: Infinity,
    shift_rad_s: Infinity,
    shift_s: 0,
    start_m_s: vehicle.start_kmh / 3.6,
    target_m_s: vehicle.target_kmh / 3.6,
    limit_s,
  });

export const gripLimit_N = (friction: number, drivenShare: number) =>
  friction * drivenShare * weight_N;

const setupOf = (p: Params): LaunchSetup => ({
  ratios: overallRatios,
  launch_rad_s: p.launch * rpmRad,
  slip_Nm: p.clutch,
  grip_N: gripLimit_N(p.grip, p.axle / 100),
  shift_rad_s: p.shift * rpmRad,
  shift_s: p.time,
  start_m_s: 0,
  target_m_s,
  limit_s,
});

export function sampleAt(samples: LaunchSample[], t: number): LaunchSample {
  const end = samples.at(-1)!;
  if (t >= end.t) return end;
  if (t <= samples[0].t) return samples[0];
  let a = 0,
    b = samples.length - 1;
  while (b - a > 1) {
    const mid = (a + b) >> 1;
    if (samples[mid].t <= t) a = mid;
    else b = mid;
  }
  const one = samples[a],
    two = samples[b];
  const f = two.t > one.t ? (t - one.t) / (two.t - one.t) : 0;
  const mix = (x: number, y: number) => x + f * (y - x);
  return {
    ...one,
    t,
    v: mix(one.v, two.v),
    x: mix(one.x, two.x),
    w: mix(one.w, two.w),
    shaft: one.gear === two.gear ? mix(one.shaft, two.shaft) : one.shaft,
    force: one.mode === two.mode ? mix(one.force, two.force) : one.force,
    road: mix(one.road, two.road),
    heat: mix(one.heat, two.heat),
  };
}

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

const loopPoints = 400,
  played = 0.8; // share of the animation loop spent on the run itself
const wheelTurns = 8,
  crankTurns = 24;

function build(p: Params) {
  const s = setupOf(p);
  const run = launchRun(s);
  const free = launchRun({ ...s, grip_N: Infinity }),
    quick = launchRun({ ...s, shift_s: 0 });
  // The animation plays the run, then brakes back to rest for the next loop.
  const frame = (phase: number) => {
    if (phase < played)
      return {
        ...sampleAt(run.samples, (phase / played) * run.time_s),
        rest: 0,
      };
    const u = (phase - played) / (1 - played);
    const end = run.samples.at(-1)!;
    return {
      ...end,
      v: end.v * (1 - u) ** 2,
      w: end.w + (s.launch_rad_s - end.w) * u,
      shaft: end.shaft * (1 - u) ** 2,
      force: 0,
      gripped: false,
      mode: "open" as Mode,
      rest: Math.max(u, 1e-9),
    };
  };
  const cumulative = (pick: (f: ReturnType<typeof frame>) => number) => {
    const sums = [0];
    for (let i = 1; i <= loopPoints; i++)
      sums.push(
        sums[i - 1] +
          (pick(frame((i - 1) / loopPoints)) + pick(frame(i / loopPoints))) / 2,
      );
    const total = sums[loopPoints] || 1;
    return sums.map((v) => v / total);
  };
  return {
    s,
    run,
    free,
    quick,
    frame,
    rolled: cumulative((f) => f.v),
    turned: cumulative((f) => f.w),
  };
}
const states = memo<ReturnType<typeof build>>(8);
const state = (p: Params) => states(p, () => build(p));

// The road model's own answers for the roadmap's two rolling pulls, with
// this bench's answers beside them. Neither depends on a control, so both
// are solved once.
const referenceRatios = [8, 5];
let reference:
  | { ratio: number; time_s: number; fuel_g: number; pull: LaunchRun }[]
  | undefined;
function roadReference() {
  reference ??= referenceRatios.map((ratio) => {
    const last = roadRun(machine, engine, {
      ...roadDefaults(engine.ambient),
      ratio,
    }).rows.at(-1)!;
    return {
      ratio,
      time_s: last.time_s,
      fuel_g: last.fuel_g,
      pull: rollingPull(ratio),
    };
  });
  return reference;
}

const shiftProbe_s = 0.05;
const audits = memo<ReturnType<typeof audit>>(8);
function audit(p: Params) {
  const { s, run } = state(p);
  // A run that finishes in gear with every clutch locked can be compared
  // with the first-order cost of its own shifts. Others use fixed inputs.
  const clean = (r: LaunchRun) =>
    r.reached &&
    r.samples.at(-1)!.mode === "locked" &&
    r.shifts.every((shift) => shift.lock_s >= 0);
  const longer = (base: LaunchSetup) =>
    launchRun({ ...base, shift_s: base.shift_s + shiftProbe_s });
  let base = run,
    slow = longer(s),
    own = false;
  if (
    !clean(base) ||
    !clean(slow) ||
    slow.shifts.length !== base.shifts.length
  ) {
    const fixed = { ...setupOf(benchDefaultParams), grip_N: Infinity };
    base = launchRun(fixed);
    slow = longer(fixed);
    own = true;
  }
  return { base, slow, own };
}

const interpolate = (values: number[], phase: number) => {
  const u = clamp(phase) * (values.length - 1);
  const i = Math.min(values.length - 2, Math.floor(u));
  return values[i] + (u - i) * (values[i + 1] - values[i]);
};

const fixed = (v: number, digits = 1) => v.toFixed(digits);
const whole = (v: number) => Math.round(v).toLocaleString("en-US");

const controls = [
  {
    title: "Launch",
    items: [
      control("launch", "Engine speed at launch", 3000, 1500, 6000, "rpm", 100),
      control(
        "clutch",
        "Clutch torque while slipping",
        220,
        60,
        400,
        "N·m",
        10,
      ),
    ],
  },
  {
    title: "Grip",
    items: [
      control("grip", "Tyre friction coefficient", 0.6, 0.2, 1.2, "", 0.05),
      control("axle", "Weight on the driven wheels", 55, 40, 70, "%"),
    ],
  },
  {
    title: "Gearbox",
    items: [
      control("shift", "Upshift at", 6000, 4000, 7000, "rpm", 100),
      control("time", "Shift time", 0.3, 0, 1, "s", 0.05),
    ],
  },
];
const benchDefaultParams: Params = Object.fromEntries(
  controls.flatMap((section) => section.items.map((c) => [c.key, c.value])),
);

export const standingStart: Bench = {
  id: "standing-start",
  name: "Standing start",
  family: "Power systems",
  question:
    "From rest to 100 km/h, how much time do clutch slip, the grip limit and each gear change cost?",
  summary:
    "Launch the inline-four's 1,400 kg car from rest. The road starts wet, at the 0.6 the source lists for wet asphalt, so the tyres set the launch and not the clutch. Raise the friction coefficient to 0.9 for dry asphalt and the limit stops costing time. Lower the clutch torque for a gentler launch with more slip. Lengthen the shift time and each gear change costs more than its own duration.",
  source: {
    label: "Engineering ToolBox · Car traction force",
    url: "https://www.engineeringtoolbox.com/tractive-effort-d_1783.html",
  },
  related: "i4",
  companion: "wheelspin",
  period_s: 10,
  limits: [
    "This reference holds the tyres at rolling speed. Open Wheelspin and load transfer to release that constraint. Wheel force is capped at friction coefficient × the static weight on the driven wheels, with no weight transfer, no slip curve and no wheel inertia. When the engine could exceed the cap, fuel is cut on a share of firing events, and the engine model's own cylinder cut gives the torque and fuel.",
    "The clutch control is the torque it passes while slipping. Once the speeds meet it is taken to hold any engine torque. While it slips the engine is held from speeding up, and it is eased at an assumed 1,000 rpm floor so the engine cannot stall.",
    "The overall ratios of 13, 8, 5 and 3.6 are assumed. In a shift the clutch opens for the set time with fuel cut, and fuel stays cut until the clutch has pulled the engine down to the next gear. Synchronisers and gear inertia are left out.",
    "The car is the road model's: 1,400 kg, 0.31 m wheels, 93% transmission efficiency, drag area 0.65 m², rolling coefficient 0.012, on a level road. The engine runs at full throttle on steady-state torque and fuel flow, tabulated every 100 rpm.",
  ],
  controls,
  solve(p) {
    const { run, free, quick } = state(p);
    const shifts = run.shifts.length;
    return {
      readings: [
        {
          label: run.reached ? "0–100 km/h time" : "Time marched",
          value: run.time_s,
          unit: "s",
          digits: 2,
        },
        {
          label: "Launch with the clutch slipping",
          value: run.launchSlip_s,
          unit: "s",
          digits: 2,
        },
        {
          label: "Time at the grip limit",
          value: run.grip_s,
          unit: "s",
          digits: 2,
        },
        {
          label: "Time lost to the grip limit",
          value: run.time_s - free.time_s,
          unit: "s",
          digits: 2,
        },
        { label: "Gear changes", value: shifts, unit: "", digits: 0 },
        {
          label: "Time lost to the shift time",
          value: run.time_s - quick.time_s,
          unit: "s",
          digits: 2,
        },
        {
          label: "Clutch re-engaging after shifts",
          value: run.resync_s,
          unit: "s",
          digits: 2,
        },
        {
          label: "Clutch heat",
          value: run.heat_J / 1000,
          unit: "kJ",
          digits: 1,
        },
        { label: "Fuel used", value: run.fuel_kg * 1000, unit: "g", digits: 2 },
        { label: "Distance", value: run.distance_m, unit: "m", digits: 1 },
        {
          label: "Crank work",
          value: run.crank_J / 1000,
          unit: "kJ",
          digits: 1,
        },
        {
          label: "Vehicle kinetic energy",
          value: run.car_J / 1000,
          unit: "kJ",
          digits: 1,
        },
        {
          label: "Road work and transmission loss",
          value: (run.road_J + run.loss_J) / 1000,
          unit: "kJ",
          digits: 1,
        },
        {
          label: "Engine speed as the clutch locks",
          value: run.lock_rad_s / rpmRad,
          unit: "rpm",
          digits: 0,
        },
      ],
      warning: !run.reached
        ? `100 km/h is not reached in ${limit_s} s. The car is at ${fixed(run.speed_m_s * 3.6)} km/h.`
        : !run.locked
          ? "The clutch is still slipping at 100 km/h."
          : run.lock_rad_s <= floor_rad_s * 1.0001
            ? "The engine bogs to the 1,000 rpm floor before the clutch locks."
            : undefined,
    };
  },
  plots(p) {
    const { s, run, free, quick } = state(p);
    const times = Array.from(
      { length: 201 },
      (_, i) => +((run.time_s * i) / 200).toFixed(6),
    );
    const now = times.map((x) => sampleAt(run.samples, x));
    const series = (label: string, ys: number[]) => ({
      label,
      points: ys.map((y, i) => ({ x: times[i], y })),
    });
    const speed = (r: LaunchRun) =>
      times.map((x) => sampleAt(r.samples, x).v * 3.6);
    return [
      {
        title: "Road speed",
        axis: "Time (s)",
        unit: "km/h",
        lines: [
          series("This start", speed(run)),
          series("Unlimited grip", speed(free)),
          series("Zero shift time", speed(quick)),
        ],
        marker: {
          x: run.time_s,
          label: run.reached ? "100 km/h" : "Time limit",
        },
      },
      {
        title: "Engine and gearbox input speed",
        axis: "Time (s)",
        unit: "rpm",
        lines: [
          series(
            "Engine",
            now.map((n) => n.w / rpmRad),
          ),
          series(
            "Gearbox input",
            now.map((n) => n.shaft / rpmRad),
          ),
        ],
        marker: { x: run.launchSlip_s, label: "Clutch locks" },
      },
      {
        title: "Force at the driven wheels",
        axis: "Time (s)",
        unit: "kN",
        lines: [
          series(
            "Wheel force",
            now.map((n) => n.force / 1000),
          ),
          series(
            "Grip limit",
            times.map(() => s.grip_N / 1000),
          ),
          series(
            "Road load",
            now.map((n) => n.road / 1000),
          ),
        ],
      },
    ];
  },
  draw(p, phase) {
    const { s, run, frame, rolled, turned } = state(p);
    const now = frame(phase);
    const hub: Vec = [-10, -20],
      tyre = 18,
      road = hub[1] - tyre;
    const wheelAngle = -2 * Math.PI * wheelTurns * interpolate(rolled, phase),
      crankAngle = 2 * Math.PI * crankTurns * interpolate(turned, phase);
    // The road moves a whole number of dash spacings per loop.
    const travel = wheelTurns * 2 * Math.PI * tyre,
      spacing = travel / 75;
    const offset = (interpolate(rolled, phase) * travel) % spacing;
    const slipping = slips(now.mode),
      open = now.mode === "open";
    const slip_W = slipping ? Math.abs(now.w - now.shaft) * s.slip_Nm : 0;
    const crank: Vec = [-81, 22];
    const perKN = 5,
      from = hub[0];
    const limitX = from + (perKN * s.grip_N) / 1000;
    const bar = (
      y: number,
      share: number,
      tone: "accent" | "metal" | "good",
      label: string,
    ): Shape[] => [
      rect(20, y, 74, 4, { fill: "dark", opacity: 0.6 }),
      rect(20, y, 74 * clamp(share), 4, { fill: tone }),
      text([20, y + 6.5], label, "muted", 4.2, "start"),
    ];
    const shapes: Shape[] = [
      // Road and its moving marks.
      line(
        [
          [-98, road],
          [98, road],
        ],
        { stroke: "dark", width: 1.4 },
      ),
      ...Array.from({ length: 18 }, (_, i) => {
        const x = -98 + i * spacing - offset;
        return line(
          [
            [clamp(x, -98, 98), road - 1.2],
            [clamp(x + 4, -98, 98), road - 1.2],
          ],
          { stroke: "muted", width: 0.8 },
        );
      }),
      // Engine with its crank, then flywheel, clutch and gearbox on one line.
      rect(-96, 8, 30, 28, { fill: "dark", stroke: "metal", width: 0.8 }),
      circle(crank, 9, { stroke: "metal", width: 0.8 }),
      line([crank, polar(9, crankAngle, crank)], {
        stroke: "accent",
        width: 2,
      }),
      circle(polar(9, crankAngle, crank), 1.6, { fill: "accent" }),
      line(
        [
          [-66, 22],
          [-60, 22],
        ],
        { stroke: "metal", width: 2 },
      ),
      rect(-60, 8, 4, 28, { fill: "metal" }),
      rect(open ? -52 : -56, 10, 3, 24, {
        fill: open ? "muted" : slipping ? "hot" : "good",
        opacity: slipping ? 0.45 + 0.55 * clamp(slip_W / 60000) : 1,
      }),
      line(
        [
          [open ? -49 : -53, 22],
          [-44, 22],
        ],
        { stroke: "metal", width: 2 },
      ),
      rect(-44, 10, 26, 24, { fill: "dark", stroke: "metal", width: 0.8 }),
      text(
        [-31, 20],
        now.rest ? "reset" : "gear " + (now.gear + 1),
        "accent",
        5,
      ),
      // Final drive down to the driven wheel.
      line([[-22, 10], hub], { stroke: "metal", width: 1.2, dash: true }),
      circle(hub, tyre, { stroke: "dark", width: 4 }),
      circle(hub, tyre - 3.2, { stroke: "metal", width: 0.8 }),
      ...Array.from({ length: 5 }, (_, i) =>
        line(
          [hub, polar(tyre - 3.2, wheelAngle + (i * 2 * Math.PI) / 5, hub)],
          { stroke: "metal", width: 1.1 },
        ),
      ),
      circle(hub, 2.4, { fill: "accent" }),
      // The road's push on the tyre, against what the tyre can carry.
      line(
        [
          [limitX, road - 4],
          [limitX, road - 11],
        ],
        { stroke: "hot", width: 1 },
      ),
      text(
        [limitX + 2, road - 16.5],
        "grip limit " + fixed(s.grip_N / 1000) + " kN",
        "hot",
        4.2,
        "start",
      ),
      text(
        [from - 3, road - 9],
        "wheel force " + fixed(now.force / 1000) + " kN",
        now.gripped ? "hot" : "force",
        4.2,
        "end",
      ),
      ...bar(
        38,
        now.w / rpmRad / machine.limit,
        "accent",
        "engine " + whole(now.w / rpmRad) + " rpm",
      ),
      ...bar(
        25,
        now.shaft / rpmRad / machine.limit,
        "metal",
        "gearbox input " + whole(now.shaft / rpmRad) + " rpm",
      ),
      ...bar(
        12,
        now.v / target_m_s,
        "good",
        "road speed " + fixed(now.v * 3.6, 0) + " km/h",
      ),
      text(
        [-98, 52],
        now.rest
          ? "braking back to rest, not modelled"
          : fixed(now.t, 1) + " s after the clutch bites",
        "muted",
        5,
        "start",
      ),
      text(
        [-96, 1],
        (open
          ? "clutch open"
          : slipping
            ? "clutch slipping"
            : "clutch locked") +
          " · " +
          fixed((now.rest ? run.heat_J : now.heat) / 1000, 0) +
          " kJ heat",
        open ? "muted" : slipping ? "hot" : "good",
        4.2,
        "start",
      ),
    ];
    if (Math.abs(now.force) > 20)
      shapes.push(
        arrow(
          [from, road - 7.5],
          [from + (perKN * now.force) / 1000, road - 7.5],
          now.gripped ? "hot" : "force",
        ),
      );
    return shapes;
  },
  checks(p) {
    const { s, run } = state(p);
    const a = audits(p, () => audit(p));
    const pulls = roadReference();
    const sum = run.car_J + run.engine_J + run.road_J + run.loss_J + run.heat_J;
    const kJ = (v: number) => fixed(v / 1000, 2);
    const measured = a.slow.time_s - a.base.time_s,
      expected = a.base.shifts.reduce(
        (total, shift) => total + shiftCost_s(shift, shiftProbe_s),
        0,
      );
    return [
      check(
        "Account for changes in vehicle and shaft kinetic energy, road work and transmission loss, with clutch heat added",
        Math.abs(run.residual_J) <= 2e-4 * Math.max(1, run.crank_J),
        `Crank work ${kJ(run.crank_J)} kJ against ${kJ(sum)} kJ: vehicle ${kJ(run.car_J)}, engine and flywheel ${kJ(run.engine_J)}, road ${kJ(run.road_J)}, transmission ${kJ(run.loss_J)} and clutch heat ${kJ(run.heat_J)} kJ. Allowed difference 0.02%.`,
      ),
      check(
        "With unlimited grip and one locked ratio, time and fuel agree with the road model within 1%",
        pulls.every(
          (q) =>
            Math.abs(q.pull.time_s - q.time_s) <= 0.01 * q.time_s &&
            Math.abs(q.pull.fuel_kg * 1000 - q.fuel_g) <= 0.01 * q.fuel_g,
        ),
        `From 40 to 80 km/h on a level road with the same car, shaft inertia and full throttle: ${pulls.map((q) => `ratio ${q.ratio} takes ${fixed(q.pull.time_s, 3)} s and ${fixed(q.pull.fuel_kg * 1000, 2)} g here against ${fixed(q.time_s, 3)} s and ${fixed(q.fuel_g, 2)} g from the road model`).join("; ")}.`,
      ),
      check(
        "Wheel force never exceeds friction coefficient × weight on the driven wheels",
        run.peak_N <= s.grip_N * (1 + 1e-9),
        `Largest wheel force ${fixed(run.peak_N, 0)} N against a limit of ${fixed(s.grip_N, 0)} N. The cap is applied in the model, so this confirms that no state escapes it.`,
      ),
      check(
        "A longer shift costs its own time, the speed lost coasting and the change in re-engagement",
        Math.abs(measured - expected) <= 0.1 * expected + 0.002,
        `${a.own ? "At the default launch with unlimited grip, because this run does not end in gear with the clutch locked: " : ""}${fixed(shiftProbe_s, 2)} s more on each of ${a.base.shifts.length} shift${a.base.shifts.length === 1 ? "" : "s"} adds ${fixed(measured, 4)} s. The rates at each shift give ${fixed(expected, 4)} s to first order.`,
      ),
    ];
  },
};

export { state as launchState, slips };
