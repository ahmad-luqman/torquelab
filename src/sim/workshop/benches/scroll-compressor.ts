import { arrow, circle, line, polygon, shift, text } from "../shapes";
import {
  check,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
  type Vec,
} from "../types";

// Two identical involute walls. The orbiting scroll is the fixed one
// turned half a turn and carried round a small circle without rotating.
// Wall surfaces are involutes of a base circle of radius a, described by
// the involute angle φ: a point sits a·φ ± t/2 along the tangent that
// leaves the base circle at angle φ.
export type Scroll = {
  base_m: number; // base circle radius a. The wall pitch is 2π·a.
  wall_m: number; // wall thickness t
  start: number; // involute angle at which both wall surfaces begin
  end: number; // involute angle at the rim
  height_m: number; // wall height
};

const deg = Math.PI / 180;
const gamma = 1.4, // assumed, dry air with constant specific heats
  gasConstant = 287.05; // J/(kg·K), dry air
const tipStart = Math.PI / 2; // assumed involute angle of the blunt wall tip

// The orbit radius that lets a wall of thickness t roll in a gap of
// 2π·a − t: half of what is left.
export const orbitRadius = (s: Scroll) => Math.PI * s.base_m - s.wall_m;

// A point on the fixed scroll. side −1 is the inner surface, +1 the outer.
export function wallPoint(s: Scroll, phi: number, side: number): Vec {
  const along = s.base_m * phi + (side * s.wall_m) / 2;
  return [
    s.base_m * Math.cos(phi) + along * Math.sin(phi),
    s.base_m * Math.sin(phi) - along * Math.cos(phi),
  ];
}

// Centre of the orbiting scroll after the shaft has turned theta since a
// pocket sealed at the rim. Contacts sit where the orbit vector is normal
// to both walls, so they move inward as theta grows.
export function orbitCentre(s: Scroll, theta: number): Vec {
  const phi = s.end - theta;
  const rho = orbitRadius(s);
  return [rho * Math.sin(phi), -rho * Math.cos(phi)];
}

// The same point of the orbiting scroll, in fixed coordinates.
export function orbitingPoint(
  s: Scroll,
  phi: number,
  side: number,
  theta: number,
): Vec {
  const [x, y] = wallPoint(s, phi, side),
    [ox, oy] = orbitCentre(s, theta);
  return [ox - x, oy - y];
}

// A pocket stays sealed until its inner contact runs off the wall tip.
export const sealedTravel = (s: Scroll) => s.end - s.start - 3 * Math.PI;

// Outline of a sealed pocket whose outer contact is at involute angle
// contact on the fixed scroll's inner surface. The twin pocket lies
// between the fixed outer surface and the orbiting inner surface.
export function pocketOutline(
  s: Scroll,
  theta: number,
  contact: number,
  twin = false,
  segments = 120,
): Vec[] {
  const points: Vec[] = [];
  const turn = 2 * Math.PI;
  // Fixed wall from the inner contact out to the outer contact.
  const from = twin ? contact - 3 * Math.PI : contact - turn;
  for (let i = 0; i <= segments; i++)
    points.push(wallPoint(s, from + (turn * i) / segments, twin ? 1 : -1));
  // Orbiting wall back again. Its own involute angle differs by half a turn.
  const back = twin ? contact : contact - Math.PI;
  for (let i = 0; i <= segments; i++)
    points.push(
      orbitingPoint(s, back - (turn * i) / segments, twin ? -1 : 1, theta),
    );
  return points;
}

export function polygonArea(points: Vec[]) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i],
      [x2, y2] = points[(i + 1) % points.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

// Pocket volume measured from the walls themselves. Two polygon
// resolutions are extrapolated to remove the chord error.
export function measuredVolume(s: Scroll, theta: number, twin = false) {
  const area = (n: number) =>
    polygonArea(pocketOutline(s, theta, s.end - theta, twin, n));
  return (s.height_m * (4 * area(360) - area(180))) / 3;
}

// Closed form from Green's theorem on the two involutes: the area between
// contacts at φ − 2π and φ is π·ρ·a·(2φ − 3π), which falls linearly as the
// shaft turns.
export function pocketVolume(s: Scroll, theta: number) {
  return (
    s.height_m *
    Math.PI *
    orbitRadius(s) *
    s.base_m *
    (2 * (s.end - theta) - 3 * Math.PI)
  );
}

export const volumeRatio = (s: Scroll) =>
  pocketVolume(s, 0) / pocketVolume(s, sealedTravel(s));

// Steps the sealed pocket from one shaft angle to another with the first
// law for a closed ideal gas, d(ln p) = −n·d(ln V) and
// d(ln T) = −(n − 1)·d(ln V), using volumes measured from the walls.
export function stepSealed(
  s: Scroll,
  exponent: number,
  from: number,
  to: number,
  steps = 96,
) {
  let logVolume = 0;
  const h = (to - from) / steps;
  let before = measuredVolume(s, from);
  for (let i = 0; i < steps; i++) {
    const middle = measuredVolume(s, from + (i + 0.5) * h),
      after = measuredVolume(s, from + (i + 1) * h);
    // Simpson's rule for ∫ dV / V over the step.
    logVolume += ((after - before) * (1 / before + 4 / middle + 1 / after)) / 6;
    before = after;
  }
  return {
    pressureRatio: Math.exp(-exponent * logVolume),
    temperatureRatio: Math.exp(-(exponent - 1) * logVolume),
    volumeRatio: before / measuredVolume(s, from),
  };
}

export type Duty = {
  inlet_Pa: number;
  inlet_K: number;
  line_Pa: number;
  rpm: number;
};

// Two pockets seal on every turn. Each is compressed adiabatically to the
// built-in volume, takes the line pressure at constant volume when the
// port opens, and is then pushed out at line pressure.
export function performance(s: Scroll, d: Duty) {
  const sealed_m3 = pocketVolume(s, 0),
    opening_m3 = pocketVolume(s, sealedTravel(s));
  const ratio = sealed_m3 / opening_m3;
  const built_Pa = d.inlet_Pa * ratio ** gamma;
  const pockets_s = (2 * d.rpm) / 60;
  const work_J =
    (built_Pa * opening_m3 - d.inlet_Pa * sealed_m3) / (gamma - 1) +
    d.line_Pa * opening_m3 -
    d.inlet_Pa * sealed_m3;
  const lift = d.line_Pa / d.inlet_Pa;
  const adiabatic_J =
    (gamma / (gamma - 1)) *
    d.inlet_Pa *
    sealed_m3 *
    (lift ** ((gamma - 1) / gamma) - 1);
  return {
    ratio,
    sealed_m3,
    opening_m3,
    built_Pa,
    builtIsothermal_Pa: d.inlet_Pa * ratio,
    opening_K: d.inlet_K * ratio ** (gamma - 1),
    mass_kg: (d.inlet_Pa * sealed_m3) / (gasConstant * d.inlet_K),
    flow_m3_s: sealed_m3 * pockets_s,
    indicated_W: work_J * pockets_s,
    adiabatic_W: adiabatic_J * pockets_s,
    isothermal_W: d.inlet_Pa * sealed_m3 * Math.log(lift) * pockets_s,
  };
}

// Free gap between a point of the orbiting wall and the fixed inner
// surface. The point's involute coordinates about the fixed base circle
// are the tangent that passes through it and how far along that tangent
// it lies. Involutes of one base circle are parallel curves, so the
// difference in tangent length is the normal distance. offset_m is the
// wall thickness for a point on the orbiting inner surface. Points inside
// the base circle face no fixed wall and return half the free gap.
function freeGap(s: Scroll, point: Vec, offset_m: number) {
  const rho = orbitRadius(s);
  const r = Math.hypot(point[0], point[1]);
  if (r <= s.base_m) return rho;
  const phi = Math.atan2(point[1], point[0]) + Math.acos(s.base_m / r);
  const along =
    (point[0] - s.base_m * Math.cos(phi)) * Math.sin(phi) -
    (point[1] - s.base_m * Math.sin(phi)) * Math.cos(phi);
  // Wrapped to one wall pitch and centred on the middle of the free gap.
  const pitch = 2 * Math.PI * s.base_m;
  const gap = s.base_m * phi - s.wall_m / 2 - along - offset_m;
  return (
    ((((gap - rho + pitch / 2) % pitch) + pitch) % pitch) - pitch / 2 + rho
  );
}

const scrollOf = (p: Params): Scroll => ({
  base_m: p.pitch / 1000 / (2 * Math.PI),
  wall_m: p.wall / 1000,
  start: tipStart,
  end: tipStart + 2 * Math.PI * p.wraps,
  height_m: p.height / 1000,
});
const dutyOf = (p: Params): Duty => ({
  inlet_Pa: p.inlet * 1e5,
  inlet_K: p.temp + 273.15,
  line_Pa: p.line * 1e5,
  rpm: p.speed,
});

// The drawing reuses the wall outline on every frame.
let memoKey = "",
  memo:
    | { s: Scroll; d: Duty; out: ReturnType<typeof performance>; wall: Vec[] }
    | undefined;
function state(p: Params) {
  const key = [
    p.pitch,
    p.wall,
    p.wraps,
    p.height,
    p.speed,
    p.inlet,
    p.line,
    p.temp,
  ].join();
  if (key !== memoKey || !memo) {
    const s = scrollOf(p),
      d = dutyOf(p);
    const n = Math.ceil(p.wraps * 90);
    const wall: Vec[] = [];
    for (let i = 0; i <= n; i++)
      wall.push(wallPoint(s, s.start + ((s.end - s.start) * i) / n, -1));
    for (let i = n; i >= 0; i--)
      wall.push(wallPoint(s, s.start + ((s.end - s.start) * i) / n, 1));
    memoKey = key;
    memo = { s, d, out: performance(s, d), wall };
  }
  return memo;
}

export const scrollCompressor: Bench = {
  id: "scroll-compressor",
  name: "Scroll air compressor",
  family: "Turbines and compressors",
  question:
    "How does a spiral that only orbits squeeze a pocket of air, and what pressure has it reached when the port opens?",
  summary:
    "Follow a sealed pocket from the rim to the central outlet as one spiral orbits the other. Add wraps to raise the built-in volume ratio, then move the delivery pressure away from the pressure the pocket arrives with.",
  source: {
    label: "Atlas Copco · SF oil-free scroll compressors",
    url: "https://www.atlascopco.com/content/dam/atlas-copco/compressor-technique/industrial-air/documents/leaflets/air-and-gas-compressors/oil-free-scroll-compressors/sf-1-6/SF-range-EN.pdf#page=5",
  },
  period_s: 8,
  limits: [
    "The scroll dimensions are assumed, not Atlas Copco’s. No pressure, flow or power figure here is a product rating.",
    "The involutes do not describe the centre. Each wall ends in a blunt tip at an assumed involute angle of 90°, and the pocket is taken to open the moment its inner contact reaches that tip.",
    "Sealing is perfect: no leakage past the wall flanks or tips, no heat exchange with the walls and no friction. Real delivery is lower and real power higher.",
    "Air is an ideal gas with constant specific heats. The isothermal and adiabatic lines bracket a real pocket, which lies between them.",
  ],
  controls: [
    {
      title: "Scroll",
      items: [
        control("wraps", "Wall wraps", 5, 2.75, 5, "turns", 0.25),
        control("pitch", "Wall pitch", 20, 14, 30, "mm", 1),
        control("wall", "Wall thickness", 4, 2, 5, "mm", 0.5),
        control("height", "Wall height", 30, 10, 60, "mm", 5),
      ],
    },
    {
      title: "Air",
      items: [
        control("speed", "Shaft speed", 3000, 1000, 4000, "rpm", 100),
        control("line", "Delivery pressure", 8, 2, 12, "bar abs", 0.5),
        control("inlet", "Inlet pressure", 1, 0.8, 1.2, "bar abs", 0.01),
        control("temp", "Inlet temperature", 20, 0, 40, "°C", 1),
      ],
    },
  ],
  solve(p) {
    const { s, d, out } = state(p);
    const step_bar = (d.line_Pa - out.built_Pa) / 1e5;
    return {
      readings: [
        {
          label: "Built-in volume ratio",
          value: out.ratio,
          unit: ":1",
          digits: 3,
        },
        {
          label: "Pressure at port opening, adiabatic",
          value: out.built_Pa / 1e5,
          unit: "bar abs",
          digits: 2,
        },
        {
          label: "Pressure at port opening, isothermal",
          value: out.builtIsothermal_Pa / 1e5,
          unit: "bar abs",
          digits: 2,
        },
        {
          label: "Pressure step when the port opens",
          value: step_bar,
          unit: "bar",
          digits: 2,
        },
        {
          label: "Pocket volume when sealed",
          value: out.sealed_m3 * 1e6,
          unit: "cm³",
        },
        {
          label: "Pocket volume at port opening",
          value: out.opening_m3 * 1e6,
          unit: "cm³",
        },
        {
          label: "Air mass in the pocket",
          value: out.mass_kg * 1e6,
          unit: "mg",
        },
        {
          label: "Adiabatic temperature at port opening",
          value: out.opening_K - 273.15,
          unit: "°C",
          digits: 0,
        },
        {
          label: "Sealed for",
          value: sealedTravel(s) / (2 * Math.PI),
          unit: "turns",
          digits: 2,
        },
        {
          label: "Free air delivery",
          value: out.flow_m3_s * 60000,
          unit: "L/min",
          digits: 0,
        },
        {
          label: "Indicated power",
          value: out.indicated_W,
          unit: "W",
          digits: 0,
        },
        {
          label: "Ideal adiabatic power to the line",
          value: out.adiabatic_W,
          unit: "W",
          digits: 0,
        },
        {
          label: "Isothermal power to the line",
          value: out.isothermal_W,
          unit: "W",
          digits: 0,
        },
        {
          label: "Orbit radius",
          value: orbitRadius(s) * 1000,
          unit: "mm",
          digits: 2,
        },
      ],
      warning:
        step_bar > 0.5
          ? "Under-compression: line air flows back into the pocket when the port opens"
          : step_bar < -0.5
            ? "Over-compression: the pocket arrives above line pressure"
            : undefined,
    };
  },
  plots(p) {
    const { s, d, out } = state(p);
    const travel = sealedTravel(s);
    const angles = Array.from({ length: 61 }, (_, i) => (i * travel) / 60);
    const squeeze = (theta: number) => out.sealed_m3 / pocketVolume(s, theta);
    const lines_bar = Array.from({ length: 41 }, (_, i) => 2 + i * 0.25);
    const sweep = lines_bar.map((x) =>
      performance(s, { ...d, line_Pa: x * 1e5 }),
    );
    return [
      {
        title: "Pressure in the pocket since sealing",
        axis: "Shaft angle (°)",
        unit: "bar abs",
        lines: [
          {
            label: "Adiabatic",
            points: angles.map((x) => ({
              x: x / deg,
              y: (d.inlet_Pa * squeeze(x) ** gamma) / 1e5,
            })),
          },
          {
            label: "Isothermal",
            points: angles.map((x) => ({
              x: x / deg,
              y: (d.inlet_Pa * squeeze(x)) / 1e5,
            })),
          },
          {
            label: "Line",
            points: angles.map((x) => ({ x: x / deg, y: d.line_Pa / 1e5 })),
          },
        ],
      },
      {
        title: "Volume of the pocket since sealing",
        axis: "Shaft angle (°)",
        unit: "cm³",
        lines: [
          {
            label: "Pocket",
            points: angles.map((x) => ({
              x: x / deg,
              y: pocketVolume(s, x) * 1e6,
            })),
          },
        ],
      },
      {
        title: "Power against delivery pressure",
        axis: "Line (bar)",
        unit: "kW",
        lines: [
          {
            label: "Scroll",
            points: sweep.map((r, i) => ({
              x: lines_bar[i],
              y: r.indicated_W / 1000,
            })),
          },
          {
            label: "Adiabatic",
            points: sweep.map((r, i) => ({
              x: lines_bar[i],
              y: r.adiabatic_W / 1000,
            })),
          },
          {
            label: "Isothermal",
            points: sweep.map((r, i) => ({
              x: lines_bar[i],
              y: r.isothermal_W / 1000,
            })),
          },
        ],
        marker: { x: p.line, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const { s, d, out, wall } = state(p);
    const travel = sealedTravel(s);
    const turn = 2 * Math.PI;
    // One traced pocket lives for a whole number of turns, then the trace
    // starts again with the pocket that seals at the rim.
    const life = Math.floor(travel / turn + 1e-9) + 1;
    const repeats = Math.max(1, Math.round(p.speed / 2000));
    const theta = ((((phase * repeats) % 1) + 1) % 1) * life * turn;
    const sealed = theta <= travel;
    const rho = orbitRadius(s);
    const reach = Math.hypot(...wallPoint(s, s.end, 1)) + rho;
    const k = 52 / reach; // scene units per metre
    const centre: Vec = [-42, 0];
    const to = (v: Vec): Vec => [centre[0] + k * v[0], centre[1] + k * v[1]];
    const [ox, oy] = orbitCentre(s, theta);
    const squeeze = out.sealed_m3 / pocketVolume(s, Math.min(theta, travel));
    // A point in the channel, half an orbit radius inside the fixed wall.
    const channel = (phi: number): Vec => {
      const [x, y] = wallPoint(s, phi, -1);
      return [x - 0.5 * rho * Math.sin(phi), y + 0.5 * rho * Math.cos(phi)];
    };
    const shapes: Shape[] = [];
    // Every sealed pocket pair, shaded by how far it has been squeezed.
    const local = theta % turn;
    for (let j = 0; s.end - local - j * turn - 3 * Math.PI >= s.start; j++) {
      const age = local + j * turn;
      const traced = sealed && Math.abs(age - theta) < 1e-9;
      const depth =
        (out.sealed_m3 / pocketVolume(s, age) - 1) / (out.ratio - 1);
      for (const twin of [false, true])
        shapes.push(
          polygon(
            pocketOutline(s, local, s.end - age, twin, 48).map(to),
            traced && !twin
              ? { fill: "hot", opacity: 0.85 }
              : { fill: "gas", opacity: 0.2 + 0.45 * Math.min(1, depth) },
          ),
        );
    }
    shapes.push(
      polygon(wall.map(to), { fill: "metal" }),
      polygon(
        shift(
          wall.map(([x, y]): Vec => [-k * x, -k * y]),
          to([ox, oy]),
        ),
        { fill: "accent" },
      ),
      // Air enters the open channel at the fixed wall's rim.
      arrow(to(channel(s.end + 0.45)), to(channel(s.end + 0.05)), "cool"),
      // Central outlet in the fixed plate.
      circle(centre, Math.max(1.6, 0.8 * k * s.base_m), {
        fill: sealed ? "dark" : "good",
        stroke: sealed ? "muted" : "good",
        width: 0.8,
      }),
      // The shaft's eccentric carries the orbiting scroll's centre.
      circle(centre, k * rho, { stroke: "muted", width: 0.4 }),
      line([centre, to([ox, oy])], { stroke: "force", width: 1 }),
      circle(to([ox, oy]), 1, { fill: "force" }),
      text([26, 46], "Traced pocket", "hot", 5.5, "start"),
      text(
        [26, 38],
        sealed
          ? `sealed, turn ${(theta / turn).toFixed(2)} of ${(travel / turn).toFixed(2)}`
          : "open to the outlet",
        sealed ? "muted" : "good",
        4.5,
        "start",
      ),
      text(
        [26, 28],
        `volume ${(pocketVolume(s, Math.min(theta, travel)) * 1e6).toFixed(1)} cm³`,
        "muted",
        4.5,
        "start",
      ),
      text(
        [26, 21],
        sealed
          ? `adiabatic ${((d.inlet_Pa * squeeze ** gamma) / 1e5).toFixed(2)} bar`
          : `line ${(d.line_Pa / 1e5).toFixed(2)} bar`,
        "hot",
        4.5,
        "start",
      ),
      text(
        [26, 14],
        sealed
          ? `isothermal ${((d.inlet_Pa * squeeze) / 1e5).toFixed(2)} bar`
          : `arrived at ${(out.built_Pa / 1e5).toFixed(2)} bar`,
        "cool",
        4.5,
        "start",
      ),
      text([26, -4], "fixed scroll", "metal", 4.5, "start"),
      text([26, -11], "orbiting scroll", "accent", 4.5, "start"),
      text([26, -24], "rim inlet · centre outlet", "cool", 4.5, "start"),
    );
    return shapes;
  },
  checks(p) {
    const { s, d, out } = state(p);
    const travel = sealedTravel(s);
    // Mass at sealing and at port opening, stepped with the first law.
    const hot = stepSealed(s, gamma, 0, travel),
      cool = stepSealed(s, 1, 0, travel);
    const massAfter = (r: typeof hot) =>
      (r.pressureRatio * r.volumeRatio) / r.temperatureRatio;
    // The shaft angle at which the measured pocket has half its volume.
    const whole = measuredVolume(s, 0);
    let low = 0,
      high = travel;
    for (let i = 0; i < 50; i++) {
      const mid = (low + high) / 2;
      if (measuredVolume(s, mid) > whole / 2) low = mid;
      else high = mid;
    }
    const half = (low + high) / 2;
    const halved = stepSealed(s, 1, 0, half);
    let areaError = 0,
      twinError = 0,
      touch = 0,
      least = Infinity,
      most = -Infinity;
    for (let i = 0; i <= 6; i++) {
      const theta = (travel * i) / 6;
      const measured = measuredVolume(s, theta),
        closed = pocketVolume(s, theta);
      areaError = Math.max(areaError, Math.abs(measured / closed - 1));
      twinError = Math.max(
        twinError,
        Math.abs(measuredVolume(s, theta, true) / measured - 1),
      );
    }
    // Where the orbiting scroll's two surfaces sit in the gap between
    // fixed walls, at twelve shaft angles. Its innermost half turn faces
    // the open centre and is left out.
    const rho = orbitRadius(s);
    const inside = s.start + Math.PI;
    for (let i = 0; i < 12; i++) {
      const theta = (i * Math.PI) / 6;
      for (let j = 0; j <= 400; j++) {
        const phi = inside + ((s.end - inside) * j) / 400;
        const outer = freeGap(s, orbitingPoint(s, phi, 1, theta), 0),
          inner = freeGap(s, orbitingPoint(s, phi, -1, theta), s.wall_m);
        least = Math.min(least, outer, inner);
        most = Math.max(most, outer, inner);
      }
      // At the contact angles the gap closes on one side or the other.
      for (let j = 0; s.end - theta - 2 * Math.PI * j >= inside; j++) {
        const phi = s.end - theta - 2 * Math.PI * j;
        touch = Math.max(
          touch,
          Math.abs(
            freeGap(s, orbitingPoint(s, phi, -1, theta), s.wall_m) - 2 * rho,
          ),
          Math.abs(freeGap(s, orbitingPoint(s, phi - Math.PI, 1, theta), 0)),
        );
      }
    }
    // Compression work as ∫p dV over the measured volumes, by Simpson's
    // rule, against the rise in internal energy m·cv·ΔT.
    const n = 160;
    let work = 0;
    for (let i = 0; i <= n; i++) {
      const v = measuredVolume(s, (travel * i) / n);
      work +=
        d.inlet_Pa *
        (whole / v) ** gamma *
        (i === 0 || i === n ? 1 : i % 2 ? 4 : 2);
    }
    work *= (whole - measuredVolume(s, travel)) / (3 * n);
    const energy =
      (out.mass_kg * gasConstant * (out.opening_K - d.inlet_K)) / (gamma - 1);
    const matched = performance(s, { ...d, line_Pa: out.built_Pa });
    return [
      check(
        "Conserve air mass between port openings. Under an isothermal ideal-gas assumption, halving pocket volume doubles absolute pressure.",
        near(massAfter(hot), 1, 1e-7) &&
          near(massAfter(cool), 1, 1e-7) &&
          near(halved.volumeRatio, 0.5, 1e-9) &&
          near(halved.pressureRatio, 2, 1e-7),
        `Mass at port opening is ${massAfter(hot).toFixed(7)} of the sealed mass on the adiabatic path and ${massAfter(cool).toFixed(7)} on the isothermal. After ${(half / deg).toFixed(1)}° the pocket holds ${halved.volumeRatio.toFixed(4)} of its volume at ${halved.pressureRatio.toFixed(5)} times the inlet pressure.`,
      ),
      check(
        "Pocket volume measured from the walls matches the closed form and falls linearly with shaft angle",
        areaError < 1e-7,
        `Largest relative difference ${areaError.toExponential(1)} at seven angles. Sealed ${(whole * 1e6).toFixed(3)} cm³ against ${(out.sealed_m3 * 1e6).toFixed(3)} cm³.`,
      ),
      check(
        "The two pockets of a pair hold the same volume",
        twinError < 1e-7,
        `Largest relative difference ${twinError.toExponential(1)} between the pocket and its twin on the other side of the orbiting wall.`,
      ),
      check(
        "The orbiting wall touches the fixed wall without cutting into it",
        least > -1e-9 * rho &&
          most < 2 * rho * (1 + 1e-9) &&
          touch < 1e-9 * rho,
        `Across twelve shaft angles the orbiting wall keeps between ${Math.abs(least * 1e9).toFixed(3)} nm and ${(most * 1000).toFixed(4)} mm of free gap, inside the ${(2 * rho * 1000).toFixed(4)} mm available. At the contact angles the gap closes to within ${(touch * 1e9).toFixed(3)} nm.`,
      ),
      check(
        "Adiabatic compression work equals the rise in the air’s internal energy",
        near(work, energy, 1e-6),
        `${work.toFixed(4)} J from ∫p dV over the measured volumes against ${energy.toFixed(4)} J from m·cv·ΔT.`,
      ),
      check(
        "Indicated power never falls below the ideal adiabatic power, and meets it when the line is at the built-in pressure",
        out.indicated_W >= out.adiabatic_W * (1 - 1e-12) &&
          near(matched.indicated_W, matched.adiabatic_W, 1e-9),
        `Now ${out.indicated_W.toFixed(0)} W against ${out.adiabatic_W.toFixed(0)} W. At ${(out.built_Pa / 1e5).toFixed(2)} bar both are ${matched.indicated_W.toFixed(0)} W.`,
      ),
    ];
  },
};

export { state as scrollState, gamma as scrollGamma };
