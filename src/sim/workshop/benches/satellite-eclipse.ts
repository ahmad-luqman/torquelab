import { clamp } from "../../common";
import { sun } from "../../space";
import {
  arcPoints,
  arrow,
  circle,
  line,
  polar,
  polygon,
  rect,
  text,
} from "../shapes";
import {
  check,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
  type Vec,
} from "../types";

// Earth's gravitational parameter and mean radius, the standard values.
export const earth = { mu: 3.986004418e14, radius_m: 6.371e6 };
// The same radiation constants as the sunlit panel in materials.ts.
const sigma = 5.670374419e-8,
  sink_K = 3;

// A circular orbit whose plane contains the Sun (beta angle zero) and a
// cylindrical shadow one Earth radius wide.
export function orbit(altitude_m: number) {
  const radius = earth.radius_m + altitude_m;
  const period_s = 2 * Math.PI * Math.sqrt(radius ** 3 / earth.mu);
  const fraction = Math.asin(earth.radius_m / radius) / Math.PI;
  return { radius, period_s, fraction, eclipse_s: fraction * period_s };
}

// Geometry only. The angle is measured around the orbit from the point
// nearest the Sun, which lies along +x.
export function shadowed(altitude_m: number, angle: number) {
  const r = earth.radius_m + altitude_m;
  return Math.cos(angle) < 0 && Math.abs(r * Math.sin(angle)) < earth.radius_m;
}

// The eclipse fraction found by bisecting the shadow edge on that geometry.
export function eclipseBySearch(altitude_m: number) {
  let lit = Math.PI / 2,
    dark = Math.PI;
  for (let i = 0; i < 60; i++) {
    const mid = (lit + dark) / 2;
    if (shadowed(altitude_m, mid)) dark = mid;
    else lit = mid;
  }
  return (Math.PI - (lit + dark) / 2) / Math.PI;
}

// Two-body motion integrated for a given time from a circular start.
// Returns how far the satellite ends from where it began.
export function propagate(altitude_m: number, seconds: number, steps = 1440) {
  const r0 = earth.radius_m + altitude_m;
  let y = [r0, 0, 0, Math.sqrt(earth.mu / r0)];
  const f = ([x, z, vx, vz]: number[]) => {
    const k = -earth.mu / Math.hypot(x, z) ** 3;
    return [vx, vz, k * x, k * z];
  };
  const add = (a: number[], b: number[], h: number) =>
    a.map((v, i) => v + h * b[i]);
  const h = seconds / steps;
  for (let i = 0; i < steps; i++) {
    const a = f(y),
      b = f(add(y, a, h / 2)),
      c = f(add(y, b, h / 2)),
      d = f(add(y, c, h));
    y = y.map((v, j) => v + (h * (a[j] + 2 * b[j] + 2 * c[j] + d[j])) / 6);
  }
  return Math.hypot(y[0] - r0, y[1]);
}

// Flat panel facing the Sun, radiating from both faces to deep space.
export const equilibrium_K = (heat_W_m2: number, emissivity: number) =>
  (heat_W_m2 / (2 * emissivity * sigma) + sink_K ** 4) ** 0.25;

// Pure cooling from both faces with no sink: 1/T³ grows linearly in time.
export const cooled_K = (
  start_K: number,
  seconds: number,
  emissivity: number,
  capacity_J_m2K: number,
) =>
  (start_K ** -3 + (6 * emissivity * sigma * seconds) / capacity_J_m2K) **
  (-1 / 3);

export type PanelSetup = {
  heat_W_m2: number; // absorbed sunlight not turned into electricity
  emissivity: number;
  capacity_J_m2K: number;
  period_s: number;
  fraction: number; // of the orbit in shadow
};

function integrate(
  T: number,
  seconds: number,
  steps: number,
  heat: number,
  c: PanelSetup,
  out?: { t: number; T: number }[],
  t0 = 0,
) {
  const k = 2 * c.emissivity * sigma;
  const rate = (x: number) =>
    (heat - k * (x ** 4 - sink_K ** 4)) / c.capacity_J_m2K;
  const h = seconds / steps;
  for (let i = 0; i < steps; i++) {
    const a = rate(T),
      b = rate(T + (h * a) / 2),
      d = rate(T + (h * b) / 2),
      e = rate(T + h * d);
    T += (h * (a + 2 * b + 2 * d + e)) / 6;
    out?.push({ t: t0 + (i + 1) * h, T });
  }
  return T;
}

// Lumped panel temperature over a periodic orbit. Time runs from the
// moment the panel leaves the shadow. Sunlit and eclipse arcs are
// integrated separately so no step straddles the shadow edge.
export function panelOrbit(c: PanelSetup) {
  const sunlit_s = (1 - c.fraction) * c.period_s,
    eclipse_s = c.fraction * c.period_s;
  // Steps short against the radiative time constant at the hottest state.
  const hot = equilibrium_K(c.heat_W_m2, c.emissivity);
  const tau = c.capacity_J_m2K / (8 * c.emissivity * sigma * hot ** 3);
  const per = (seconds: number) =>
    Math.round(clamp(Math.max(240, (4 * seconds) / tau), 240, 2400));
  let exit = hot,
    entry = hot,
    orbits = 0;
  for (; orbits < 200; orbits++) {
    entry = integrate(exit, sunlit_s, per(sunlit_s), c.heat_W_m2, c);
    const next = integrate(entry, eclipse_s, per(eclipse_s), 0, c);
    const settled = Math.abs(next - exit) < 1e-10;
    exit = next;
    if (settled) break;
  }
  const trace = [{ t: 0, T: exit }];
  integrate(exit, sunlit_s, per(sunlit_s), c.heat_W_m2, c, trace);
  const closing = integrate(
    entry,
    eclipse_s,
    per(eclipse_s),
    0,
    c,
    trace,
    sunlit_s,
  );
  return {
    trace,
    entry_K: entry, // hottest, as the shadow begins
    exit_K: exit, // coldest, as sunlight returns
    closing_K: closing,
    equilibrium_K: hot,
    tau_s: tau,
    orbits,
  };
}

export type PowerSetup = {
  array_W: number; // available from the array in sunlight
  load_W: number;
  capacity_J: number;
  oneWay: number; // charge efficiency, and again on discharge
  period_s: number;
  fraction: number;
};

// Stored energy over one orbit starting as the shadow begins. Powers are
// constant between events, so each stretch is integrated exactly.
export function batteryOrbit(c: PowerSetup, start_J?: number, steps = 720) {
  const eclipse_s = c.fraction * c.period_s;
  const surplus = c.array_W - c.load_W;
  const gain = surplus > 0 ? c.oneWay * surplus * (c.period_s - eclipse_s) : 0;
  const drain = (c.load_W * eclipse_s) / c.oneWay;
  // The stored energy that repeats orbit after orbit.
  const periodic =
    gain >= drain && c.capacity_J >= drain
      ? c.capacity_J
      : Math.min(c.capacity_J, gain);
  let E = start_J ?? periodic;
  const sum = {
    generated_J: 0, // array output actually used
    load_J: 0, // delivered to the load
    chargeLoss_J: 0,
    dischargeLoss_J: 0,
    shunted_J: 0,
    shed_J: 0,
    lowest_J: E,
    charging_s: 0,
  };
  const trace = [{ t: 0, E }];
  const stretch = (seconds: number, lit: boolean) => {
    while (seconds > 1e-12) {
      const available = lit ? c.array_W : 0;
      const direct = Math.min(available, c.load_W);
      const short = c.load_W - direct; // asked of the battery
      const spare = available - direct; // offered to the battery
      let dE = 0,
        charge = 0,
        fromCells = 0,
        served = direct;
      if (short > 0 && E > 0) {
        fromCells = short / c.oneWay;
        dE = -fromCells;
        served = c.load_W;
      } else if (short === 0 && spare > 0 && E < c.capacity_J) {
        charge = spare;
        dE = c.oneWay * spare;
      }
      let dt = seconds;
      if (dE < 0) dt = Math.min(dt, E / -dE);
      if (dE > 0) dt = Math.min(dt, (c.capacity_J - E) / dE);
      sum.generated_J += (direct + charge) * dt;
      sum.load_J += served * dt;
      sum.chargeLoss_J += (1 - c.oneWay) * charge * dt;
      sum.dischargeLoss_J += (fromCells - (served - direct)) * dt;
      sum.shunted_J += (spare - charge) * dt;
      sum.shed_J += (c.load_W - served) * dt;
      E += dE * dt;
      // Land exactly on the limit a stretch was cut short for.
      if (dE < 0 && dt < seconds) E = 0;
      if (dE > 0 && dt < seconds) E = c.capacity_J;
      if (charge > 0) sum.charging_s += dt;
      sum.lowest_J = Math.min(sum.lowest_J, E);
      seconds -= dt;
    }
  };
  const h = c.period_s / steps;
  for (let i = 0; i < steps; i++) {
    const t = i * h;
    if (t + h <= eclipse_s) stretch(h, false);
    else if (t >= eclipse_s) stretch(h, true);
    else {
      stretch(eclipse_s - t, false);
      stretch(t + h - eclipse_s, true);
    }
    trace.push({ t: t + h, E });
  }
  return {
    ...sum,
    trace,
    start_J: trace[0].E,
    end_J: E,
    periodic_J: periodic,
    drain_J: drain,
  };
}

// Linear interpolation in a time-ordered trace.
function at<K extends string>(
  rows: ({ t: number } & Record<K, number>)[],
  key: K,
  t: number,
) {
  let a = 0,
    b = rows.length - 1;
  while (b - a > 1) {
    const mid = (a + b) >> 1;
    if (rows[mid].t <= t) a = mid;
    else b = mid;
  }
  const l = rows[a],
    r = rows[b];
  const u = r.t > l.t ? clamp((t - l.t) / (r.t - l.t)) : 0;
  return l[key] + u * (r[key] - l[key]);
}

function remember<T>(build: (p: Params) => T) {
  let key = "",
    value: T;
  return (p: Params) => {
    const next = JSON.stringify(p);
    if (next !== key) {
      value = build(p);
      key = next;
    }
    return value;
  };
}

const state = remember((p: Params) => {
  const o = orbit(p.alt * 1000);
  const efficiency = p.eff / 100;
  const array_W = sun * p.area * efficiency;
  // The array always runs at its best power point. Power the bus cannot
  // use is shunted away from the panel, so the panel's heat load is fixed.
  const heat = sun * (p.absorb / 100 - efficiency);
  const panel = panelOrbit({
    heat_W_m2: heat,
    emissivity: p.emit / 100,
    capacity_J_m2K: p.mass * 1000,
    period_s: o.period_s,
    fraction: o.fraction,
  });
  const power: PowerSetup = {
    array_W,
    load_W: p.load,
    capacity_J: p.cap * 3600,
    oneWay: Math.sqrt(p.trip / 100),
    period_s: o.period_s,
    fraction: o.fraction,
  };
  const battery = batteryOrbit(power);
  // Orbit phase runs from the point nearest the Sun. The shadow is centred
  // on half an orbit later.
  const entry = 0.5 - o.fraction / 2,
    exit = 0.5 + o.fraction / 2;
  const wrap = (x: number) => ((x % 1) + 1) % 1;
  const panelAt = (phase: number) =>
    at(panel.trace, "T", wrap(phase - exit) * o.period_s);
  const chargeAt = (phase: number) =>
    at(battery.trace, "E", wrap(phase - entry) * o.period_s) / power.capacity_J;
  return {
    o,
    array_W,
    heat,
    panel,
    power,
    battery,
    entry,
    exit,
    panelAt,
    chargeAt,
  };
});

const altitudes = Array.from({ length: 69 }, (_, i) => 300 + i * 25);
const phases = Array.from({ length: 201 }, (_, i) => i / 2);
const C = (kelvin: number) => kelvin - 273.15;
const Wh = (joules: number) => joules / 3600;
const fixed = (v: number, digits = 0) => v.toFixed(digits);

export const satelliteEclipse: Bench = {
  id: "satellite-eclipse",
  name: "Satellite in eclipse",
  family: "Power systems",
  question:
    "When a satellite crosses into Earth’s shadow, how far does its solar panel cool and how deep does its battery discharge?",
  summary:
    "Follow one orbit. The panel sheds heat in minutes while the battery carries the load for the whole eclipse. Raise the orbit, thicken the panel or shrink the array and compare the two kinds of storage.",
  source: {
    label: "NASA · State-of-the-Art of Small Spacecraft Technology: Power",
    url: "https://www.nasa.gov/smallsat-institute/sst-soa/power-subsystems/",
  },
  related: "ion",
  limits: [
    "Beta angle is zero and the shadow is a cylinder, so this is the longest eclipse for the altitude. Penumbra, Earth’s oblateness and seasons are left out.",
    "The panel sees only the Sun and deep space at 3 K. Earth’s infrared and reflected sunlight are left out. Both warm a real panel in low orbit, and the infrared keeps warming it through the eclipse, so the coldest temperature here is too low.",
    "The panel is one lump facing the Sun with equal emissivity on both faces. Cell efficiency does not change with temperature, and unused power is shunted away from the panel.",
    "The battery has one fixed efficiency each way and no voltage, rate or temperature limits. The areal heat capacity and efficiencies are assumed, not taken from a spacecraft.",
  ],
  period_s: 8,
  controls: [
    {
      title: "Orbit",
      items: [control("alt", "Altitude", 500, 300, 2000, "km", 50)],
    },
    {
      title: "Solar array",
      items: [
        control("area", "Array area", 4, 1, 10, "m²", 0.5),
        control("eff", "Cell efficiency", 28, 15, 35, "%"),
        control("absorb", "Solar absorptance", 90, 50, 95, "%"),
        control("emit", "Emissivity, both faces", 85, 40, 95, "%"),
        control("mass", "Panel heat capacity", 3, 1, 20, "kJ/m²K", 0.5),
      ],
    },
    {
      title: "Load and battery",
      items: [
        control("load", "Bus load", 600, 100, 1500, "W", 50),
        control("cap", "Battery capacity", 500, 100, 2000, "Wh", 50),
        control("trip", "Round-trip efficiency", 90, 60, 100, "%"),
      ],
    },
  ],
  solve(p) {
    const { o, array_W, panel, power, battery } = state(p);
    return {
      readings: [
        {
          label: "Time in shadow",
          value: o.eclipse_s / 60,
          unit: "min",
          digits: 2,
        },
        {
          label: "Share of the orbit in shadow",
          value: 100 * o.fraction,
          unit: "%",
          digits: 2,
        },
        {
          label: "Orbit period",
          value: o.period_s / 60,
          unit: "min",
          digits: 2,
        },
        {
          label: "Panel leaving the shadow",
          value: C(panel.exit_K),
          unit: "°C",
          digits: 1,
        },
        {
          label: "Panel entering the shadow",
          value: C(panel.entry_K),
          unit: "°C",
          digits: 1,
        },
        {
          label: "Sunlit equilibrium",
          value: C(panel.equilibrium_K),
          unit: "°C",
          digits: 1,
        },
        {
          label: "Array power in sunlight",
          value: array_W,
          unit: "W",
          digits: 0,
        },
        {
          label: "Lowest state of charge",
          value: (100 * battery.lowest_J) / power.capacity_J,
          unit: "%",
          digits: 1,
        },
        {
          label: "Sunlit time spent charging",
          value: battery.charging_s / 60,
          unit: "min",
          digits: 1,
        },
        {
          label: "Array energy used per orbit",
          value: Wh(battery.generated_J),
          unit: "Wh",
          digits: 1,
        },
        {
          label: "Load energy per orbit",
          value: Wh(battery.load_J),
          unit: "Wh",
          digits: 1,
        },
        {
          label: "Battery losses per orbit",
          value: Wh(battery.chargeLoss_J + battery.dischargeLoss_J),
          unit: "Wh",
          digits: 2,
        },
        {
          label: "Surplus shunted per orbit",
          value: Wh(battery.shunted_J),
          unit: "Wh",
          digits: 1,
        },
        {
          label: "Load shed per orbit",
          value: Wh(battery.shed_J),
          unit: "Wh",
          digits: 1,
        },
      ],
      warning:
        battery.shed_J > 1e-6
          ? "The battery runs flat and the load is shed for part of the orbit"
          : undefined,
    };
  },
  plots(p) {
    const s = state(p);
    return [
      {
        title: "Panel temperature over one orbit",
        axis: "Orbit (%)",
        unit: "°C",
        lines: [
          {
            label: "Panel",
            points: phases.map((x) => ({ x, y: C(s.panelAt(x / 100)) })),
          },
          {
            label: "Sunlit limit",
            points: phases.map((x) => ({ x, y: C(s.panel.equilibrium_K) })),
          },
        ],
        marker: { x: 100 * s.entry, label: "Shadow begins" },
      },
      {
        title: "Battery state of charge over one orbit",
        axis: "Orbit (%)",
        unit: "%",
        lines: [
          {
            label: "Battery",
            points: phases.map((x) => ({ x, y: 100 * s.chargeAt(x / 100) })),
          },
        ],
        marker: { x: 100 * s.entry, label: "Shadow begins" },
      },
      {
        title: "Shadow and sunlight against altitude",
        axis: "km",
        unit: "min",
        lines: [
          {
            label: "Shadow",
            points: altitudes.map((x) => ({
              x,
              y: orbit(x * 1000).eclipse_s / 60,
            })),
          },
          {
            label: "Sunlight",
            points: altitudes.map((x) => {
              const o = orbit(x * 1000);
              return { x, y: (o.period_s - o.eclipse_s) / 60 };
            }),
          },
        ],
        marker: { x: p.alt, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const s = state(p);
    const planet: Vec = [30, -4],
      size = 21;
    const path = (size * s.o.radius) / earth.radius_m;
    // The Sun is to the left. Phase zero is the point nearest to it.
    const angle = Math.PI + 2 * Math.PI * phase;
    const craft = polar(path, angle, planet);
    const dark = phase > s.entry && phase < s.exit;
    const T = s.panelAt(phase),
      charge = s.chargeAt(phase);
    const cold = s.panel.exit_K,
      hot = Math.max(s.panel.equilibrium_K, cold + 1);
    const warmth = clamp((T - cold) / (hot - cold));
    const shapes: Shape[] = [
      // Cylindrical shadow behind the planet.
      rect(planet[0], planet[1] - size, 100 - planet[0], 2 * size, {
        fill: "dark",
        opacity: 0.9,
      }),
      line(
        [
          [planet[0], planet[1] + size],
          [100, planet[1] + size],
        ],
        { stroke: "muted", dash: true, width: 0.5 },
      ),
      line(
        [
          [planet[0], planet[1] - size],
          [100, planet[1] - size],
        ],
        { stroke: "muted", dash: true, width: 0.5 },
      ),
      ...[-30, -13, 4, 21].map((y) => arrow([-38, y], [-24, y], "force")),
      circle(planet, size, { fill: "fluid", opacity: 0.55 }),
      polygon(arcPoints(planet, size, -Math.PI / 2, Math.PI / 2, 24), {
        fill: "dark",
        opacity: 0.6,
      }),
      // Orbit, with the shadowed arc picked out.
      circle(planet, path, { stroke: "muted", width: 0.5 }),
      line(
        arcPoints(
          planet,
          path,
          Math.PI + 2 * Math.PI * s.entry,
          Math.PI + 2 * Math.PI * s.exit,
          24,
        ),
        { stroke: "cool", width: 1.4 },
      ),
      // Satellite: bus and a panel that stays face-on to the Sun.
      line(
        [
          [craft[0], craft[1] - 5],
          [craft[0], craft[1] + 5],
        ],
        { stroke: dark ? "cool" : "accent", width: 2 },
      ),
      rect(craft[0] - 1.5, craft[1] - 1.5, 3, 3, { fill: "metal" }),
      // Panel thermometer and battery gauge on the left.
      text(
        [-96, 50],
        dark ? "In shadow" : "In sunlight",
        dark ? "cool" : "force",
        6,
        "start",
      ),
      rect(-96, 26, 44, 6, { fill: "dark", stroke: "metal" }),
      rect(-96, 26, 44 * warmth, 6, {
        fill: warmth > 0.5 ? "hot" : "cool",
        opacity: 0.85,
      }),
      text([-96, 36], "panel " + fixed(C(T)) + " °C", "muted", 4.5, "start"),
      rect(-96, 6, 44, 6, { fill: "dark", stroke: "metal" }),
      rect(-96, 6, 44 * clamp(charge), 6, { fill: "good", opacity: 0.85 }),
      text(
        [-96, 16],
        "battery " + fixed(100 * charge, 1) + "%",
        "muted",
        4.5,
        "start",
      ),
      text(
        [-96, -22],
        `${fixed(s.o.eclipse_s / 60, 1)} min of shadow`,
        "cool",
        4.5,
        "start",
      ),
      text(
        [-96, -30],
        `in a ${fixed(s.o.period_s / 60, 1)} min orbit`,
        "muted",
        4.5,
        "start",
      ),
      text([-31, -40], "sunlight", "force", 4),
      text([96, -52], p.alt + " km, to scale", "muted", 4, "end"),
    ];
    // Heat leaves both faces all the time. Sunlight arrives only when lit.
    const glow = 2 + 4 * warmth;
    shapes.push(
      arrow(
        [craft[0] + 1.5, craft[1] + 4],
        [craft[0] + 1.5 + glow, craft[1] + 4],
        "hot",
      ),
      arrow(
        [craft[0] - 1.5, craft[1] - 4],
        [craft[0] - 1.5 - glow, craft[1] - 4],
        "hot",
      ),
    );
    return shapes;
  },
  checks(p) {
    const { o, panel, power, battery, heat } = state(p);
    const searched = eclipseBySearch(p.alt * 1000);
    const flows =
      battery.load_J + battery.chargeLoss_J + battery.dischargeLoss_J;
    const setup: PanelSetup = {
      heat_W_m2: heat,
      emissivity: p.emit / 100,
      capacity_J_m2K: p.mass * 1000,
      period_s: o.period_s,
      fraction: o.fraction,
    };
    // Held in steady sunlight from a cold start for forty time constants.
    const soaked = integrate(150, 40 * panel.tau_s, 4000, heat, setup);
    const closed = equilibrium_K(heat, p.emit / 100);
    const coldest = cooled_K(
      panel.entry_K,
      o.eclipse_s,
      p.emit / 100,
      p.mass * 1000,
    );
    const miss = propagate(p.alt * 1000, o.period_s);
    return [
      check(
        "The eclipse fraction matches asin(R/(R+h))/π, the battery returns to its starting charge, array energy equals load plus losses, and the sunlit equilibrium matches the radiative balance",
        near(searched, o.fraction, 1e-9) &&
          near(battery.end_J, battery.start_J, 1e-9, 1e-6) &&
          near(battery.generated_J, flows, 1e-9, 1e-6) &&
          near(soaked, closed, 1e-6),
        `Shadow edge search ${fixed(100 * searched, 4)}% against ${fixed(100 * o.fraction, 4)}%. Charge ${fixed(Wh(battery.start_J), 2)} Wh at the start and ${fixed(Wh(battery.end_J), 2)} Wh a period later. ${fixed(Wh(battery.generated_J), 2)} Wh used from the array against ${fixed(Wh(flows), 2)} Wh of load and losses. Soaked panel ${fixed(soaked, 3)} K against ${fixed(closed, 3)} K.`,
      ),
      check(
        "The panel temperature repeats from one orbit to the next",
        Math.abs(panel.closing_K - panel.exit_K) < 1e-6,
        `${fixed(panel.exit_K, 4)} K leaving the shadow and ${fixed(panel.closing_K, 4)} K one orbit later, after ${panel.orbits + 1} orbits of settling.`,
      ),
      check(
        "Cooling in shadow follows 1/T³ rising linearly with time",
        near(panel.exit_K, coldest, 1e-5),
        `Integrated ${fixed(panel.exit_K, 3)} K against ${fixed(coldest, 3)} K from the closed form over ${fixed(o.eclipse_s)} s.`,
      ),
      check(
        "The panel never exceeds its sunlit equilibrium",
        panel.entry_K <= panel.equilibrium_K + 1e-9,
        `${fixed(panel.entry_K, 2)} K entering the shadow against ${fixed(panel.equilibrium_K, 2)} K.`,
      ),
      check(
        "Array output splits into energy used and energy shunted",
        near(
          power.array_W * (o.period_s - o.eclipse_s),
          battery.generated_J + battery.shunted_J,
          1e-9,
          1e-6,
        ) &&
          near(
            power.load_W * o.period_s,
            battery.load_J + battery.shed_J,
            1e-9,
            1e-6,
          ),
        `${fixed(Wh(power.array_W * (o.period_s - o.eclipse_s)), 2)} Wh available against ${fixed(Wh(battery.generated_J), 2)} + ${fixed(Wh(battery.shunted_J), 2)} Wh. Load asked ${fixed(Wh(power.load_W * o.period_s), 2)} Wh, served ${fixed(Wh(battery.load_J), 2)} Wh.`,
      ),
      check(
        "A satellite propagated under gravity for one period returns to its start",
        miss < 1e-6 * o.radius,
        `After ${fixed(o.period_s, 1)} s of integrated two-body motion the satellite is ${fixed(miss, 3)} m from where it began on a ${fixed(o.radius / 1000)} km orbit.`,
      ),
    ];
  },
};

export { state as eclipseState };
