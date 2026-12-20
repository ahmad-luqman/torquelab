import { evaluate } from "../../bench";
import { defaults, displacement, getMachine } from "../../catalog";
import { rpmRad } from "../../common";
import { circle, line, polar, rect, text, tracers } from "../shapes";
import {
  check,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
  type Vec,
} from "../types";

// The engine is the existing inline-four, called through evaluate() and left
// unchanged. This file adds a compressor, a turbine nozzle, a wastegate and a
// rotor around it.
const machine = getMachine("i4");
const base = defaults(machine);

const gasConstant = 287; // J/kg·K, the value thermal.ts uses
export const airCp = 3.5 * gasConstant; // γ = 1.4, matching its 2/7 exponent
// thermal.ts heats the charge with this isentropic efficiency. The compressor
// here must use the same value or its power would not match that heating.
export const compressorEfficiency = 0.74;
const exhaustGamma = 1.32; // the solver's spark-ignition value
export const exhaustCp = (exhaustGamma * gasConstant) / (exhaustGamma - 1);
const expansionExponent = (exhaustGamma - 1) / exhaustGamma;
// Assumed compressor wheel: Euler work per kilogram = slip × tip speed².
export const slipFactor = 0.85;
export const tipRadius_m = 0.026;
const floor_rad_s = 100; // keeps power ÷ speed finite for a stopped rotor

export const ambient_Pa = base.pressure * 1e5;
export const ambient_K = base.ambient + 273.15;
// The solver's exhaust pressure without a turbine in the way.
export const tailpipe_Pa = (rpm: number) =>
  1.035 * ambient_Pa + base.back * 1000 * (rpm / machine.limit) ** 2;
const maxExhaust_Pa = 650e3; // top of the tabulated exhaust pressures

// Temperature rise across a compressor of the stated isentropic efficiency.
export const compressorRise_K = (
  inlet_K: number,
  pressureRatio: number,
  efficiency = compressorEfficiency,
) => (inlet_K * (Math.max(1, pressureRatio) ** (2 / 7) - 1)) / efficiency;

export const compressorPower_W = (air_kg_s: number, boost_Pa: number) =>
  air_kg_s * airCp * compressorRise_K(ambient_K, 1 + boost_Pa / ambient_Pa);

// Rotor speed sets boost: slip × (ω r)² = cp × actual temperature rise.
export function boostAt_Pa(omega: number) {
  const work = slipFactor * (omega * tipRadius_m) ** 2;
  return (
    ambient_Pa *
    ((1 + (compressorEfficiency * work) / (airCp * ambient_K)) ** 3.5 - 1)
  );
}
export const speedFor_rad_s = (boost_Pa: number) =>
  Math.sqrt(
    (airCp * compressorRise_K(ambient_K, 1 + boost_Pa / ambient_Pa)) /
      slipFactor,
  ) / tipRadius_m;

// Ideal-gas flow through a nozzle of the given effective area. The turbine
// is treated as this one nozzle, so its inlet pressure follows the flow.
export function nozzleFlow_kg_s(
  area_m2: number,
  upstream_Pa: number,
  downstream_Pa: number,
  temperature_K: number,
) {
  if (!(upstream_Pa > downstream_Pa) || !(temperature_K > 0)) return 0;
  const g = exhaustGamma;
  const critical = (2 / (g + 1)) ** (g / (g - 1));
  const r = Math.max(downstream_Pa / upstream_Pa, critical);
  const psi = Math.sqrt(
    ((2 * g) / (g - 1)) * (r ** (2 / g) - r ** ((g + 1) / g)),
  );
  return (area_m2 * upstream_Pa * psi) / Math.sqrt(gasConstant * temperature_K);
}

export const turbinePower_W = (
  flow_kg_s: number,
  inlet_K: number,
  inlet_Pa: number,
  outlet_Pa: number,
  efficiency: number,
) =>
  inlet_Pa > outlet_Pa
    ? efficiency *
      flow_kg_s *
      exhaustCp *
      inlet_K *
      (1 - (outlet_Pa / inlet_Pa) ** expansionExponent)
    : 0;

// One call of the existing engine model at an imposed boost and exhaust
// pressure. thermal.ts multiplies its boost setting by the throttle command
// and its back-pressure setting by speed squared, so both are inverted here.
export function enginePoint(
  rpm: number,
  throttle: number,
  boost_Pa: number,
  exhaust_Pa: number,
  intercooler: number,
) {
  const command = throttle / 100;
  const u2 = (rpm / machine.limit) ** 2;
  const r = evaluate(
    machine,
    {
      ...base,
      throttle,
      intercooler,
      boost: command > 0 ? boost_Pa / (1e5 * command) : 0,
      back:
        u2 > 0 ? (exhaust_Pa - 1.035 * ambient_Pa) / (1000 * u2) : base.back,
    },
    rpm,
  );
  const s = r.stream!;
  return {
    torque: r.torque,
    air: s.air,
    out: s.out,
    exhaust_K: s.outletT,
    exhaust_Pa: s.outletP,
    intake_K: s.intakeT,
  };
}

// The engine against boost and exhaust pressure at one speed and throttle.
// A time step interpolates in this table and never calls the engine model.
const fields = ["torque", "air", "out", "exhaust_K", "intake_K"] as const;
type Field = (typeof fields)[number];
type Row = Record<Field, number>;
export type EngineTable = {
  boosts: number[];
  pressures: number[];
  values: Record<Field, number[]>; // [boost index × pressures + pressure index]
};
const boostPoints = 11,
  pressurePoints = 9;

const tables = new Map<string, EngineTable>();
export function engineTable(
  rpm: number,
  throttle: number,
  intercooler: number,
  maxBoost_Pa: number,
): EngineTable {
  const key = [rpm, throttle, intercooler, maxBoost_Pa].join();
  const cached = tables.get(key);
  if (cached) return cached;
  const low = tailpipe_Pa(rpm);
  const boosts = Array.from(
    { length: boostPoints },
    (_, i) => (maxBoost_Pa * i) / (boostPoints - 1),
  );
  const pressures = Array.from(
    { length: pressurePoints },
    (_, j) => low + ((maxExhaust_Pa - low) * j) / (pressurePoints - 1),
  );
  const values = Object.fromEntries(
    fields.map((f) => [f, [] as number[]]),
  ) as Record<Field, number[]>;
  for (const b of boosts)
    for (const pe of pressures) {
      const point = enginePoint(rpm, throttle, b, pe, intercooler);
      for (const f of fields) values[f].push(point[f]);
    }
  const table = { boosts, pressures, values };
  if (tables.size > 24) tables.clear();
  tables.set(key, table);
  return table;
}

function bracket(grid: number[], x: number) {
  const last = grid.length - 1;
  const span = grid[last] - grid[0];
  const s = span > 0 ? ((x - grid[0]) / span) * last : 0;
  const clamped = Math.max(0, Math.min(last, s));
  const i = Math.min(last - 1, Math.floor(clamped));
  return [i, clamped - i] as const;
}
// Bilinear interpolation, clamped at the edges of the table.
function reader(t: EngineTable, boost_Pa: number) {
  const [i, a] = bracket(t.boosts, boost_Pa);
  const n = t.pressures.length;
  return (exhaust_Pa: number, f: Field) => {
    const [j, b] = bracket(t.pressures, exhaust_Pa);
    const v = t.values[f];
    return (
      (1 - a) * ((1 - b) * v[i * n + j] + b * v[i * n + j + 1]) +
      a * ((1 - b) * v[(i + 1) * n + j] + b * v[(i + 1) * n + j + 1])
    );
  };
}
export function lookup(t: EngineTable, boost_Pa: number, exhaust_Pa: number) {
  const read = reader(t, boost_Pa);
  return Object.fromEntries(fields.map((f) => [f, read(exhaust_Pa, f)])) as Row;
}

export type TurboSetup = {
  rpm: number;
  from: number; // throttle before the step, %
  to: number; // throttle after the step, %
  target_Pa: number; // boost the wastegate holds at full throttle
  intercooler: number; // %
  area_m2: number; // turbine effective flow area
  inertia: number; // kg·m²
  turbineEfficiency: number; // fraction, including bearing loss
};

export type TurboSample = {
  t: number;
  omega: number;
  boost_Pa: number;
  exhaust_Pa: number;
  turbine_W: number;
  compressor_W: number;
  torque: number;
  air: number;
  intake_K: number;
  gate: "closed" | "regulating" | "open";
};

// The turbocharger at one throttle. thermal.ts scales commanded boost with
// the throttle command, so the wastegate target does the same.
function turbo(setup: TurboSetup, throttle: number, table: EngineTable) {
  const target_Pa = (setup.target_Pa * throttle) / 100;
  const target = speedFor_rad_s(target_Pa);
  const low = tailpipe_Pa(setup.rpm);
  const at = (
    omega: number,
    exhaust_Pa: number,
    gate: TurboSample["gate"],
    read = reader(table, boostAt_Pa(omega)),
  ) => {
    const boost_Pa = boostAt_Pa(omega);
    const exhaust_K = read(exhaust_Pa, "exhaust_K");
    const air = read(exhaust_Pa, "air");
    return {
      omega,
      boost_Pa,
      exhaust_Pa,
      turbine_W: turbinePower_W(
        nozzleFlow_kg_s(setup.area_m2, exhaust_Pa, low, exhaust_K),
        exhaust_K,
        exhaust_Pa,
        low,
        setup.turbineEfficiency,
      ),
      compressor_W: compressorPower_W(air, boost_Pa),
      torque: read(exhaust_Pa, "torque"),
      air,
      intake_K: read(exhaust_Pa, "intake_K"),
      gate,
    };
  };
  // Wastegate shut: the whole exhaust flow passes the turbine nozzle.
  function closed(omega: number) {
    const read = reader(table, boostAt_Pa(omega));
    let a = low,
      b = maxExhaust_Pa;
    for (let i = 0; i < 40; i++) {
      const mid = (a + b) / 2;
      if (
        nozzleFlow_kg_s(setup.area_m2, mid, low, read(mid, "exhaust_K")) <
        read(mid, "out")
      )
        a = mid;
      else b = mid;
    }
    return at(omega, (a + b) / 2, "closed", read);
  }
  // Wastegate fully open: nothing drives the turbine.
  const open = (omega: number) => at(omega, low, "open");
  // Wastegate regulating: it passes just enough flow around the turbine for
  // turbine power to equal compressor power at the target speed.
  function regulating() {
    const read = reader(table, boostAt_Pa(target));
    let a = low,
      b = closed(target).exhaust_Pa;
    for (let i = 0; i < 40; i++) {
      const mid = (a + b) / 2;
      const s = at(target, mid, "regulating", read);
      if (s.turbine_W < s.compressor_W) a = mid;
      else b = mid;
    }
    return at(target, (a + b) / 2, "regulating", read);
  }
  const net = (s: { turbine_W: number; compressor_W: number }) =>
    s.turbine_W - s.compressor_W;
  const holds = () => net(closed(target)) >= 0;
  const state = (omega: number) =>
    omega > target * (1 + 1e-12)
      ? open(omega)
      : omega < target * (1 - 1e-12)
        ? closed(omega)
        : holds()
          ? regulating()
          : closed(omega);
  return { target, target_Pa, closed, open, regulating, net, holds, state };
}

// The first balance of turbine and compressor power met from a starting
// speed, by a scan and a bisection. No time integration is involved.
export function settledSpeed(
  setup: TurboSetup,
  throttle: number,
  table: EngineTable,
  start = floor_rad_s,
) {
  const model = turbo(setup, throttle, table);
  const { target } = model;
  const net = (omega: number) => model.net(model.closed(omega));
  let from = Math.max(floor_rad_s, start);
  if (from >= target) {
    // The open wastegate lets the rotor slow down to the target.
    if (model.holds()) return target;
    from = target;
  }
  const rising = net(from) >= 0;
  const end = rising ? target : floor_rad_s;
  let low = from,
    high = from;
  for (let i = 1; i <= 240; i++) {
    high = from + ((end - from) * i) / 240;
    if (net(high) >= 0 !== rising) break;
    low = high;
  }
  if (net(high) >= 0 === rising) return end;
  for (let i = 0; i < 50; i++) {
    const mid = (low + high) / 2;
    if (net(mid) >= 0 === rising) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

const steps = 1200;
// Rotor speed after a throttle change, by fourth-order Runge–Kutta on
// J ω dω/dt = turbine power − compressor power. The step scales with inertia,
// so a heavier rotor follows the same path more slowly.
export function turboLeg(
  setup: TurboSetup,
  throttle: number,
  table: EngineTable,
  start: number,
) {
  const model = turbo(setup, throttle, table);
  const { target } = model;
  const dt = 500 * setup.inertia;
  const samples: TurboSample[] = [];
  const record = (t: number, s: Omit<TurboSample, "t">) =>
    samples.push({ t, ...s });
  let omega = Math.max(floor_rad_s, start),
    t = 0,
    now = model.state(omega);
  record(0, now);
  for (let i = 1; i <= steps; i++) {
    const end = i * dt;
    while (now.gate !== "regulating" && t < end - 1e-12 * dt) {
      const branch = now.gate === "open" ? model.open : model.closed;
      const rate = (w: number) => {
        const s = branch(Math.max(floor_rad_s, w));
        return model.net(s) / (setup.inertia * s.omega);
      };
      const first = model.net(now) / (setup.inertia * now.omega);
      const advance = (h: number) => {
        const k2 = rate(omega + (h * first) / 2),
          k3 = rate(omega + (h * k2) / 2),
          k4 = rate(omega + h * k3);
        return Math.max(
          floor_rad_s,
          omega + (h * (first + 2 * k2 + 2 * k3 + k4)) / 6,
        );
      };
      const h = end - t;
      const next = advance(h);
      if ((omega - target) * (next - target) < 0) {
        // Land exactly on the wastegate target, then let the gate take over.
        const rising = next > omega;
        let a = 0,
          b = h;
        for (let j = 0; j < 40; j++) {
          const mid = (a + b) / 2;
          if (advance(mid) > target === rising) b = mid;
          else a = mid;
        }
        t += (a + b) / 2;
        omega = target;
        record(t, branch(target)); // the state just before the gate moves
        now = model.state(target);
        record(t, now);
      } else {
        omega = next;
        t = end;
        now = model.state(omega);
      }
    }
    record(end, now);
  }
  // Trapezoid quadrature of the recorded powers, for the energy check.
  let work = 0;
  for (let i = 1; i < samples.length; i++)
    work +=
      ((model.net(samples[i]) + model.net(samples[i - 1])) / 2) *
      (samples[i].t - samples[i - 1].t);
  return { samples, work, dt, target, target_Pa: model.target_Pa };
}

export function sampleAt(samples: TurboSample[], t: number): TurboSample {
  const last = samples.at(-1)!;
  if (t >= last.t) return last;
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
    t,
    omega: mix(one.omega, two.omega),
    boost_Pa: mix(one.boost_Pa, two.boost_Pa),
    exhaust_Pa: mix(one.exhaust_Pa, two.exhaust_Pa),
    turbine_W: mix(one.turbine_W, two.turbine_W),
    compressor_W: mix(one.compressor_W, two.compressor_W),
    torque: mix(one.torque, two.torque),
    air: mix(one.air, two.air),
    intake_K: mix(one.intake_K, two.intake_K),
    gate: one.gate,
  };
}

// The three engines at one throttle, with the turbocharger settled.
function steady(setup: TurboSetup, throttle: number) {
  const crank = setup.rpm * rpmRad;
  const low = tailpipe_Pa(setup.rpm);
  const boost_Pa = (setup.target_Pa * throttle) / 100;
  const plain = enginePoint(setup.rpm, throttle, 0, low, setup.intercooler);
  const blown = enginePoint(
    setup.rpm,
    throttle,
    boost_Pa,
    low,
    setup.intercooler,
  );
  const drive_W = compressorPower_W(blown.air, boost_Pa);
  return {
    plain,
    blown,
    boost_Pa,
    drive_W,
    // The supercharger's drive power is taken from the crankshaft.
    supercharged: blown.torque - (crank > 0 ? drive_W / crank : 0),
  };
}

const windows = [0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 45, 60];

export function boostRun(setup: TurboSetup) {
  const top = Math.max(
    1000,
    (setup.target_Pa * Math.max(setup.from, setup.to)) / 100,
  );
  const before = engineTable(setup.rpm, setup.from, setup.intercooler, top);
  const after = engineTable(setup.rpm, setup.to, setup.intercooler, top);
  const idle = settledSpeed(setup, setup.from, before);
  const up = turboLeg(setup, setup.to, after, idle);
  const final = up.samples.at(-1)!;
  // The throttle then returns, which closes the loop for the animation.
  const down = turboLeg(setup, setup.from, before, final.omega);
  const first = up.samples[0];
  const rise = final.torque - first.torque;
  const reach = (fraction: number) => {
    if (Math.abs(rise) < 1e-9) return 0;
    for (let i = 1; i < up.samples.length; i++) {
      const a = (up.samples[i - 1].torque - first.torque) / rise,
        b = (up.samples[i].torque - first.torque) / rise;
      if (b >= fraction)
        return b > a
          ? up.samples[i - 1].t +
              ((fraction - a) / (b - a)) *
                (up.samples[i].t - up.samples[i - 1].t)
          : up.samples[i].t;
    }
    return final.t;
  };
  const lag_s = reach(0.9);
  const window_s =
    windows.find((w) => w >= 2.2 * lag_s && w >= 80 * up.dt) ?? windows.at(-1)!;
  return {
    setup,
    before: steady(setup, setup.from),
    after: steady(setup, setup.to),
    start: { t: 0, ...turbo(setup, setup.from, before).state(idle) },
    idle,
    up,
    down,
    first,
    final,
    lag_s,
    window_s,
    kinetic_J: 0.5 * setup.inertia * final.omega ** 2,
    settled: settledSpeed(setup, setup.to, after, idle),
  };
}

const setupOf = (p: Params): TurboSetup => ({
  rpm: p.speed,
  from: p.from,
  to: p.to,
  target_Pa: p.boost * 1e5,
  intercooler: p.cooler,
  area_m2: p.area * 1e-4,
  inertia: p.inertia * 1e-6,
  turbineEfficiency: p.eta / 100,
});

type Run = ReturnType<typeof boostRun> & {
  spin: number[]; // cumulative rotor travel over the animation loop, 0…1
  flow: number[]; // cumulative air flow over the loop, 0…1
  scale: number; // torque at the top of the bars
};
const runs = new Map<string, Run>();
const loopPoints = 240;

function state(p: Params): Run {
  const key = JSON.stringify(p);
  const cached = runs.get(key);
  if (cached) return cached;
  const run = boostRun(setupOf(p));
  const cumulative = (pick: (s: TurboSample) => number) => {
    const sums = [0];
    for (let i = 1; i <= loopPoints; i++)
      sums.push(
        sums[i - 1] +
          (pick(frame(run, (i - 1) / loopPoints)) +
            pick(frame(run, i / loopPoints))) /
            2,
      );
    const total = sums[loopPoints] || 1;
    return sums.map((v) => v / total);
  };
  const full: Run = {
    ...run,
    spin: cumulative((s) => s.omega),
    flow: cumulative((s) => s.air),
    scale: Math.max(
      1,
      run.after.plain.torque,
      run.before.plain.torque,
      run.after.supercharged,
      run.before.supercharged,
      ...run.up.samples.map((s) => s.torque),
      ...run.down.samples.map((s) => s.torque),
    ),
  };
  if (runs.size > 24) runs.clear();
  runs.set(key, full);
  return full;
}

// The animation opens the throttle at the start of the loop and returns it
// at the half-way point. Each half plays the plotted window, then runs on to
// the end of its integration so that the next half starts where it stopped.
function frame(run: ReturnType<typeof boostRun>, phase: number) {
  const opened = phase < 0.5;
  const { samples } = opened ? run.up : run.down;
  const u = (opened ? phase : phase - 0.5) * 2;
  const shown = 0.8 * run.window_s;
  const rest = Math.max(0, samples.at(-1)!.t - shown);
  const t = u <= 0.8 ? u * run.window_s : shown + ((u - 0.8) / 0.2) ** 2 * rest;
  return { ...sampleAt(samples, t), opened };
}

const between = (values: number[], phase: number) => {
  const s = Math.max(0, Math.min(1, phase)) * (values.length - 1);
  const i = Math.min(values.length - 2, Math.floor(s));
  return values[i] + (s - i) * (values[i + 1] - values[i]);
};

const wheel = (at: Vec, r: number, angle: number): Shape[] => [
  circle(at, r, { fill: "dark", stroke: "metal", width: 1 }),
  ...Array.from({ length: 7 }, (_, i) => {
    const a = angle + (i * 2 * Math.PI) / 7;
    return line(
      [
        polar(0.22 * r, a, at),
        polar(0.6 * r, a - 0.3, at),
        polar(0.9 * r, a - 0.75, at),
      ],
      { stroke: "accent", width: 1.3 },
    );
  }),
  circle(at, 0.2 * r, { fill: "metal" }),
];

export const boostResponse: Bench = {
  id: "boost-response",
  name: "Boost after a throttle step",
  family: "Heat engines and cycles",
  question:
    "After the same throttle step, how long does exhaust-driven boost take to arrive, and what does each kind of boost cost the crankshaft?",
  summary:
    "Open the throttle at a held engine speed and compare no boost, a crank-driven supercharger and a turbocharger. Then shrink the turbine or lower the engine speed and watch the lag and the exhaust pressure change.",
  source: {
    label: "MIT OCW 2.61 · Turbocharging",
    url: "https://ocw.mit.edu/courses/2-61-internal-combustion-engines-spring-2017/resources/mit2_61s17_lec20/",
  },
  companion: "knock-onset",
  related: "i4",
  period_s: 8,
  limits: [
    "No knock limit is modelled. The engine model has a single gas zone, and its mean temperature cannot establish when the unburned charge would ignite on its own.",
    "The turbine is one nozzle of fixed effective area at a single efficiency, and the compressor has no map, so surge, choke and efficiency islands are absent. The slip factor of 0.85 and the 26 mm tip radius are assumed.",
    "Engine speed is held, every engine cycle is taken as steady, and manifold filling, exhaust pulses and belt losses are left out. The supercharger’s drive ratio is assumed to give the boost target at whatever speed is held, with no delay.",
    "The wastegate is ideal. Following the engine model, the boost target scales with the throttle command.",
  ],
  controls: [
    {
      title: "Throttle step",
      items: [
        control("speed", "Engine speed", 2000, 1500, 6000, "rpm", 100),
        control("from", "Throttle before", 20, 20, 100, "%", 5),
        control("to", "Throttle after", 100, 20, 100, "%", 5),
      ],
    },
    {
      title: "Charge",
      items: [
        control("boost", "Boost target", 0.8, 0.2, 1.2, "bar", 0.05),
        control("cooler", "Intercooler effectiveness", 60, 0, 100, "%", 5),
      ],
    },
    {
      title: "Turbocharger",
      items: [
        control("area", "Turbine flow area", 3, 2, 8, "cm²", 0.25),
        control("inertia", "Rotor inertia", 20, 5, 80, "kg·mm²", 5),
        control("eta", "Turbine efficiency", 65, 50, 80, "%"),
      ],
    },
  ],
  solve(p) {
    const run = state(p);
    const { after, final, first, setup } = run;
    const low = tailpipe_Pa(setup.rpm);
    const rise = compressorRise_K(ambient_K, 1 + final.boost_Pa / ambient_Pa);
    const short = final.boost_Pa < 0.98 * run.up.target_Pa;
    return {
      readings: [
        {
          label: "Turbo lag to 90% of its torque rise",
          value: run.lag_s,
          unit: "s",
          digits: 2,
        },
        {
          label: "Unboosted torque",
          value: after.plain.torque,
          unit: "N·m",
          digits: 1,
        },
        {
          label: "Supercharged torque",
          value: after.supercharged,
          unit: "N·m",
          digits: 1,
        },
        {
          label: "Turbocharged torque at the step",
          value: first.torque,
          unit: "N·m",
          digits: 1,
        },
        {
          label: "Turbocharged torque, settled",
          value: final.torque,
          unit: "N·m",
          digits: 1,
        },
        {
          label: "Supercharger drive power",
          value: after.drive_W / 1000,
          unit: "kW",
          digits: 2,
        },
        {
          label: "Turbo compressor power",
          value: final.compressor_W / 1000,
          unit: "kW",
          digits: 2,
        },
        {
          label: "Turbine inlet pressure",
          value: final.exhaust_Pa / 1000,
          unit: "kPa",
          digits: 1,
        },
        {
          label: "Torque lost to exhaust pressure",
          value:
            ((final.exhaust_Pa - low) * displacement(machine, base)) /
            1000 /
            (4 * Math.PI),
          unit: "N·m",
          digits: 2,
        },
        {
          label: "Turbo boost reached",
          value: final.boost_Pa / 1e5,
          unit: "bar",
          digits: 3,
        },
        {
          label: "Rotor speed",
          value: final.omega / rpmRad,
          unit: "rpm",
          digits: 0,
        },
        {
          label: "Rotor kinetic energy",
          value: run.kinetic_J,
          unit: "J",
          digits: 0,
        },
        {
          label: "Charge temperature",
          value: final.intake_K - 273.15,
          unit: "°C",
          digits: 1,
        },
        {
          label: "Intercooler heat",
          value: (final.air * airCp * rise * setup.intercooler) / 100 / 1000,
          unit: "kW",
          digits: 2,
        },
      ],
      warning:
        final.exhaust_Pa > 0.99 * maxExhaust_Pa
          ? "Turbine inlet pressure is beyond the tabulated range"
          : short
            ? "Below the boost threshold. The turbine cannot reach the target at this speed."
            : undefined,
    };
  },
  plots(p) {
    const run = state(p);
    const { before, after, window_s } = run;
    const times = Array.from(
      { length: 111 },
      (_, i) => +(((i - 10) * window_s) / 100).toFixed(6),
    );
    const turbo = times.map((x) =>
      x < 0 ? run.start : sampleAt(run.up.samples, x),
    );
    const flat = (low: number, high: number) =>
      times.map((x) => ({ x, y: x < 0 ? low : high }));
    return [
      {
        title: "Torque after the throttle step",
        axis: "Time (s)",
        unit: "N·m",
        lines: [
          {
            label: "No boost",
            points: flat(before.plain.torque, after.plain.torque),
          },
          {
            label: "Supercharged",
            points: flat(before.supercharged, after.supercharged),
          },
          {
            label: "Turbocharged",
            points: times.map((x, i) => ({ x, y: turbo[i].torque })),
          },
        ],
        marker: { x: run.lag_s, label: "90% of the turbo rise" },
      },
      {
        title: "Boost",
        axis: "Time (s)",
        unit: "bar",
        lines: [
          {
            label: "Supercharger",
            points: flat(before.boost_Pa / 1e5, after.boost_Pa / 1e5),
          },
          {
            label: "Turbocharger",
            points: times.map((x, i) => ({ x, y: turbo[i].boost_Pa / 1e5 })),
          },
        ],
      },
      {
        title: "Power on the turbocharger shaft",
        axis: "Time (s)",
        unit: "kW",
        lines: [
          {
            label: "Turbine",
            points: times.map((x, i) => ({ x, y: turbo[i].turbine_W / 1000 })),
          },
          {
            label: "Compressor",
            points: times.map((x, i) => ({
              x,
              y: turbo[i].compressor_W / 1000,
            })),
          },
          {
            label: "Supercharger drive",
            points: flat(before.drive_W / 1000, after.drive_W / 1000),
          },
        ],
      },
    ];
  },
  draw(p, phase) {
    const run = state(p);
    const now = frame(run, phase);
    const steadyNow = now.opened ? run.after : run.before;
    const throttle = now.opened ? p.to : p.from;
    const low = tailpipe_Pa(p.speed);
    const top = Math.max(1000, p.boost * 1e5);
    const charge = Math.min(1, now.boost_Pa / top);
    const back = Math.min(1, (now.exhaust_Pa - low) / 150e3);
    const compressor: Vec = [62, 36],
      turbine: Vec = [62, 2];
    const spinTurns = Math.max(2, Math.round(run.final.omega / 1500));
    const angle = -2 * Math.PI * spinTurns * between(run.spin, phase);
    const intake: Vec[] = [
      [97, 36],
      [62, 36],
      [-50, 36],
      [-50, 2],
      [-17, 2],
    ];
    const exhaust: Vec[] = [
      [17, 2],
      [62, 2],
      [97, 2],
    ];
    const bypass: Vec[] = [
      [42, 2],
      [42, -13],
      [82, -13],
      [82, 2],
    ];
    // The crank turns a whole number of times per loop.
    const crank = 2 * Math.PI * 12 * phase;
    const pin =
      -42 + 7 * Math.cos(crank) + Math.sqrt(484 - 49 * Math.sin(crank) ** 2);
    const bar = (
      x: number,
      torque: number,
      label: string,
      tone: "metal" | "accent",
    ) => [
      rect(x - 4, -48, 8, 78, { fill: "dark", opacity: 0.5 }),
      rect(
        x - 4,
        -48,
        8,
        Math.max(0.5, (78 * Math.max(0, torque)) / run.scale),
        {
          fill: tone,
        },
      ),
      text([x, -55], label, "muted", 4),
    ];
    const tilt = (0.45 * Math.PI * throttle) / 100;
    const gateOpen = now.gate !== "closed";
    const shapes: Shape[] = [
      // Charge air: filter side, compressor, intercooler, throttle, port.
      line(intake, { stroke: "dark", width: 6 }),
      line(intake, { stroke: "cool", width: 3, opacity: 0.25 + 0.6 * charge }),
      // Exhaust: port, turbine, tailpipe, and the wastegate branch below.
      line(exhaust, { stroke: "dark", width: 6 }),
      line(exhaust, { stroke: "hot", width: 3, opacity: 0.3 + 0.6 * back }),
      line(bypass, { stroke: "dark", width: 4.5 }),
      line(bypass, {
        stroke: "hot",
        width: 2,
        opacity: gateOpen ? 0.7 : 0.12,
      }),
      // Intercooler core with fins.
      rect(-30, 29, 40, 14, { fill: "dark", stroke: "cool", width: 0.8 }),
      ...Array.from({ length: 7 }, (_, i) =>
        line(
          [
            [-26 + 5.4 * i, 30.5],
            [-26 + 5.4 * i, 41.5],
          ],
          { stroke: "cool", width: 0.7, opacity: 0.2 + (0.7 * p.cooler) / 100 },
        ),
      ),
      // Engine block, one cylinder in section.
      rect(-17, -58, 34, 66, { fill: "dark", stroke: "metal", width: 0.8 }),
      rect(-11, -38, 22, 40, { fill: "muted", opacity: 0.18 }),
      rect(-11, pin - 2, 22, 9, { fill: "metal" }),
      line(
        [
          [0, pin],
          [7 * Math.sin(crank), -42 + 7 * Math.cos(crank)],
        ],
        { stroke: "metal", width: 2 },
      ),
      circle([0, -42], 7, { stroke: "metal", width: 0.8 }),
      circle([7 * Math.sin(crank), -42 + 7 * Math.cos(crank)], 1.6, {
        fill: "accent",
      }),
      // Throttle plate.
      line(
        [
          [-50 - 3.4 * Math.cos(tilt), 19 - 3.4 * Math.sin(tilt)],
          [-50 + 3.4 * Math.cos(tilt), 19 + 3.4 * Math.sin(tilt)],
        ],
        { stroke: "accent", width: 1.4 },
      ),
      // Turbocharger: two wheels on one shaft.
      line([turbine, compressor], { stroke: "metal", width: 2.4 }),
      ...wheel(compressor, 9, angle),
      ...wheel(turbine, 9, angle),
      // Wastegate flap.
      line(
        gateOpen
          ? [
              [60, -10.5],
              [64, -15.5],
            ]
          : [
              [62, -9.5],
              [62, -16.5],
            ],
        { stroke: gateOpen ? "good" : "hot", width: 1.6 },
      ),
      text([62, -22], "wastegate", "muted", 4),
      text([-10, 47], "intercooler", "muted", 4),
      text(
        [98, 47],
        `boost ${(now.boost_Pa / 1e5).toFixed(2)} bar at ${Math.round(now.omega / rpmRad / 1000)}k rpm`,
        "cool",
        4.5,
        "end",
      ),
      text(
        [22, 9],
        (now.exhaust_Pa / 1000).toFixed(0) + " kPa",
        "hot",
        4.5,
        "start",
      ),
      ...bar(-91, steadyNow.plain.torque, "none", "metal"),
      ...bar(-77, steadyNow.supercharged, "crank", "metal"),
      ...bar(-63, now.torque, "turbo", "accent"),
      text(
        [-98, 53],
        `torque ${now.t.toFixed(2)} s after throttle moves to ${throttle}%`,
        "muted",
        5,
        "start",
      ),
    ];
    const flowTurns = Math.max(1, Math.round(run.final.air / 0.02));
    shapes.push(
      ...tracers(intake, 12, flowTurns * between(run.flow, phase), "cool", 1.1),
      ...tracers(exhaust, 7, flowTurns * between(run.flow, phase), "hot", 1.1),
    );
    return shapes;
  },
  checks(p) {
    const run = state(p);
    const { setup, final, up } = run;
    const low = tailpipe_Pa(setup.rpm);
    // The solver's own charge heating, read back with the intercooler off.
    const uncooled = enginePoint(setup.rpm, setup.to, final.boost_Pa, low, 0);
    const cooled = enginePoint(
      setup.rpm,
      setup.to,
      final.boost_Pa,
      low,
      setup.intercooler,
    );
    const solverRise = uncooled.intake_K - ambient_K - base.intakeRise;
    const formula = compressorPower_W(cooled.air, final.boost_Pa);
    const fromSolver = cooled.air * airCp * solverRise;
    const kinetic =
      0.5 * setup.inertia * (final.omega ** 2 - up.samples[0].omega ** 2);
    const raised = enginePoint(
      setup.rpm,
      setup.to,
      final.boost_Pa,
      final.exhaust_Pa,
      setup.intercooler,
    );
    const pumping =
      ((final.exhaust_Pa - low) * displacement(machine, base)) /
      1000 /
      (4 * Math.PI);
    const removed = cooled.air * airCp * (uncooled.intake_K - cooled.intake_K);
    const share = (formula * setup.intercooler) / 100;
    const scale = Math.max(
      1,
      0.5 * setup.inertia * Math.max(final.omega, up.samples[0].omega) ** 2,
    );
    return [
      check(
        "Compressor power equals air mass flow × cp × temperature rise at the stated isentropic efficiency of 74%",
        near(formula, fromSolver, 1e-9, 1e-6),
        `${formula.toFixed(1)} W from the pressure ratio against ${fromSolver.toFixed(1)} W from the engine model’s charge temperature rise of ${solverRise.toFixed(2)} K.`,
      ),
      check(
        "The rotor’s kinetic energy change equals the time integral of turbine power minus compressor power",
        Math.abs(kinetic - up.work) <= 0.005 * Math.abs(kinetic) + 1e-4 * scale,
        `½J(ω₁² − ω₀²) = ${kinetic.toFixed(1)} J against ${up.work.toFixed(1)} J from the recorded powers.`,
      ),
      check(
        "Extra exhaust pressure costs torque of pressure rise × displacement ÷ 4π",
        near(cooled.torque - raised.torque, pumping, 1e-9, 1e-6) &&
          near(raised.exhaust_Pa, final.exhaust_Pa, 1e-9),
        `${(cooled.torque - raised.torque).toFixed(3)} N·m from the engine model against ${pumping.toFixed(3)} N·m for ${((final.exhaust_Pa - low) / 1000).toFixed(1)} kPa.`,
      ),
      check(
        "The intercooler removes its share of the compression heat",
        near(removed, share, 1e-9, 1e-6),
        `${removed.toFixed(1)} W from the two charge temperatures against ${share.toFixed(1)} W, ${setup.intercooler}% of the compressor power.`,
      ),
      check(
        "The time integration ends where turbine and compressor power balance",
        Math.abs(final.omega - run.settled) <=
          0.001 * run.settled + 0.01 * Math.abs(run.settled - run.idle),
        `${(final.omega / rpmRad).toFixed(0)} rpm integrated against ${(run.settled / rpmRad).toFixed(0)} rpm from the power balance, with ${(final.turbine_W / 1000).toFixed(2)} kW on the turbine and ${(final.compressor_W / 1000).toFixed(2)} kW on the compressor.`,
      ),
    ];
  },
};

export { state as turboState, frame as turboFrame, between as turboProgress };
