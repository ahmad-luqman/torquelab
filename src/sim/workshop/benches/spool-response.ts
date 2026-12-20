import { evaluate } from "../../bench";
import { defaults, getMachine } from "../../catalog";
import { rpmRad } from "../../common";
import { airCp, atmosphere, fanHeatFraction } from "../../flight";
import { arrow, line, polygon, rect, text, tracers } from "../shapes";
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

// The turbofan preset ties steady spool speed to the throttle and balances
// the turbine against the compressor and fan. The transient adds one rule
// of its own, stated at spoolState().
const machine = getMachine("fan");
const base = defaults(machine);
const rated_rad_s = machine.limit * rpmRad;

// Constants of flight.ts, as documented in docs/PHYSICS.md.
const airGasConstant = 287.05; // J/kg·K
const burnerEfficiency = 0.99;
const fuelHeating_J_kg = 43e6;
const shaftEfficiency = 0.99;
const coreNozzleEfficiency = 0.96;
const fanNozzleEfficiency = 0.97;
const referenceCoreFlow_kg_s = 58;

// The steady model's schedule: spool fraction = 0.32 + 0.68 √throttle.
export const spoolFraction = (throttle: number) =>
  0.32 + 0.68 * Math.sqrt(Math.max(0, throttle) / 100);
export const throttleFor = (fraction: number) =>
  100 * (Math.max(0, fraction - 0.32) / 0.68) ** 2;

export type Flight = { alt_m: number; mach: number };
type Station = { pressure: number; temp: number };
// What the steady model reports at one operating point. Interior stations
// are total conditions. The two exits are static.
export type FanStations = {
  speed: number; // flight speed, m/s
  ambient_Pa: number;
  air: number; // core air, kg/s
  fuel: number; // kg/s
  bypass: number; // kg/s
  gasCp: number; // J/kg·K, hot stream
  diffuser: Station;
  fan: Station;
  compressor: Station;
  burner: Station;
  turbine: Station;
  coreExit: Station;
  bypassExit_K: number;
};

const thrustOf = (s: FanStations, coreJet: number, fanJet: number) => {
  const core = (s.air + s.fuel) * coreJet,
    fan = s.bypass * fanJet,
    ram = (s.air + s.bypass) * s.speed;
  return { coreJet, fanJet, core, fan, ram, net: core + fan - ram };
};

// Jet speeds from station energy: cp × total temperature = cp × static
// temperature + V²/2 across each nozzle.
export const thrustFromEnergy = (s: FanStations) =>
  thrustOf(
    s,
    Math.sqrt(Math.max(0, 2 * s.gasCp * (s.turbine.temp - s.coreExit.temp))),
    Math.sqrt(Math.max(0, 2 * airCp * (s.fan.temp - s.bypassExit_K))),
  );

// Jet speeds from station pressures: each nozzle expands to ambient and
// keeps the documented share of the isentropic enthalpy drop.
export const thrustFromPressure = (s: FanStations) =>
  thrustOf(
    s,
    Math.sqrt(
      Math.max(
        0,
        2 *
          coreNozzleEfficiency *
          s.gasCp *
          s.turbine.temp *
          (1 -
            (s.ambient_Pa / s.turbine.pressure) ** (airGasConstant / s.gasCp)),
      ),
    ),
    Math.sqrt(
      Math.max(
        0,
        2 *
          fanNozzleEfficiency *
          airCp *
          s.fan.temp *
          (1 - (s.ambient_Pa / s.fan.pressure) ** (2 / 7)),
      ),
    ),
  );

// Shaft powers from the station temperatures.
export const shaftPowers = (s: FanStations) => ({
  compressor_W:
    airCp *
    (s.air * (s.compressor.temp - s.diffuser.temp) +
      s.bypass * (s.fan.temp - s.diffuser.temp)),
  turbine_W: (s.air + s.fuel) * s.gasCp * (s.burner.temp - s.turbine.temp),
});

// Fuel that closes the burner energy balance between its two stations.
export const burnerFuel_kg_s = (s: FanStations) =>
  (s.air * (s.gasCp * s.burner.temp - airCp * s.compressor.temp)) /
  (burnerEfficiency * fuelHeating_J_kg - s.gasCp * s.burner.temp);

// Core flow from the corrected-flow schedule at the diffuser exit.
export const scheduledCoreFlow_kg_s = (s: FanStations, fraction: number) =>
  (referenceCoreFlow_kg_s * fraction * (s.diffuser.pressure / 101325)) /
  Math.sqrt(s.diffuser.temp / 288.15);

// One steady point of the existing model. It reports no operating point
// when the turbine would have to expand below ambient pressure.
export function steadyPoint(flight: Flight, throttle: number) {
  const r = evaluate(
    machine,
    { ...base, alt: flight.alt_m, throttle },
    flight.mach,
  );
  const fraction = spoolFraction(throttle);
  const speed = atmosphere(flight.alt_m, flight.mach).speed;
  if (!(r.rpm > 0))
    return {
      valid: false as const,
      throttle,
      fraction,
      speed,
      thrust: 0,
      fuel: 0,
      warning: r.warning,
    };
  const s = r.stream!;
  const at = (label: string) => {
    const found = r.stations!.find((v) => v.label === label)!;
    return { pressure: found.pressure, temp: found.temp };
  };
  const stations: FanStations = {
    speed,
    ambient_Pa: at("Ambient").pressure,
    air: s.air,
    fuel: r.fuel,
    bypass: s.bypass!,
    gasCp: s.gasCp!,
    diffuser: at("Diffuser"),
    fan: at("Fan"),
    compressor: at("Compressor"),
    burner: at("Burner"),
    turbine: at("Core turbine"),
    coreExit: at("Core exit"),
    bypassExit_K: s.bypassT!,
  };
  return {
    valid: true as const,
    throttle,
    fraction,
    speed,
    thrust: r.thrust,
    fuel: r.fuel,
    rpm: r.rpm,
    stations,
    coreJet: s.velocity!,
    fanJet: s.bypassVelocity!,
    fanThrust: s.bypass! * (s.bypassVelocity! - speed),
    ...shaftPowers(stations),
  };
}
type Steady = Extract<ReturnType<typeof steadyPoint>, { valid: true }>;

// The lowest throttle at which the steady model has an operating point,
// rounded up by 0.001%. Returns 101 where even full throttle has none.
export function lowestThrottle(flight: Flight) {
  if (!steadyPoint(flight, 100).valid) return 101;
  let low = 0,
    high = 100;
  for (let i = 0; i < 18; i++) {
    const mid = (low + high) / 2;
    if (steadyPoint(flight, mid).valid) high = mid;
    else low = mid;
  }
  return Math.min(100, high + 1e-3);
}

// The transient rule. At spool fraction N the compressor and fan absorb the
// power the steady model gives at the throttle whose steady speed is N.
// Burner temperature follows the commanded throttle at once, by the steady
// model's own rule T4 = T3 + heat fraction × (limit − T3). The turbine keeps the
// expansion ratio and flow of that steady point, so its power and the core
// jet's kinetic energy scale with burner temperature.
export function spoolState(flight: Flight, fraction: number, command: number) {
  const here = steadyPoint(flight, throttleFor(fraction));
  if (!here.valid) return undefined;
  const { stations } = here;
  const burner_K =
    stations.compressor.temp +
    fanHeatFraction(command / 100) *
      Math.max(0, base.tit - stations.compressor.temp);
  const ratio = burner_K / stations.burner.temp;
  const turbine_W = here.turbine_W * ratio;
  const coreGain =
    (stations.air + stations.fuel) * here.coreJet * (Math.sqrt(ratio) - 1);
  return {
    fraction,
    burner_K,
    turbine_W,
    compressor_W: here.compressor_W,
    net_W: shaftEfficiency * turbine_W - here.compressor_W,
    thrust: here.thrust + coreGain,
    fanThrust: here.fanThrust,
    coreJet: here.coreJet * Math.sqrt(ratio),
    fanJet: here.fanJet,
    fanRatio: stations.fan.pressure / stations.diffuser.pressure,
    air: stations.air,
    bypass: stations.bypass,
  };
}
export type SpoolSample = NonNullable<ReturnType<typeof spoolState>> & {
  t: number;
};

const steps = 1500;
// Spool speed after a throttle change, by fourth-order Runge–Kutta on
// J ω dω/dt = 0.99 × turbine power − compressor and fan power. The step
// scales with inertia, so a heavier rotor follows the same path more slowly.
export function spoolLeg(
  flight: Flight,
  command: number,
  start: number,
  inertia: number,
) {
  const target = spoolFraction(command);
  const low = Math.min(start, target),
    high = Math.max(start, target);
  const at = (fraction: number) =>
    spoolState(flight, Math.max(low, Math.min(high, fraction)), command)!;
  const rate = (fraction: number) => {
    const s = at(fraction);
    return s.net_W / (inertia * rated_rad_s ** 2 * s.fraction);
  };
  const dt = inertia / 3000;
  const samples: SpoolSample[] = [{ t: 0, ...at(start) }];
  let n = start;
  for (let i = 1; i <= steps; i++) {
    const k1 = rate(n),
      k2 = rate(n + (dt * k1) / 2),
      k3 = rate(n + (dt * k2) / 2),
      k4 = rate(n + dt * k3);
    n = Math.max(
      low,
      Math.min(high, n + (dt * (k1 + 2 * k2 + 2 * k3 + k4)) / 6),
    );
    samples.push({ t: i * dt, ...at(n) });
  }
  // Trapezoid quadrature of the recorded powers, for the energy check.
  let work = 0;
  for (let i = 1; i < samples.length; i++)
    work += ((samples[i].net_W + samples[i - 1].net_W) / 2) * dt;
  return { samples, work, dt, target };
}

export function sampleAt(samples: SpoolSample[], t: number): SpoolSample {
  const last = samples.at(-1)!;
  if (t >= last.t) return last;
  if (t <= 0) return samples[0];
  const dt = samples[1].t - samples[0].t;
  const i = Math.min(samples.length - 2, Math.floor(t / dt));
  const a = samples[i],
    b = samples[i + 1];
  const f = (t - a.t) / dt;
  const mixed = { ...a };
  for (const key of Object.keys(a) as (keyof SpoolSample)[])
    mixed[key] = a[key] + f * (b[key] - a[key]);
  return mixed;
}

export type SpoolSetup = Flight & {
  from: number; // throttle before the step, %
  to: number; // throttle after the step, %
  inertia: number; // kg·m²
};

const windows = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 40, 60, 90, 120];
const kinetic_J = (inertia: number, fraction: number) =>
  0.5 * inertia * (rated_rad_s * fraction) ** 2;

export function spoolRun(setup: SpoolSetup) {
  const flight = { alt_m: setup.alt_m, mach: setup.mach };
  const floor = lowestThrottle(flight);
  if (floor > 100) return { valid: false as const, setup, floor };
  const from = Math.max(floor, setup.from),
    to = Math.max(floor, setup.to);
  const up = spoolLeg(flight, to, spoolFraction(from), setup.inertia);
  const first = up.samples[0],
    final = up.samples.at(-1)!;
  // The throttle then returns, which closes the loop for the animation.
  const down = spoolLeg(flight, from, final.fraction, setup.inertia);
  const before = spoolState(flight, spoolFraction(from), from)!;
  const change = final.thrust - before.thrust;
  let settle_s = 0;
  if (Math.abs(change) > 1e-6)
    for (let i = up.samples.length - 1; i > 0; i--) {
      const a = (up.samples[i - 1].thrust - before.thrust) / change,
        b = (up.samples[i].thrust - before.thrust) / change;
      if (a < 0.95) {
        settle_s = up.samples[i - 1].t + ((0.95 - a) / (b - a || 1)) * up.dt;
        break;
      }
    }
  return {
    valid: true as const,
    setup,
    flight,
    floor,
    from,
    to,
    clamped: from !== setup.from || to !== setup.to,
    up,
    down,
    before,
    first,
    final,
    settle_s,
    window_s:
      windows.find((w) => w >= 1.6 * settle_s && w >= 100 * up.dt) ??
      windows.at(-1)!,
    gained_J:
      kinetic_J(setup.inertia, final.fraction) -
      kinetic_J(setup.inertia, first.fraction),
  };
}

const flights = (p: Params) => ({
  ground: { alt_m: 0, mach: 0 },
  cruise: { alt_m: p.alt, mach: p.mach },
});
const setupOf = (p: Params): SpoolSetup => ({
  ...(p.where === 1 ? flights(p).ground : flights(p).cruise),
  from: p.from,
  to: p.to,
  inertia: p.inertia,
});

function build(p: Params) {
  const run = spoolRun(setupOf(p));
  const ground = steadyPoint(flights(p).ground, 100),
    cruise = steadyPoint(flights(p).cruise, 100);
  const loopPoints = 200;
  const frames = Array.from({ length: loopPoints + 1 }, (_, i) =>
    frame(run, i / loopPoints),
  );
  const cumulative = (pick: (s: SpoolSample) => number) => {
    const sums = [0];
    for (let i = 1; i <= loopPoints; i++)
      sums.push(
        sums[i - 1] +
          (frames[i - 1] && frames[i]
            ? (pick(frames[i - 1]!) + pick(frames[i]!)) / 2
            : 0),
      );
    const total = sums[loopPoints] || 1;
    return sums.map((v) => v / total);
  };
  return {
    run,
    ground,
    cruise,
    spin: cumulative((s) => s.fraction),
    flow: cumulative((s) => s.air),
    scale: run.valid
      ? Math.max(
          1,
          ...run.up.samples.map((v) => Math.abs(v.thrust)),
          ...run.down.samples.map((v) => Math.abs(v.thrust)),
        )
      : 1,
  };
}
const states = new Map<string, ReturnType<typeof build>>();
function state(p: Params) {
  const key = JSON.stringify(p);
  let s = states.get(key);
  if (!s) {
    if (states.size > 24) states.clear();
    states.set(key, (s = build(p)));
  }
  return s;
}

// The animation opens the throttle at the start of the loop and returns it
// at the half-way point. Each half plays the plotted window, then runs on to
// the end of its integration so that the next half starts where it stopped.
function frame(run: ReturnType<typeof spoolRun>, phase: number) {
  if (!run.valid) return undefined;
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

const perThrust = (s: { fuel: number; thrust: number }) =>
  s.thrust > 0 ? (1e6 * s.fuel) / s.thrust : 0;

export const spoolResponse: Bench = {
  id: "spool-response",
  name: "Turbofan thrust and spool response",
  family: "Propulsion",
  question:
    "How much of its static thrust does a turbofan keep at cruise, and how long does the spool take to answer the throttle?",
  summary:
    "Compare full-throttle thrust standing still at sea level with thrust at cruise, and see how much of the difference is ram drag. Then step the throttle and watch the core respond at once while the fan waits for the spool.",
  source: {
    label: "NASA Glenn · Turbofan thrust",
    url: "https://www.grc.nasa.gov/www/k-12/airplane/turbfan.html",
  },
  related: "fan",
  period_s: 10,
  limits: [
    "A thrust map alone cannot establish an aircraft flight envelope. There is no airframe drag, lift or weight here, so nothing follows about climb, ceiling or top speed.",
    "The fan can unload until the core and bypass jet speeds match. Below half throttle a lit-idle fuel schedule sustains the compressor. These are illustrative schedules. The model rejects points without enough pressure for both nozzles.",
    "The transient is one lumped spool with an assumed inertia. Burner temperature follows the throttle at once, and the turbine keeps the expansion ratio and flow of the steady point at the current speed. There are no component maps, no surge or temperature limits and no closed-loop fuel controller.",
    "Both nozzles expand fully to ambient pressure in the steady model, so pressure thrust is zero. Nozzle areas are not exposed and choking is not modelled.",
  ],
  controls: [
    {
      title: "Cruise point",
      items: [
        control("alt", "Cruise altitude", 10500, 6000, 12000, "m", 500),
        control("mach", "Cruise Mach number", 0.78, 0.3, 0.9, "", 0.01),
      ],
    },
    {
      title: "Throttle step",
      items: [
        choice("where", "Step taken", ["At cruise", "Static, sea level"]),
        control("from", "Throttle before", 50, 40, 100, "%"),
        control("to", "Throttle after", 100, 40, 100, "%"),
      ],
    },
    {
      title: "Spool",
      items: [control("inertia", "Rotor inertia", 60, 20, 200, "kg·m²", 5)],
    },
  ],
  solve(p) {
    const { run, ground, cruise } = state(p);
    const ram = cruise.valid
      ? (cruise.stations.air + cruise.stations.bypass) * cruise.speed
      : 0;
    const steadyReadings = [
      {
        label: "Static thrust at full throttle",
        value: ground.thrust / 1000,
        unit: "kN",
        digits: 1,
      },
      {
        label: "Cruise thrust at full throttle",
        value: cruise.thrust / 1000,
        unit: "kN",
        digits: 2,
      },
      {
        label: "Cruise thrust as a share of static",
        value: ground.thrust > 0 ? (100 * cruise.thrust) / ground.thrust : 0,
        unit: "%",
        digits: 1,
      },
      { label: "Ram drag at cruise", value: ram / 1000, unit: "kN", digits: 2 },
      {
        label: "Fuel per unit thrust, static",
        value: perThrust(ground),
        unit: "g/kN·s",
        digits: 2,
      },
      {
        label: "Fuel per unit thrust, cruise",
        value: perThrust(cruise),
        unit: "g/kN·s",
        digits: 2,
      },
    ];
    if (!run.valid)
      return {
        readings: steadyReadings,
        warning: "The steady model has no operating point at this condition",
      };
    return {
      readings: [
        ...steadyReadings,
        {
          label: "Time to 95% of the thrust change",
          value: run.settle_s,
          unit: "s",
          digits: 2,
        },
        {
          label: "Thrust before the step",
          value: run.before.thrust / 1000,
          unit: "kN",
          digits: 2,
        },
        {
          label: "Thrust just after the step",
          value: run.first.thrust / 1000,
          unit: "kN",
          digits: 2,
        },
        {
          label: "Thrust once the spool settles",
          value: run.final.thrust / 1000,
          unit: "kN",
          digits: 2,
        },
        {
          label: "Spool speed after the step",
          value: (run.final.fraction * rated_rad_s) / rpmRad,
          unit: "rpm",
          digits: 0,
        },
        {
          label: "Excess shaft power at the step",
          value: run.first.net_W / 1e6,
          unit: "MW",
          digits: 2,
        },
        {
          label: "Kinetic energy added to the spool",
          value: run.gained_J / 1e6,
          unit: "MJ",
          digits: 2,
        },
        {
          label: "Fan pressure ratio before the step",
          value: run.before.fanRatio,
          unit: "",
          digits: 3,
        },
      ],
      warning: run.clamped
        ? `The steady model has no operating point below ${run.floor.toFixed(1)}% throttle here, so the step runs from ${run.from.toFixed(1)}% to ${run.to.toFixed(1)}%`
        : undefined,
    };
  },
  plots(p) {
    const { run } = state(p);
    const window_s = run.valid ? run.window_s : 1;
    const times = Array.from(
      { length: 111 },
      (_, i) => +(((i - 10) * window_s) / 100).toFixed(6),
    );
    const trace = times.map((x) =>
      run.valid
        ? x < 0
          ? run.before
          : sampleAt(run.up.samples, x)
        : undefined,
    );
    const series = (
      label: string,
      pick: (s: NonNullable<(typeof trace)[number]>) => number,
    ) => ({
      label,
      points: times.map((x, i) => ({ x, y: trace[i] ? pick(trace[i]!) : 0 })),
    });
    const machs = Array.from({ length: 46 }, (_, i) => +(i * 0.02).toFixed(2));
    const lapse = machs.map((mach) => {
      const s = steadyPoint({ alt_m: p.alt, mach }, 100);
      const ram = s.valid ? (s.stations.air + s.stations.bypass) * s.speed : 0;
      return { net: s.thrust, ram, gross: s.thrust + ram };
    });
    return [
      {
        title: "Thrust after the throttle step",
        axis: "Time (s)",
        unit: "kN",
        lines: [
          series("Net thrust", (s) => s.thrust / 1000),
          series("Fan stream", (s) => s.fanThrust / 1000),
          series("Core stream", (s) => (s.thrust - s.fanThrust) / 1000),
        ],
        marker: run.valid
          ? { x: run.settle_s, label: "95% of the change" }
          : undefined,
      },
      {
        title: "Power on the spool",
        axis: "Time (s)",
        unit: "MW",
        lines: [
          series("Turbine", (s) => s.turbine_W / 1e6),
          series("Compressor and fan", (s) => s.compressor_W / 1e6),
        ],
      },
      {
        title: "Full-throttle thrust at cruise altitude",
        axis: "Flight Mach number",
        unit: "kN",
        lines: [
          {
            label: "Gross thrust",
            points: machs.map((x, i) => ({ x, y: lapse[i].gross / 1000 })),
          },
          {
            label: "Ram drag",
            points: machs.map((x, i) => ({ x, y: lapse[i].ram / 1000 })),
          },
          {
            label: "Net thrust",
            points: machs.map((x, i) => ({ x, y: lapse[i].net / 1000 })),
          },
        ],
        marker: { x: p.mach, label: "Cruise" },
      },
    ];
  },
  draw(p, phase) {
    const s = state(p);
    const now = frame(s.run, phase);
    const axis = -8;
    const mirror = (points: Vec[]): Vec[] =>
      points.map(([x, y]) => [x, 2 * axis - y]);
    const both = (points: Vec[], style: Parameters<typeof polygon>[1]) => [
      polygon(points, style),
      polygon(mirror(points), style),
    ];
    const turns = Math.max(
      2,
      Math.round(6 * (s.run.valid ? s.run.final.fraction : 0)),
    );
    const spin = 2 * Math.PI * turns * between(s.spin, phase);
    // A blade row seen from the side: edges sweep across the span as it turns.
    const row = (
      x: number,
      hub: number,
      tip: number,
      count: number,
      width: number,
    ) =>
      Array.from({ length: count }, (_, k) => {
        const a = spin + (2 * Math.PI * k) / count;
        if (Math.cos(a) < 0) return undefined;
        const y = Math.sin(a) * tip;
        if (Math.abs(y) < hub) return undefined;
        return line(
          [
            [x - width / 2, axis + y],
            [x + width / 2, axis + y + 0.4 * width * Math.sign(y)],
          ],
          { stroke: "accent", width: 0.9 },
        );
      }).filter((v): v is Shape => !!v);
    const heat = now
      ? Math.max(0, Math.min(1, (now.burner_K - 900) / (base.tit - 900)))
      : 0;
    const throttle = s.run.valid ? (now?.opened ? s.run.to : s.run.from) : 0;
    const speed = s.run.valid
      ? atmosphere(s.run.flight.alt_m, s.run.flight.mach).speed
      : 0;
    const jet = 0.04; // drawing units per m/s
    const bypassPath: Vec[] = [
      [-98, axis + 23],
      [-50, axis + 23],
      [6, axis + 22],
      [70, axis + 22],
    ];
    const corePath: Vec[] = [
      [-98, axis + 10],
      [-40, axis + 10],
      [24, axis + 9],
      [50, axis + 5],
      [98, axis + 5],
    ];
    const travel =
      (s.run.valid ? Math.max(1, Math.round(4 * s.run.final.fraction)) : 0) *
      between(s.flow, phase);
    const shapes: Shape[] = [
      // Fan cowl.
      ...both(
        [
          [-72, axis + 31],
          [-64, axis + 36],
          [-30, axis + 37],
          [6, axis + 32],
          [-30, axis + 32.5],
          [-64, axis + 32],
        ],
        { fill: "metal" },
      ),
      // Core cowl and nozzle.
      ...both(
        [
          [-42, axis + 13],
          [-34, axis + 16.5],
          [24, axis + 15.5],
          [50, axis + 8.5],
          [50, axis + 7.5],
          [24, axis + 13.5],
          [-34, axis + 14.5],
        ],
        { fill: "metal" },
      ),
      // Hub, spinner and tail cone.
      polygon(
        [
          [-70, axis],
          [-56, axis + 6],
          [30, axis + 4],
          [62, axis],
          [30, axis - 4],
          [-56, axis - 6],
        ],
        { fill: "dark", stroke: "metal", width: 0.6 },
      ),
      // Burner cans glow with burner temperature.
      rect(-4, axis + 5, 13, 8, { fill: "hot", opacity: 0.15 + 0.8 * heat }),
      rect(-4, axis - 13, 13, 8, { fill: "hot", opacity: 0.15 + 0.8 * heat }),
      // Fan, compressor and turbine rows on the one spool.
      rect(-55.5, axis + 6, 5, 25.5, { fill: "accent", opacity: 0.22 }),
      rect(-55.5, axis - 31.5, 5, 25.5, { fill: "accent", opacity: 0.22 }),
      ...row(-53, 6.5, 31, 16, 5),
      ...[-36, -30, -24, -18, -12].flatMap((x, i) =>
        row(x, 5, 13.5 - 0.6 * i, 10, 2.6),
      ),
      ...[15, 21, 27].flatMap((x, i) => row(x, 5, 11.5 + 0.6 * i, 10, 2.6)),
      text([-53, axis - 46], "fan", "muted", 4),
      text([-24, axis - 46], "compressor", "muted", 4),
      text([3, axis - 46], "burner", "muted", 4),
      text([23, axis - 46], "turbine", "muted", 4),
    ];
    if (now && s.run.valid) {
      shapes.push(
        ...tracers(bypassPath, 9, travel, "cool", 1.1),
        ...tracers(mirror(bypassPath), 9, travel, "cool", 1.1),
        ...tracers(corePath, 9, travel, "gas", 1),
        ...tracers(mirror(corePath), 9, travel, "gas", 1),
        // Stream speeds at the two nozzles and at the inlet.
        arrow([8, axis + 27], [8 + jet * now.fanJet, axis + 27], "cool"),
        arrow([8, axis - 27], [8 + jet * now.fanJet, axis - 27], "cool"),
        arrow([64, axis], [Math.min(98, 64 + jet * now.coreJet), axis], "hot"),
        arrow([-98, axis], [-98 + jet * speed, axis], "fluid"),
        // Net thrust acts forward.
        arrow(
          [40, 44],
          [40 - (70 * Math.max(0, now.thrust)) / s.scale, 44],
          "force",
        ),
        text(
          [44, 42.5],
          (now.thrust / 1000).toFixed(1) + " kN",
          "force",
          5,
          "start",
        ),
        text(
          [-98, 53],
          `throttle ${throttle.toFixed(0)}% for ${now.t.toFixed(1)} s`,
          "muted",
          5,
          "start",
        ),
        text(
          [98, 53],
          `spool ${(100 * now.fraction).toFixed(1)}%`,
          "accent",
          5,
          "end",
        ),
        text(
          [98, -57],
          s.run.flight.mach > 0
            ? `Mach ${s.run.flight.mach} at ${s.run.flight.alt_m} m`
            : "static at sea level",
          "muted",
          4,
          "end",
        ),
      );
    } else shapes.push(text([0, 50], "no operating point", "hot", 5));
    return shapes;
  },
  checks(p) {
    const { run, ground, cruise } = state(p);
    const results = [];
    const points = [
      ["static", ground],
      ["cruise", cruise],
    ] as const;
    const valid = points.filter(
      (v): v is readonly ["static" | "cruise", Steady] => v[1].valid,
    );
    const describe = (f: (name: string, s: Steady) => string, joiner = " ") =>
      valid.map(([name, s]) => f(name, s)).join(joiner);
    results.push(
      check(
        "Net thrust equals momentum flux out minus ram drag plus pressure thrust, recomputed from station pressures",
        valid.length === 2 &&
          valid.every(
            ([, s]) =>
              near(thrustFromPressure(s.stations).net, s.thrust, 1e-9, 1e-6) &&
              s.stations.coreExit.pressure === s.stations.ambient_Pa,
          ),
        describe((name, s) => {
          const t = thrustFromPressure(s.stations);
          return `At ${name}: ${(t.core / 1000).toFixed(2)} + ${(t.fan / 1000).toFixed(2)} − ${(t.ram / 1000).toFixed(2)} kN = ${(t.net / 1000).toFixed(3)} kN against ${(s.thrust / 1000).toFixed(3)} kN from the model.`;
        }) +
          " The two agree to 1 part in 10⁹. The core exit is reported at ambient pressure, so pressure thrust is zero. Exit areas and the bypass exit pressure are not exposed, so that term could not be recomputed.",
      ),
      check(
        "Station energy: each jet’s kinetic energy is the drop from total to static enthalpy across its nozzle",
        valid.every(([, s]) => {
          const t = thrustFromEnergy(s.stations);
          return (
            near(t.coreJet, s.coreJet, 1e-9) &&
            near(t.fanJet, s.fanJet, 1e-9) &&
            near(t.net, s.thrust, 1e-9, 1e-6)
          );
        }),
        describe((name, s) => {
          const t = thrustFromEnergy(s.stations);
          return `At ${name}: core ${t.coreJet.toFixed(1)} m/s and fan ${t.fanJet.toFixed(1)} m/s from temperatures against ${s.coreJet.toFixed(1)} and ${s.fanJet.toFixed(1)} m/s.`;
        }),
      ),
      check(
        "Mass flow follows the corrected-flow schedule and the bypass ratio, and fuel closes the burner energy balance",
        valid.every(
          ([, s]) =>
            near(
              scheduledCoreFlow_kg_s(s.stations, s.fraction),
              s.stations.air,
              1e-9,
            ) &&
            near(s.stations.bypass, base.bypass * s.stations.air, 1e-9) &&
            near(burnerFuel_kg_s(s.stations), s.fuel, 1e-9),
        ),
        describe(
          (name, s) =>
            `At ${name}: core ${s.stations.air.toFixed(2)} kg/s, bypass ${s.stations.bypass.toFixed(2)} kg/s, fuel ${burnerFuel_kg_s(s.stations).toFixed(4)} kg/s from the balance against ${s.fuel.toFixed(4)} kg/s.`,
        ),
      ),
      check(
        "At steady state turbine power, less 1% shaft loss, equals compressor plus fan power",
        valid.every(([, s]) =>
          near(shaftEfficiency * s.turbine_W, s.compressor_W, 1e-9),
        ),
        describe(
          (name, s) =>
            `At ${name}: 0.99 × ${(s.turbine_W / 1e6).toFixed(3)} MW = ${((shaftEfficiency * s.turbine_W) / 1e6).toFixed(3)} MW against ${(s.compressor_W / 1e6).toFixed(3)} MW.`,
        ),
      ),
    );
    if (run.valid) {
      const scale = Math.max(
        1e3,
        kinetic_J(run.setup.inertia, run.final.fraction),
      );
      const travelled = Math.abs(run.up.target - run.first.fraction);
      results.push(
        check(
          "The rotor’s kinetic energy change equals the integrated power imbalance",
          Math.abs(run.gained_J - run.up.work) <=
            1e-3 * Math.abs(run.gained_J) + 1e-6 * scale,
          `½J(ω₁² − ω₀²) = ${(run.gained_J / 1e6).toFixed(4)} MJ against ${(run.up.work / 1e6).toFixed(4)} MJ from the recorded powers.`,
        ),
        check(
          "The spool settles at the speed the steady model assigns to the new throttle",
          Math.abs(run.final.fraction - run.up.target) <=
            0.01 * travelled + 1e-9 &&
            Math.abs(run.final.net_W) <=
              0.01 * Math.abs(run.first.net_W) + 1e-6,
          `${(100 * run.final.fraction).toFixed(3)}% integrated against 0.32 + 0.68√${(run.to / 100).toFixed(3)} = ${(100 * run.up.target).toFixed(3)}%, with ${(run.final.net_W / 1000).toFixed(1)} kW of imbalance left.`,
        ),
      );
    }
    return results;
  },
};

export {
  state as spoolHistory,
  frame as spoolSample,
  between as interpolateLoop,
};
