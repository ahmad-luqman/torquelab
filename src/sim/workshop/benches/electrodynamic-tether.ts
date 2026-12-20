import { arcPoints, circle, line, rect, text, tracers } from "../shapes";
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

// A conducting tether hanging straight down from a satellite on a circular,
// prograde, equatorial orbit. Local axes: x along the velocity (east),
// y north, z up. The field is taken as horizontal and northward, as it is
// near the magnetic equator, and fixed in space: its rotation with the Earth
// is ignored so the energy accounts close exactly.
const mu = 3.986004418e14, // m³/s², Earth's gravitational parameter (standard)
  earthRadius_m = 6378137, // equatorial radius (WGS 84)
  day = 86400;

export type Vec3 = [number, number, number];

export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const dot = (a: Vec3, b: Vec3) =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// EMF = (v × B)·L, positive when it drives current along +L.
export const motionalEmf = (velocity: Vec3, field: Vec3, length: Vec3) =>
  dot(cross(velocity, field), length);

// F = I·L × B for a straight conductor carrying current I along +L.
export const magneticForce = (
  current_A: number,
  length: Vec3,
  field: Vec3,
): Vec3 => {
  const lb = cross(length, field);
  return [current_A * lb[0] + 0, current_A * lb[1] + 0, current_A * lb[2] + 0];
};

export type TetherSetup = {
  boost: boolean; // false: generate into a load. true: drive a set current.
  length_m: number;
  ohm_per_km: number;
  load_ohm: number; // used when generating
  supply_A: number; // used when boosting
  altitude_m: number;
  field_T: number;
  mass_kg: number;
};

const orbitalEnergy = (mass_kg: number, radius_m: number) =>
  (-mu * mass_kg) / (2 * radius_m);

export function tetherPoint(s: TetherSetup) {
  const radius_m = earthRadius_m + s.altitude_m;
  const speed = Math.sqrt(mu / radius_m);
  const velocity: Vec3 = [speed, 0, 0],
    field: Vec3 = [0, s.field_T, 0],
    length: Vec3 = [0, 0, s.length_m];
  const emf_V = motionalEmf(velocity, field, length);
  const tether_ohm = (s.ohm_per_km * s.length_m) / 1000;
  // Generating: the EMF drives current up through tether and load.
  // Boosting: a supply forces the set current down, against the EMF.
  const current_A = s.boost
    ? 0 - s.supply_A
    : emf_V / Math.max(1e-9, tether_ohm + s.load_ohm);
  const force = magneticForce(current_A, length, field);
  const orbit_W = dot(force, velocity); // rate of change of orbital energy
  const heat_W = current_A ** 2 * tether_ohm;
  const load_W = s.boost ? 0 : current_A ** 2 * s.load_ohm;
  const supply_V = s.boost ? emf_V + s.supply_A * tether_ohm : 0;
  const supply_W = supply_V * s.supply_A;
  // dE/dt = F·v with E = −μm / 2r, so dr/dt = 2r²·F·v / (μm).
  const climb_m_s = (2 * radius_m ** 2 * orbit_W) / (mu * s.mass_kg);
  return {
    radius_m,
    speed,
    velocity,
    field,
    length,
    emf_V,
    tether_ohm,
    current_A,
    force,
    track_N: force[0],
    orbit_W,
    heat_W,
    load_W,
    supply_V,
    supply_W,
    climb_m_s,
    period_s: (2 * Math.PI * radius_m) / speed,
    efficiency: s.boost
      ? supply_W > 0
        ? orbit_W / supply_W
        : 0
      : orbit_W < 0
        ? load_W / -orbit_W
        : 0,
  };
}

// Altitude over time, stepping the circular orbit through its slow spiral.
// The field at the tether follows a dipole's 1/r³ from its starting value.
// The spiral stops at 200 km, where air drag takes over, and at 2,000 km.
export function altitudeHistory(s: TetherSetup, days: number, samples: number) {
  const start = earthRadius_m + s.altitude_m;
  const step = 600; // s
  const perSample = Math.round((days * day) / (samples - 1) / step);
  let radius = start;
  const history: { day: number; altitude_km: number }[] = [];
  for (let i = 0; i < samples; i++) {
    history.push({
      day: (i * perSample * step) / day,
      altitude_km: (radius - earthRadius_m) / 1000,
    });
    for (let k = 0; k < perSample; k++) {
      const now = tetherPoint({
        ...s,
        altitude_m: radius - earthRadius_m,
        field_T: s.field_T * (start / radius) ** 3,
      });
      radius = Math.min(
        earthRadius_m + 2e6,
        Math.max(earthRadius_m + 2e5, radius + now.climb_m_s * step),
      );
    }
  }
  return history;
}

const setupOf = (p: Params): TetherSetup => ({
  boost: p.mode === 1,
  length_m: p.length * 1000,
  ohm_per_km: p.ohm,
  load_ohm: p.load,
  supply_A: p.amps,
  altitude_m: p.alt * 1000,
  field_T: p.field * 1e-6,
  mass_kg: p.mass,
});

const kW = (x: number) => (x / 1000).toFixed(2) + " kW";

export const electrodynamicTether: Bench = {
  id: "electrodynamic-tether",
  name: "Electrodynamic tether",
  family: "Propulsion",
  question:
    "How can a long wire let a satellite trade orbital height for electricity, and electricity for height?",
  summary:
    "Generate power into a load and watch the orbit sink. Then switch to boosting, push current the other way and watch it climb.",
  source: {
    label:
      "NASA · Study of Plasma Motor Generator (PMG) tether system for orbit reboost",
    url: "https://ntrs.nasa.gov/api/citations/19880003119/downloads/19880003119.pdf#page=8",
  },
  limits: [
    "The circuit closes through the ionosphere at no cost. Real plasma contactors add a voltage drop of their own and limit the current the plasma can carry.",
    "The field is a setting: horizontal, northward and fixed in space. A real field varies around the orbit and turns with the Earth, which shifts the EMF by several percent in low orbit.",
    "The tether hangs straight down. Its swinging under the magnetic force, its mass and air drag are left out.",
    "The orbit stays circular and equatorial while it slowly spirals. The ten-day plot scales the field as 1/r³ and stops at 200 km.",
  ],
  controls: [
    {
      title: "Circuit",
      items: [
        choice("mode", "Tether use", ["Generate", "Boost"]),
        control("load", "Load resistance", 400, 0, 2000, "Ω", 10),
        control("amps", "Supplied current", 2, 0, 10, "A", 0.1),
      ],
    },
    {
      title: "Tether",
      items: [
        control("length", "Length", 10, 1, 20, "km", 0.5),
        control("ohm", "Resistance", 10, 2, 50, "Ω/km"),
      ],
    },
    {
      title: "Orbit",
      items: [
        control("alt", "Altitude", 400, 300, 1000, "km", 10),
        control("field", "Field at the tether", 25, 15, 35, "µT", 0.5),
        control("mass", "Satellite mass", 20000, 1000, 100000, "kg", 1000),
      ],
    },
  ],
  solve(p) {
    const s = setupOf(p);
    const t = tetherPoint(s);
    const history = altitudeHistory(s, 10, 41);
    const reentry = history.find((h) => h.altitude_km <= 200.001);
    return {
      readings: [
        { label: "Motional EMF", value: t.emf_V, unit: "V", digits: 0 },
        {
          label: "Current, up the tether",
          value: t.current_A,
          unit: "A",
          digits: 3,
        },
        {
          label: "Force along the orbit",
          value: t.track_N,
          unit: "N",
          digits: 3,
        },
        {
          label: "Orbital energy rate",
          value: t.orbit_W,
          unit: "W",
          digits: 0,
        },
        { label: "Power to the load", value: t.load_W, unit: "W", digits: 0 },
        {
          label: "Power from the supply",
          value: t.supply_W,
          unit: "W",
          digits: 0,
        },
        { label: "Supply voltage", value: t.supply_V, unit: "V", digits: 0 },
        { label: "Tether heating", value: t.heat_W, unit: "W", digits: 0 },
        {
          label: "Useful share of the power",
          value: 100 * t.efficiency,
          unit: "%",
          digits: 1,
        },
        {
          label: "Altitude change",
          value: (t.climb_m_s * day) / 1000,
          unit: "km/day",
          digits: 2,
        },
        { label: "Orbital speed", value: t.speed, unit: "m/s", digits: 0 },
        {
          label: "Orbital period",
          value: t.period_s / 60,
          unit: "min",
          digits: 2,
        },
        {
          label: "Tether resistance",
          value: t.tether_ohm,
          unit: "Ω",
          digits: 0,
        },
      ],
      warning: reentry
        ? `At this rate the orbit sinks to 200 km within ${reentry.day.toFixed(1)} days.`
        : undefined,
    };
  },
  plots(p) {
    const s = setupOf(p);
    const loads = Array.from({ length: 81 }, (_, i) => i * 25);
    const generating = loads.map((x) =>
      tetherPoint({ ...s, boost: false, load_ohm: x }),
    );
    const currents = Array.from({ length: 51 }, (_, i) => i / 5);
    const boosting = currents.map((x) =>
      tetherPoint({ ...s, boost: true, supply_A: x }),
    );
    const history = altitudeHistory(s, 10, 41);
    return [
      {
        title: "Generating: power against load",
        axis: "Load (Ω)",
        unit: "kW",
        lines: [
          {
            label: "Load",
            points: generating.map((t, i) => ({
              x: loads[i],
              y: t.load_W / 1000,
            })),
          },
          {
            label: "Heat",
            points: generating.map((t, i) => ({
              x: loads[i],
              y: t.heat_W / 1000,
            })),
          },
          {
            label: "Orbit",
            points: generating.map((t, i) => ({
              x: loads[i],
              y: -t.orbit_W / 1000,
            })),
          },
        ],
        marker: { x: p.load, label: "Now" },
      },
      {
        title: "Boosting: power against current",
        axis: "Current (A)",
        unit: "kW",
        lines: [
          {
            label: "Supply",
            points: boosting.map((t, i) => ({
              x: currents[i],
              y: t.supply_W / 1000,
            })),
          },
          {
            label: "Heat",
            points: boosting.map((t, i) => ({
              x: currents[i],
              y: t.heat_W / 1000,
            })),
          },
          {
            label: "Orbit",
            points: boosting.map((t, i) => ({
              x: currents[i],
              y: t.orbit_W / 1000,
            })),
          },
        ],
        marker: { x: p.amps, label: "Now" },
      },
      {
        title: "Altitude over ten days",
        axis: "Time (days)",
        unit: "km",
        lines: [
          {
            label: "Altitude",
            points: history.map((h) => ({ x: h.day, y: h.altitude_km })),
          },
        ],
      },
    ];
  },
  draw(p, phase) {
    const s = setupOf(p);
    const t = tetherPoint(s);
    const top: Vec = [0, 30];
    const reach = 14 + 2.6 * p.length; // 1 km to 20 km
    const bottom: Vec = [0, top[1] - reach];
    const mid: Vec = [0, top[1] - reach / 2];
    const ground = arcPoints([0, -330], 282, 1.22, 1.92, 30);
    const flowing = Math.abs(t.current_A) > 1e-9;
    const up = t.current_A > 0;
    const wire: Vec[] = up ? [bottom, top] : [top, bottom];
    const push = Math.max(-22, Math.min(22, 18 * t.track_N));
    const shapes: Shape[] = [
      // The Earth below, with marks sliding back as the satellite flies on.
      line(ground, { stroke: "cool", width: 2, opacity: 0.7 }),
      ...tracers(ground, 7, phase, "cool", 0.9),
      // Field lines run north, into the page.
      ...[-80, -48, -16, 16, 48, 80].flatMap((x) =>
        [24, -12, -36].flatMap((y) => [
          line(
            [
              [x - 1.6, y - 1.6],
              [x + 1.6, y + 1.6],
            ],
            { stroke: "field", width: 0.7, opacity: 0.6 },
          ),
          line(
            [
              [x - 1.6, y + 1.6],
              [x + 1.6, y - 1.6],
            ],
            { stroke: "field", width: 0.7, opacity: 0.6 },
          ),
        ]),
      ),
      // Return path through the ionosphere.
      line([top, [26, top[1]], [26, bottom[1]], bottom], {
        stroke: "muted",
        dash: true,
        opacity: 0.7,
      }),
      // Tether, satellite with its panels, and the end contactor.
      line([top, bottom], { stroke: "metal", width: 1.4 }),
      rect(top[0] - 18, top[1] + 1.5, 12, 4, { fill: "cool", opacity: 0.8 }),
      rect(top[0] + 6, top[1] + 1.5, 12, 4, { fill: "cool", opacity: 0.8 }),
      rect(top[0] - 6, top[1] - 1, 12, 9, { fill: "dark", stroke: "metal" }),
      circle(bottom, 2.4, { fill: "metal" }),
      // Orbital velocity.
      {
        type: "arrow",
        from: [top[0] + 22, top[1] + 4],
        to: [top[0] + 46, top[1] + 4],
        tone: "good",
      },
      text(
        [top[0] + 48, top[1] + 2.5],
        (t.speed / 1000).toFixed(2) + " km/s",
        "good",
        4.5,
        "start",
      ),
      // Magnetic force on the wire.
      { type: "arrow", from: mid, to: [mid[0] + push, mid[1]], tone: "force" },
      text(
        [-30, 11],
        !flowing
          ? "no current, no force"
          : `${t.track_N > 0 ? "thrust" : "drag"} ${Math.abs(t.track_N).toFixed(2)} N`,
        "force",
        4.5,
        "end",
      ),
      text(
        [-30, 3],
        flowing
          ? `${Math.abs(t.current_A).toFixed(2)} A ${up ? "up" : "down"} the tether`
          : "open circuit",
        "accent",
        4.5,
        "end",
      ),
      text([30, 11], `EMF ${t.emf_V.toFixed(0)} V`, "muted", 4.5, "start"),
      text([30, 3], "return through the plasma", "muted", 4, "start"),
      text(
        [-94, 38],
        `× field ${p.field} µT, into the page`,
        "field",
        4.5,
        "start",
      ),
      text(
        [0, 51],
        !flowing
          ? "Open circuit: the EMF is there, but the orbit holds"
          : s.boost
            ? `${kW(t.supply_W)} from the supply lifts the orbit ${((t.climb_m_s * day) / 1000).toFixed(1)} km a day`
            : `${kW(t.load_W)} to the load lowers the orbit ${((-t.climb_m_s * day) / 1000).toFixed(1)} km a day`,
        "force",
        5.2,
      ),
    ];
    if (flowing)
      shapes.push(
        ...tracers(
          wire,
          5,
          phase * Math.max(1, Math.round(Math.abs(t.current_A))),
          "accent",
          1.3,
        ),
      );
    return shapes;
  },
  checks(p) {
    const s = setupOf(p);
    const t = tetherPoint(s);
    // The survey's case: this tether and field, with 2 A one way, the other
    // way and switched off.
    const one = magneticForce(2, t.length, t.field),
      other = magneticForce(-2, t.length, t.field),
      none = magneticForce(0, t.length, t.field);
    const scalar = t.speed * s.field_T * s.length_m;
    const electrical = s.boost ? t.supply_W - t.heat_W : -(t.load_W + t.heat_W);
    // The time the spiral takes to move one metre, against the orbital
    // energy −μm/2r at both ends of it.
    const span_s = t.climb_m_s !== 0 ? 1 / Math.abs(t.climb_m_s) : 1;
    const gained =
      orbitalEnergy(s.mass_kg, t.radius_m + t.climb_m_s * span_s) -
      orbitalEnergy(s.mass_kg, t.radius_m);
    // Matched load: the most a generator of this EMF and resistance can
    // deliver is EMF² / 4R, at a load equal to the tether's own resistance.
    const matched = tetherPoint({ ...s, boost: false, load_ohm: t.tether_ohm }),
      lighter = tetherPoint({
        ...s,
        boost: false,
        load_ohm: 0.9 * t.tether_ohm,
      }),
      heavier = tetherPoint({
        ...s,
        boost: false,
        load_ohm: 1.1 * t.tether_ohm,
      });
    const ceiling = t.emf_V ** 2 / (4 * t.tether_ohm);
    return [
      check(
        "At fixed orientation and magnetic field, zero current gives zero magnetic force. Reverse current and the force reverses",
        none.every((c) => c === 0) &&
          // Current the way the EMF drives it must take energy from the orbit.
          t.emf_V > 0 &&
          dot(one, t.velocity) < 0 &&
          one.every((c, i) => c === -other[i]),
        `Along the orbit: ${one[0].toFixed(4)} N at 2 A up the tether, ${other[0].toFixed(4)} N at 2 A down and ${none[0].toFixed(4)} N with the circuit open.`,
      ),
      check(
        "The motional EMF (v × B)·L equals v·B·L for a vertical tether in a horizontal field across the orbit",
        near(t.emf_V, scalar, 1e-12),
        `${t.emf_V.toFixed(3)} V from the vectors against ${t.speed.toFixed(1)} m/s × ${p.field} µT × ${p.length} km = ${scalar.toFixed(3)} V.`,
      ),
      check(
        s.boost
          ? "The supply pays for the orbital energy gained plus the heat in the tether"
          : "Electrical power generated equals the rate of orbital energy lost, less resistive loss",
        near(t.orbit_W, electrical, 1e-9, 1e-9),
        s.boost
          ? `F·v puts ${t.orbit_W.toFixed(2)} W into the orbit. Supply ${t.supply_W.toFixed(2)} W less ${t.heat_W.toFixed(2)} W of heat is ${electrical.toFixed(2)} W.`
          : `F·v takes ${(-t.orbit_W).toFixed(2)} W out of the orbit. Load ${t.load_W.toFixed(2)} W plus ${t.heat_W.toFixed(2)} W of heat is ${(-electrical).toFixed(2)} W.`,
      ),
      check(
        "The altitude rate accounts for the orbital energy the tether adds or removes",
        near(gained, t.orbit_W * span_s, 1e-6, 1e-6),
        t.climb_m_s === 0
          ? "No current, so the radius and the orbital energy both stay put."
          : `The radius changes 1 m in ${span_s.toFixed(1)} s. Over that time −μm/2r changes ${gained.toFixed(1)} J and F·v supplies ${(t.orbit_W * span_s).toFixed(1)} J.`,
      ),
      check(
        "When generating, a load matched to the tether’s resistance draws the most power, EMF² / 4R",
        near(matched.load_W, ceiling, 1e-9) &&
          lighter.load_W < matched.load_W &&
          heavier.load_W < matched.load_W,
        `${matched.load_W.toFixed(1)} W at ${t.tether_ohm.toFixed(0)} Ω against ${ceiling.toFixed(1)} W. Ten percent either side gives ${lighter.load_W.toFixed(1)} and ${heavier.load_W.toFixed(1)} W.`,
      ),
    ];
  },
};

export { setupOf as tetherSetup };
