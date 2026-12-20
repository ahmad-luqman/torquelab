import { clamp } from "../../common";
import { saturation, singlePhase } from "../../water";
import {
  arrow,
  arcPoints,
  circle,
  line,
  polar,
  polygon,
  rect,
  text,
} from "../shapes";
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

// A drum of saturated water and steam at one pressure, with IAPWS-IF97
// properties from water.ts. SI throughout: Pa, kg, J, W, m³.

// Assumed surroundings of the drum.
export const plant = {
  feed_C: 80, // feedwater from a hot well
  gain: 10, // firing rises by this fraction of base per unit of fractional pressure error
  floor_Pa: 1.5e5, // the stop valve delivers nothing at or below this
  band_Pa: 1e5, // and full demand this far above it
  relief: 1.1, // relief valve opens at this multiple of the set pressure
  relief_kg_s_Pa: 5e-6, // 0.5 kg/s for each bar above that
};

export type DrumSetup = {
  volume_m3: number;
  fill: number; // fraction of the drum volume that is water at the start
  set_Pa: number;
  base_kg_s: number;
  extra_kg_s: number;
  peak_s: number;
  reserve: number; // maximum firing above the base rate, as a fraction
  lag_s: number;
  held: boolean; // true: feed stays at the base rate during the peak
};

export function saturated(p: number) {
  const s = saturation(p);
  const vf = s.liquid.v,
    vg = s.vapor.v;
  return {
    p,
    T: s.T,
    vf,
    vg,
    hf: s.liquid.h,
    hg: s.vapor.h,
    uf: s.liquid.h - p * vf,
    ug: s.vapor.h - p * vg,
  };
}
type Sat = ReturnType<typeof saturated>;

// Contents of a drum of given volume and total mass at pressure p.
export function drumContents(w: Sat, mass: number, volume: number) {
  const vapour_kg = (volume - mass * w.vf) / (w.vg - w.vf),
    liquid_kg = mass - vapour_kg;
  return {
    liquid_kg,
    vapour_kg,
    energy_J: liquid_kg * w.uf + vapour_kg * w.ug,
    level: (liquid_kg * w.vf) / volume, // water share of the drum volume
  };
}

// Pressure of a drum holding a given mass and internal energy. A secant
// search, started from a nearby pressure and the last slope found. It
// stops when the energy is matched to one part in 10¹².
export function drumPressure_Pa(
  mass: number,
  energy: number,
  volume: number,
  guess: number,
  slope = 0,
) {
  const bound = (p: number) => clamp(p, 2e4, 1.2e7);
  const tolerance = 1e-12 * Math.abs(energy);
  let w = saturated(bound(guess)),
    miss = drumContents(w, mass, volume).energy_J - energy;
  for (let i = 0; i < 40 && Math.abs(miss) > tolerance; i++) {
    const next = bound(slope > 0 ? w.p - miss / slope : w.p * 1.001 + 10);
    if (next === w.p) break;
    const trial = saturated(next),
      left = drumContents(trial, mass, volume).energy_J - energy;
    const rise = (left - miss) / (next - w.p);
    if (rise > 0) slope = rise;
    w = trial;
    miss = left;
  }
  return { p: w.p, slope, w };
}

const feedEnthalpy = (s: DrumSetup) =>
  singlePhase(1, s.set_Pa, plant.feed_C + 273.15).h;

// Firing that holds the base demand at the set pressure.
export const baseFiring_W = (s: DrumSetup) =>
  s.base_kg_s * (saturated(s.set_Pa).hg - feedEnthalpy(s));

export function flows(s: DrumSetup, w: Sat, firing_W: number, demand: number) {
  const steam = demand * clamp((w.p - plant.floor_Pa) / plant.band_Pa);
  const relief =
    plant.relief_kg_s_Pa * Math.max(0, w.p - plant.relief * s.set_Pa);
  const feed = s.held ? Math.min(steam, s.base_kg_s) : steam;
  return {
    steam,
    relief,
    feed,
    mass_kg_s: feed - steam - relief,
    energy_W: firing_W + feed * feedEnthalpy(s) - (steam + relief) * w.hg,
  };
}

// (∂U/∂p) at fixed mass and volume and (∂U/∂M) at fixed pressure, from the
// two-phase mass and volume constraints. Saturation-line slopes are
// central differences of IF97.
export function drumSlopes(p: number, mass: number, volume: number) {
  const w = saturated(p),
    d = 1e-5 * p,
    hi = saturated(p + d),
    lo = saturated(p - d);
  const slope = (key: "vf" | "vg" | "uf" | "ug") =>
    (hi[key] - lo[key]) / (2 * d);
  const { liquid_kg, vapour_kg } = drumContents(w, mass, volume);
  const boil =
    -(liquid_kg * slope("vf") + vapour_kg * slope("vg")) / (w.vg - w.vf);
  return {
    perPa:
      liquid_kg * slope("uf") + vapour_kg * slope("ug") + (w.ug - w.uf) * boil,
    perKg: w.uf - (w.vf * (w.ug - w.uf)) / (w.vg - w.vf),
  };
}

// dp/dt from the energy and mass balances of the saturated drum.
export function pressureRate_Pa_s(
  s: DrumSetup,
  p: number,
  mass: number,
  firing_W: number,
  demand: number,
) {
  const f = flows(s, saturated(p), firing_W, demand);
  const k = drumSlopes(p, mass, s.volume_m3);
  return (f.energy_W - k.perKg * f.mass_kg_s) / k.perPa;
}

export const start_s = 60,
  run_s = 1500,
  step_s = 2.5;

type State = [number, number, number]; // mass, energy, firing

function plantOf(s: DrumSetup, hold = false) {
  const first = saturated(s.set_Pa);
  const liquid = (s.fill * s.volume_m3) / first.vf,
    vapour = ((1 - s.fill) * s.volume_m3) / first.vg;
  const base = baseFiring_W(s),
    most = (1 + s.reserve) * base;
  const origin: State = [
    liquid + vapour,
    liquid * first.uf + vapour * first.ug,
    base,
  ];
  let guess = s.set_Pa,
    slope = 0;
  const rates = (y: State, demand: number) => {
    const found = drumPressure_Pa(y[0], y[1], s.volume_m3, guess, slope);
    guess = found.p;
    slope = found.slope;
    const w = found.w;
    const f = flows(s, w, y[2], demand);
    const wanted = clamp(
      base * (1 + (plant.gain * (s.set_Pa - w.p)) / s.set_Pa),
      0,
      most,
    );
    return {
      w,
      f,
      dy: [f.mass_kg_s, f.energy_W, hold ? 0 : (wanted - y[2]) / s.lag_s],
    };
  };
  const add = (y: State, k: number[], h: number): State => [
    y[0] + h * k[0],
    y[1] + h * k[1],
    y[2] + h * k[2],
  ];
  // One classical Runge–Kutta step, given the slope at its start.
  const advance = (y: State, first: number[], h: number, demand: number) => {
    const b = rates(add(y, first, h / 2), demand).dy,
      c = rates(add(y, b, h / 2), demand).dy,
      d = rates(add(y, c, h), demand).dy;
    return y.map(
      (v, i) => v + (h * (first[i] + 2 * b[i] + 2 * c[i] + d[i])) / 6,
    ) as State;
  };
  return { origin, base, most, rates, advance };
}

const demandAt = (s: DrumSetup, time: number) =>
  s.base_kg_s +
  (time >= start_s && time < start_s + s.peak_s ? s.extra_kg_s : 0);

export function drumRun(s: DrumSetup) {
  const { origin, base, most, rates, advance } = plantOf(s);
  const steps = Math.round(run_s / step_s);
  const hfw = feedEnthalpy(s);
  const samples: {
    time: number;
    p: number;
    T: number;
    mass: number;
    energy: number;
    firing: number;
    steam: number;
    feed: number;
    level: number;
    demand_W: number;
    fired_J: number; // running totals since the start of the run
    steam_kg: number;
    massIn_kg: number; // trapezoid sums of the net boundary flows
    energyIn_J: number;
  }[] = [];
  let y = origin,
    demand = demandAt(s, 0),
    at = rates(y, demand);
  // Trapezoid sums of the boundary flows, kept apart from the integrator.
  let massIn = 0,
    energyIn = 0,
    fired_J = 0,
    steam_kg = 0,
    atStep: State = origin;
  const record = (time: number) =>
    samples.push({
      time,
      p: at.w.p,
      T: at.w.T,
      mass: y[0],
      energy: y[1],
      firing: y[2],
      steam: at.f.steam,
      feed: at.f.feed,
      level: drumContents(at.w, y[0], s.volume_m3).level,
      demand_W: at.f.steam * (at.w.hg - hfw),
      fired_J,
      steam_kg,
      massIn_kg: massIn,
      energyIn_J: energyIn,
    });
  for (let i = 0; i < steps; i++) {
    const time = i * step_s;
    record(time);
    if (time === start_s) atStep = y;
    const next = advance(y, at.dy, step_s, demand);
    const end = rates(next, demand);
    massIn += (step_s * (at.dy[0] + end.dy[0])) / 2;
    energyIn += (step_s * (at.dy[1] + end.dy[1])) / 2;
    fired_J += (step_s * (y[2] + next[2])) / 2;
    steam_kg += (step_s * (at.f.steam + end.f.steam)) / 2;
    y = next;
    const later = demandAt(s, time + step_s);
    at = later === demand ? end : rates(y, later);
    demand = later;
  }
  record(steps * step_s);
  return {
    samples,
    base,
    most,
    atStep,
    fired_J,
  };
}

export const initialState = (s: DrumSetup) => plantOf(s).origin;

// Pressure slope just after the demand steps, from three fine steps.
export function slopeAfterStep_Pa_s(s: DrumSetup, from: State) {
  const { rates, advance } = plantOf(s);
  const h = 0.05,
    demand = s.base_kg_s + s.extra_kg_s;
  const p: number[] = [];
  let y = from;
  for (let i = 0; i < 3; i++) {
    const at = rates(y, demand);
    p.push(at.w.p);
    y = advance(y, at.dy, h, demand);
  }
  return (-3 * p[0] + 4 * p[1] - p[2]) / (2 * h);
}

// The constant firing that holds the base demand, found from the drift of
// two short runs with the firing held either side of the estimate.
export function holdingFiring_W(s: DrumSetup) {
  const drift = (firing: number) => {
    const { origin, rates, advance } = plantOf(s, true);
    let y: State = [origin[0], origin[1], firing];
    for (let i = 0; i < 8; i++)
      y = advance(y, rates(y, s.base_kg_s).dy, step_s, s.base_kg_s);
    return rates(y, s.base_kg_s).w.p - s.set_Pa;
  };
  const guess = baseFiring_W(s),
    low = drift(0.99 * guess),
    high = drift(1.01 * guess);
  return guess * (0.99 - (0.02 * low) / (high - low));
}

const setupOf = (p: Params): DrumSetup => ({
  volume_m3: p.volume,
  fill: p.fill / 100,
  set_Pa: p.set * 1e5,
  base_kg_s: p.base,
  extra_kg_s: p.extra,
  peak_s: p.peak,
  reserve: p.reserve / 100,
  lag_s: p.lag,
  held: p.feed === 1,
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
const states = memo<ReturnType<typeof build>>(6);
const state = (p: Params) => states(p, () => build(p));

function build(p: Params) {
  const s = setupOf(p);
  const run = drumRun(s);
  const { samples } = run;
  const first = Math.round(start_s / step_s),
    last = Math.round((start_s + s.peak_s) / step_s);
  let lowest = samples[0];
  for (const v of samples) if (v.p < lowest.p) lowest = v;
  // Recovered once the pressure is back within 2% of the set point for good.
  const band = 0.98 * s.set_Pa;
  let back = last;
  for (let i = last; i < samples.length; i++)
    if (samples[i].p < band) back = i + 1;
  const recovered = back < samples.length;
  const recovery_s = (Math.min(back, samples.length - 1) - last) * step_s;
  const given = samples[first].energy - samples[last].energy;
  const slopes = drumSlopes(s.set_Pa, samples[0].mass, s.volume_m3);
  return {
    s,
    run,
    first,
    last,
    lowest,
    recovered,
    recovery_s,
    fired_J: samples[last].fired_J - samples[first].fired_J,
    steam_kg: samples[last].steam_kg - samples[first].steam_kg,
    given_J: given,
    slopes,
    fall_Pa_s: pressureRate_Pa_s(
      s,
      samples[first].p,
      samples[first].mass,
      samples[first].firing,
      s.base_kg_s + s.extra_kg_s,
    ),
  };
}

const fixed = (v: number, digits = 2) => v.toFixed(digits);

export { state as boilerState };
export function drumLevel(level: number, radius: number) {
  // Height of a chord that leaves the given share of the circle below it.
  let low = -radius,
    high = radius;
  for (let i = 0; i < 30; i++) {
    const mid = (low + high) / 2,
      half = Math.acos(clamp(-mid / radius, -1, 1));
    if ((half - Math.sin(2 * half) / 2) / Math.PI < level) low = mid;
    else high = mid;
  }
  const surface = (low + high) / 2,
    reach = Math.acos(clamp(-surface / radius, -1, 1));
  return { surface, reach };
}

export const boilerStorage: Bench = {
  id: "boiler-storage",
  name: "Boiler as an energy store",
  family: "Power systems",
  question:
    "How long can the water in a boiler drum carry a steam demand the fire cannot meet?",
  summary:
    "Step the steam demand above the firing rate and watch the pressure sag as hot water flashes to steam. Try a bigger drum, more firing reserve or a slower fire, then hold the feed back during the peak.",
  source: {
    label: "Åström and Bell · Drum-boiler dynamics (Automatica, 2000)",
    url: "https://doi.org/10.1016/S0005-1098(99)00171-5",
  },
  related: "steam",
  period_s: 8,
  limits: [
    "Water and steam share one pressure and stay saturated. Shrink and swell of the level, steam bubbles under the surface and circulation in risers and downcomers are left out.",
    "Only the water and steam store heat. The drum metal, brickwork and tubes, which add to the storage of a real boiler, are left out.",
    "Steam leaves dry and saturated at the demanded mass flow, whatever the pressure, down to an assumed stop-valve floor of 1.5–2.5 bar. An engine would draw less steam as the pressure fell.",
    "Firing follows an assumed proportional pressure controller with one lag, up to the stated reserve. Feedwater arrives at an assumed 80 °C. Flue losses are outside the balance.",
  ],
  controls: [
    {
      title: "Drum",
      items: [
        control("volume", "Drum volume", 6, 2, 12, "m³", 0.5),
        control("fill", "Water at the start", 70, 40, 90, "% of volume", 5),
        control("set", "Set pressure", 12, 6, 20, "bar abs", 0.5),
      ],
    },
    {
      title: "Steam demand",
      items: [
        control("base", "Base demand", 0.35, 0.1, 0.6, "kg/s", 0.05),
        control(
          "extra",
          "Extra demand in the peak",
          0.25,
          0,
          0.6,
          "kg/s",
          0.05,
        ),
        control("peak", "Peak lasts", 240, 30, 600, "s", 10),
      ],
    },
    {
      title: "Fire and feed",
      items: [
        control("reserve", "Firing reserve above base", 30, 0, 100, "%", 5),
        control("lag", "Fire responds in", 30, 10, 120, "s", 5),
        choice("feed", "Feedwater", [
          "Follows the steam",
          "Held at base in the peak",
        ]),
      ],
    },
  ],
  solve(p) {
    const st = state(p);
    const { s, run, lowest, first, last } = st;
    const { samples } = run;
    const carried = st.given_J + st.fired_J;
    const end = samples[samples.length - 1];
    return {
      readings: [
        {
          label: "Lowest pressure",
          value: lowest.p / 1e5,
          unit: "bar",
          digits: 2,
        },
        {
          label: "Pressure given up",
          value: (s.set_Pa - lowest.p) / 1e5,
          unit: "bar",
          digits: 2,
        },
        {
          label: "Recovery after the peak",
          value: st.recovery_s,
          unit: "s",
          digits: 0,
        },
        {
          label: "Peak carried by stored energy",
          value: carried > 0 ? (100 * st.given_J) / carried : 0,
          unit: "%",
          digits: 1,
        },
        {
          label: "Stored energy given up",
          value: st.given_J / 1e6,
          unit: "MJ",
          digits: 1,
        },
        {
          label: "Fired during the peak",
          value: st.fired_J / 1e6,
          unit: "MJ",
          digits: 1,
        },
        {
          label: "Steam delivered in the peak",
          value: st.steam_kg,
          unit: "kg",
          digits: 1,
        },
        {
          label: "Pressure fall at the step",
          value: (-st.fall_Pa_s * 60) / 1e5,
          unit: "bar/min",
          digits: 3,
        },
        {
          label: "Storage at the set pressure",
          value: st.slopes.perPa / 10,
          unit: "MJ/bar",
          digits: 2,
        },
        { label: "Base firing", value: run.base / 1000, unit: "kW", digits: 0 },
        {
          label: "Greatest firing",
          value: run.most / 1000,
          unit: "kW",
          digits: 0,
        },
        {
          label: "Boiling point at the lowest pressure",
          value: lowest.T - 273.15,
          unit: "°C",
          digits: 1,
        },
        {
          label: "Water level change over the peak",
          value: 100 * (samples[last].level - samples[first].level),
          unit: "% of drum",
          digits: 2,
        },
        {
          label: "Pressure at the end of the run",
          value: end.p / 1e5,
          unit: "bar",
          digits: 2,
        },
      ],
      warning:
        lowest.p < plant.floor_Pa + plant.band_Pa
          ? "The pressure has collapsed and the stop valve can no longer deliver the demand."
          : lowest.level < 0.1
            ? "The drum is nearly dry."
            : !st.recovered
              ? "The pressure has not recovered within the run."
              : undefined,
    };
  },
  plots(p) {
    const { s, run } = state(p);
    const { samples } = run;
    const series = (
      label: string,
      y: (v: (typeof samples)[number]) => number,
    ) => ({
      label,
      points: samples.map((v) => ({ x: v.time, y: y(v) })),
    });
    return [
      {
        title: "Drum pressure",
        axis: "Time (s)",
        unit: "bar",
        lines: [
          series("Pressure", (v) => v.p / 1e5),
          series("Set point", () => s.set_Pa / 1e5),
        ],
        marker: { x: start_s + s.peak_s, label: "Peak ends" },
      },
      {
        title: "Heat to raise the steam, and where it comes from",
        axis: "Time (s)",
        unit: "kW",
        lines: [
          series("Demand", (v) => v.demand_W / 1000),
          series("Fire", (v) => v.firing / 1000),
          series("Store", (v) => (v.demand_W - v.firing) / 1000),
        ],
        marker: { x: start_s, label: "Peak starts" },
      },
      {
        title: "Pressure sag below the set point",
        axis: "Time (s)",
        unit: "bar",
        lines: [series("Sag", (v) => (s.set_Pa - v.p) / 1e5)],
        marker: { x: start_s + s.peak_s, label: "Peak ends" },
      },
    ];
  },
  draw(p, phase) {
    const { s, run } = state(p);
    const { samples } = run;
    // The loop plays the whole run once.
    const now =
      samples[Math.min(samples.length - 1, Math.floor(phase * samples.length))];
    const centre: Vec = [-36, 8],
      radius = 28;
    const { surface, reach } = drumLevel(now.level, radius);
    const fire = clamp(now.firing / (2 * run.base), 0, 1);
    const bubbles = Math.round(
      clamp((14 * now.firing) / (2 * run.base), 0, 14),
    );
    const dial: Vec = [56, 12],
      face = 19,
      scale = 1.25 * s.set_Pa;
    const needle = (pressure: number) =>
      (225 - 270 * clamp(pressure / scale)) * (Math.PI / 180);
    const peakStart = 16 + (80 * start_s) / run_s,
      peakEnd = 16 + (80 * (start_s + s.peak_s)) / run_s;
    const shapes: Shape[] = [
      // Furnace with a fire that grows with the firing rate.
      rect(-70, -56, 68, 30, { fill: "dark", stroke: "metal", width: 0.8 }),
      ...Array.from({ length: 6 }, (_, i): Shape => {
        const x = -64 + i * 11.2,
          flicker = 0.85 + 0.15 * Math.sin(2 * Math.PI * (3 * phase + i / 6));
        const height = 3 + 22 * fire * flicker;
        return polygon(
          [
            [x - 4, -55],
            [x, -55 + height],
            [x + 4, -55],
          ],
          { fill: "hot", opacity: 0.85 },
        );
      }),
      // Drum: water below the surface, steam above.
      circle(centre, radius, {
        fill: "gas",
        opacity: 0.12 + 0.2 * clamp(now.p / s.set_Pa),
      }),
      polygon(
        arcPoints(
          centre,
          radius,
          -Math.PI / 2 - reach,
          -Math.PI / 2 + reach,
          32,
        ),
        { fill: "fluid", opacity: 0.55 },
      ),
      ...Array.from({ length: bubbles }, (_, i): Shape => {
        const x = centre[0] + radius * 0.8 * Math.sin(i * 2.4),
          rise = (((phase * 6 + i * 0.37) % 1) + 1) % 1;
        const floor = centre[1] - Math.sqrt(radius ** 2 - (x - centre[0]) ** 2);
        return circle(
          [x, floor + rise * Math.max(0, centre[1] + surface - floor)],
          0.9,
          { fill: "gas", opacity: 0.8 },
        );
      }),
      circle(centre, radius, { stroke: "metal", width: 2 }),
      // Steam main out of the top, feed in at the side.
      line(
        [
          [centre[0], centre[1] + radius],
          [centre[0], 46],
          [-4, 46],
        ],
        { stroke: "metal", width: 2.2 },
      ),
      arrow([-4, 46], [-4 + 8 + 22 * clamp(now.steam / 1.2), 46], "gas"),
      text(
        [-2, 51],
        "steam " + fixed(now.steam) + " kg/s",
        "gas",
        4.5,
        "start",
      ),
      arrow([-98, 0], [-98 + 8 + 22 * clamp(now.feed / 1.2), 0], "cool"),
      text([-98, 5], "feed " + fixed(now.feed), "cool", 4.5, "start"),
      text(
        [2, -37],
        "fire " + fixed(now.firing / 1000, 0) + " kW",
        "hot",
        4.5,
        "start",
      ),
      // Pressure gauge with the set point marked.
      circle(dial, face, { fill: "dark", stroke: "metal", width: 1.2 }),
      ...Array.from({ length: 6 }, (_, i) =>
        line(
          [
            polar(face - 3, needle((i * scale) / 5), dial),
            polar(face - 0.8, needle((i * scale) / 5), dial),
          ],
          { stroke: "muted", width: 0.6 },
        ),
      ),
      line(
        [
          polar(face - 5, needle(s.set_Pa), dial),
          polar(face, needle(s.set_Pa), dial),
        ],
        { stroke: "good", width: 1.4 },
      ),
      line([dial, polar(face - 4, needle(now.p), dial)], {
        stroke: "accent",
        width: 1.4,
      }),
      circle(dial, 1.6, { fill: "accent" }),
      text(
        [dial[0], dial[1] + face + 5],
        fixed(now.p / 1e5) + " bar",
        "accent",
        6,
      ),
      text(
        [dial[0], dial[1] - face - 8],
        "boils at " + fixed(now.T - 273.15, 1) + " °C",
        "muted",
        4.5,
      ),
      // Where the frame sits in the run, with the peak marked.
      rect(16, -50, 80, 3, { fill: "dark" }),
      rect(peakStart, -50, peakEnd - peakStart, 3, {
        fill: "hot",
        opacity: 0.8,
      }),
      circle([16 + (80 * now.time) / run_s, -48.5], 2, { fill: "accent" }),
      text([56, -42], "t = " + fixed(now.time, 0) + " s", "muted", 4.5),
    ];
    return shapes;
  },
  checks(p) {
    const st = state(p);
    const { s, run, first } = st;
    const { samples } = run;
    const before = samples[first];
    const holding = holdingFiring_W(s);
    const marched = slopeAfterStep_Pa_s(s, run.atStep);
    const throughput = Math.max(run.fired_J, 1);
    // The same fill in a drum of twice the volume, stepped from rest.
    const big = { ...s, volume_m3: 2 * s.volume_m3 };
    const marchedBig = slopeAfterStep_Pa_s(big, initialState(big));
    // The drum against its boundary flows, at the end of the peak, where
    // the store is most drawn down, and again at the end of the run.
    const ends = [samples[st.last], samples[samples.length - 1]].map((v) => ({
      mass: v.mass - samples[0].mass,
      massIn: v.massIn_kg,
      energy: v.energy - samples[0].energy,
      energyIn: v.energyIn_J,
    }));
    return [
      check(
        "Boiler storage is accounted separately: the drum's mass and energy change by what crosses its boundary",
        ends.every(
          (v) =>
            Math.abs(v.mass - v.massIn) < 1e-4 * samples[0].mass &&
            Math.abs(v.energy - v.energyIn) < 1e-4 * throughput,
        ),
        `By the end of the peak the drum's energy has changed by ${fixed(ends[0].energy / 1e6, 4)} MJ against ${fixed(ends[0].energyIn / 1e6, 4)} MJ of net flow, and its mass by ${fixed(ends[0].mass, 4)} kg against ${fixed(ends[0].massIn, 4)} kg. Over the whole run: ${fixed(ends[1].energy / 1e6, 4)} against ${fixed(ends[1].energyIn / 1e6, 4)} MJ, with ${fixed(run.fired_J / 1e6, 1)} MJ fired.`,
      ),
      check(
        "At steady state the firing heat equals steam flow times the enthalpy rise from feedwater",
        near(holding, run.base, 1e-5) &&
          Math.abs(before.p - s.set_Pa) < 1e-7 * s.set_Pa,
        `Firing that holds the pressure in the integrator is ${fixed(holding / 1000, 3)} kW. ${fixed(s.base_kg_s, 2)} kg/s × ${fixed((saturated(s.set_Pa).hg - feedEnthalpy(s)) / 1000, 1)} kJ/kg = ${fixed(run.base / 1000, 3)} kW. After ${start_s} s the pressure has moved ${((before.p - s.set_Pa) / 1e5).toExponential(1)} bar.`,
      ),
      check(
        "The pressure decay rate at the demand step matches the saturated-state energy balance",
        near(marched, st.fall_Pa_s, 1e-3, 1e-2),
        `The run falls at ${fixed((-marched * 60) / 1e5, 5)} bar/min just after the step. The balance gives ${fixed((-st.fall_Pa_s * 60) / 1e5, 5)} bar/min with ${fixed(st.slopes.perPa / 10, 2)} MJ stored per bar.`,
      ),
      check(
        "A drum of twice the volume loses pressure at half the rate",
        near(marchedBig, marched / 2, 1e-4, 1e-2),
        `Just after the step a ${fixed(2 * s.volume_m3, 1)} m³ drum falls at ${fixed((-marchedBig * 60) / 1e5, 5)} bar/min against ${fixed((-marched * 60) / 1e5, 5)} bar/min for ${fixed(s.volume_m3, 1)} m³.`,
      ),
    ];
  },
};
