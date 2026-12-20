import { arrow, circle, line, polar, polygon, sector, text } from "../shapes";
import {
  check,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
  type Tone,
  type Vec,
} from "../types";

// A single-row radial. Cylinder 1 points up and carries the master rod.
// The other four pistons hang on link rods from knuckle pins set in the
// master rod's big end. Cylinders are numbered in the direction of
// rotation and the crank angle is measured from cylinder 1.
export type Radial = {
  throw_m: number; // crank radius
  rod_m: number; // master rod, crank pin to piston pin
  knuckle_m: number; // crank pin to each knuckle pin
};

export const count = 5;
const pitch = (2 * Math.PI) / count,
  deg = Math.PI / 180;
const axisAngle = (k: number) => Math.PI / 2 + k * pitch;
// Assumed design rule: with no crank throw every piston pin would sit at
// the same radius. Real engines trim each knuckle pin's radius and angle.
const linkLength = (e: Radial) => e.rod_m - e.knuckle_m;

const cross = (a: Vec, b: Vec) => a[0] * b[1] - a[1] * b[0];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1];

// Closed-form position of the crank pin, the knuckle pins and each piston
// pin's distance from the crank centre.
export function pose(e: Radial, theta: number) {
  const pin = polar(e.throw_m, Math.PI / 2 + theta);
  const reach = e.rod_m * e.rod_m - pin[0] * pin[0];
  const master_m = pin[1] + Math.sqrt(Math.max(0, reach));
  // Direction of the master rod, from crank pin to piston pin.
  const lean = Math.atan2(master_m - pin[1], -pin[0]);
  const link = linkLength(e);
  const knuckles: Vec[] = [pin],
    radius_m = [master_m];
  let assembled = reach > 0;
  for (let k = 1; k < count; k++) {
    const knuckle = polar(e.knuckle_m, lean + k * pitch, pin);
    const axis = polar(1, axisAngle(k));
    const across = cross(axis, knuckle);
    const gap = link * link - across * across;
    assembled &&= gap > 0;
    knuckles.push(knuckle);
    radius_m.push(dot(axis, knuckle) + Math.sqrt(Math.max(0, gap)));
  }
  return { pin, lean, knuckles, radius_m, assembled };
}

// Each piston's change of radius per radian of crank, from differentiating
// the rod constraints. It never differences two positions.
export function pistonRates(e: Radial, theta: number) {
  const s = pose(e, theta);
  const pinRate: Vec = [
    -e.throw_m * Math.cos(theta),
    -e.throw_m * Math.sin(theta),
  ];
  const rise = s.radius_m[0] - s.pin[1];
  if (rise <= 0) return Array.from({ length: count }, () => 0);
  const masterRate = pinRate[1] - (s.pin[0] * pinRate[0]) / rise;
  // The master rod turns as its piston end stays on the cylinder axis.
  const rod: Vec = [-s.pin[0], rise];
  const spin =
    cross(rod, [-pinRate[0], masterRate - pinRate[1]]) / (e.rod_m * e.rod_m);
  const rates = [masterRate];
  for (let k = 1; k < count; k++) {
    const arm: Vec = [s.knuckles[k][0] - s.pin[0], s.knuckles[k][1] - s.pin[1]];
    const knuckleRate: Vec = [
      pinRate[0] - spin * arm[1],
      pinRate[1] + spin * arm[0],
    ];
    const axis = polar(1, axisAngle(k));
    const link: Vec = [
      s.radius_m[k] * axis[0] - s.knuckles[k][0],
      s.radius_m[k] * axis[1] - s.knuckles[k][1],
    ];
    const along = dot(link, axis);
    rates.push(along > 0 ? dot(link, knuckleRate) / along : 0);
  }
  return rates;
}

// The same piston radii from Newton's method on the two vector loops,
// without the closed-form projections.
export function poseByLoop(e: Radial, theta: number) {
  const pin = polar(e.throw_m, Math.PI / 2 + theta);
  const solve = (
    from: Vec,
    length: number,
    axis: Vec,
    start: [number, number],
  ) => {
    // from + length·u(angle) = radius·axis, for the rod angle and radius.
    let [angle, radius] = start;
    for (let i = 0; i < 30; i++) {
      const fx = from[0] + length * Math.cos(angle) - radius * axis[0],
        fy = from[1] + length * Math.sin(angle) - radius * axis[1];
      const a = -length * Math.sin(angle),
        b = -axis[0],
        c = length * Math.cos(angle),
        d = -axis[1];
      const det = a * d - b * c;
      if (Math.abs(det) < 1e-300) break;
      const stepAngle = (b * fy - d * fx) / det,
        stepRadius = (c * fx - a * fy) / det;
      angle += stepAngle;
      radius += stepRadius;
      if (Math.abs(stepAngle) + Math.abs(stepRadius) < 1e-16) break;
    }
    return [angle, radius];
  };
  const [lean, master_m] = solve(pin, e.rod_m, [0, 1], [Math.PI / 2, e.rod_m]);
  const radius_m = [master_m];
  for (let k = 1; k < count; k++)
    radius_m.push(
      solve(
        polar(e.knuckle_m, lean + k * pitch, pin),
        linkLength(e),
        polar(1, axisAngle(k)),
        [axisAngle(k), e.rod_m],
      )[1],
    );
  return { lean, radius_m };
}

// Dead centres of cylinder k from zeros of its velocity. Top dead centre
// lies near the crank angle at which the pin passes the cylinder's axis.
export function deadCentres(e: Radial, k: number) {
  const find = (about: number, top: boolean) => {
    let best = about,
      extreme = -Infinity;
    for (let i = -60; i < 60; i++) {
      const value = (top ? 1 : -1) * pose(e, about + i * deg).radius_m[k];
      if (value > extreme) [extreme, best] = [value, about + i * deg];
    }
    let from = best - deg,
      to = best + deg;
    for (let i = 0; i < 60; i++) {
      const mid = (from + to) / 2;
      if (pistonRates(e, mid)[k] > 0 === top) from = mid;
      else to = mid;
    }
    const angle = (from + to) / 2;
    return { angle, radius_m: pose(e, angle).radius_m[k] };
  };
  const top = find(k * pitch, true),
    bottom = find(k * pitch + Math.PI, false);
  return {
    top,
    bottom,
    stroke_m: top.radius_m - bottom.radius_m,
    // How far past its own axis the crank is at top dead centre.
    late: top.angle - k * pitch,
  };
}

// Stroke of cylinder k by golden-section search on the Newton solution.
export function strokeByLoop(e: Radial, k: number) {
  const extreme = (about: number, top: boolean) => {
    const f = (t: number) => (top ? -1 : 1) * poseByLoop(e, t).radius_m[k];
    let best = about;
    for (let i = -60; i < 60; i++)
      if (f(about + i * deg) < f(best)) best = about + i * deg;
    const ratio = (Math.sqrt(5) - 1) / 2;
    let from = best - deg,
      to = best + deg;
    for (let i = 0; i < 80; i++) {
      const a = to - ratio * (to - from),
        b = from + ratio * (to - from);
      if (f(a) < f(b)) to = b;
      else from = a;
    }
    return poseByLoop(e, (from + to) / 2).radius_m[k];
  };
  return extreme(k * pitch, true) - extreme(k * pitch + Math.PI, false);
}

// Four-stroke timing: a cylinder fires on every second pass of the crank,
// so the odd-numbered cylinders fire on one turn and the even on the next.
export const firingAngle = (k: number) => k * pitch + (k % 2 ? 2 * Math.PI : 0);
export const firingOrder = () =>
  Array.from({ length: count }, (_, k) => k)
    .sort((a, b) => firingAngle(a) - firingAngle(b))
    .map((k) => k + 1);

// Primary inertia force of piston k on the crankcase when every rod is
// treated as a plain rod on the crank pin: m·r·ω²·cos(θ − axis) along the
// cylinder.
export function primaryForce(
  e: Radial,
  mass_kg: number,
  omega: number,
  theta: number,
): Vec {
  let x = 0,
    y = 0;
  for (let k = 0; k < count; k++) {
    const size =
      mass_kg * e.throw_m * omega * omega * Math.cos(theta - k * pitch);
    x += size * Math.cos(axisAngle(k));
    y += size * Math.sin(axisAngle(k));
  }
  return [x, y];
}

// Inertia force of the five pistons with the true rod geometry. The
// acceleration is a central difference of the loop velocity.
export function exactForce(
  e: Radial,
  mass_kg: number,
  omega: number,
  theta: number,
): Vec {
  const step = 1e-4;
  const ahead = pistonRates(e, theta + step),
    behind = pistonRates(e, theta - step);
  let x = 0,
    y = 0;
  for (let k = 0; k < count; k++) {
    const size =
      (-mass_kg * omega * omega * (ahead[k] - behind[k])) / (2 * step);
    x += size * Math.cos(axisAngle(k));
    y += size * Math.sin(axisAngle(k));
  }
  return [x, y];
}

// Assumed piston proportions, as fractions of the bore. They set the
// drawing and the warning about neighbouring skirts.
const crownRatio = 0.3, // piston pin to crown
  skirtRatio = 0.25; // piston pin to the bottom of the skirt

const engineOf = (p: Params): Radial => ({
  throw_m: p.throw / 1000,
  rod_m: p.rod / 1000,
  knuckle_m: p.knuckle / 1000,
});

function analyse(p: Params) {
  const e = engineOf(p);
  const centres = Array.from({ length: count }, (_, k) => deadCentres(e, k));
  const omega = (p.speed * Math.PI) / 30;
  const area_m2 = (Math.PI / 4) * (p.bore / 1000) ** 2;
  // Every head sits at the radius that gives the master cylinder its
  // compression ratio.
  const head_m = e.throw_m + e.rod_m + (2 * e.throw_m) / (p.cr - 1);
  const ratios = centres.map((c) =>
    head_m > c.top.radius_m
      ? (head_m - c.bottom.radius_m) / (head_m - c.top.radius_m)
      : 0,
  );
  const balance = 2.5 * p.mass * e.throw_m; // counterweight mass × radius
  let residual = 0,
    assembled = true;
  for (let i = 0; i < 180; i++) {
    const t = i * 2 * deg;
    const f = exactForce(e, p.mass, omega, t);
    const pin = polar(balance * omega * omega, Math.PI / 2 + t);
    residual = Math.max(residual, Math.hypot(f[0] - pin[0], f[1] - pin[1]));
    assembled &&= pose(e, t).assembled;
  }
  return {
    e,
    centres,
    omega,
    area_m2,
    head_m,
    ratios,
    balance,
    residual,
    assembled,
    primary_N: balance * omega * omega,
    strike: centres.some((c) => c.top.radius_m >= head_m),
    // Neighbouring skirts meet where the gap between cylinder axes closes.
    crowded: centres.some(
      (c) =>
        (c.bottom.radius_m - skirtRatio * (p.bore / 1000)) *
          Math.tan(pitch / 2) <
        p.bore / 2000,
    ),
  };
}

// The drawing asks for the same analysis on every frame.
let memoKey = "",
  memo: ReturnType<typeof analyse> | undefined;
function state(p: Params) {
  const key = [p.throw, p.rod, p.knuckle, p.bore, p.cr, p.speed, p.mass].join();
  if (key !== memoKey || !memo) [memoKey, memo] = [key, analyse(p)];
  return memo;
}

const strokeTones: Tone[] = ["hot", "muted", "cool", "gas"];

export const radialEngine: Bench = {
  id: "radial-engine",
  name: "Five-cylinder radial",
  family: "Heat engines and cycles",
  question:
    "Why do four pistons of a radial engine travel a little differently from the one on the master rod?",
  summary:
    "Watch the master rod rock and carry the four knuckle pins with it. Move the knuckle pins out from the crank pin and compare each piston’s stroke and top dead centre with the master’s.",
  source: {
    label:
      "FAA · Aviation Maintenance Technician Handbook–Powerplant, chapter 1",
    url: "https://www.faa.gov/sites/faa.gov/files/03_amtp_ch1.pdf#page=9",
  },
  period_s: 6,
  limits: [
    "Every knuckle pin sits at the same radius and at its cylinder’s angle, and every link rod has the same length. Real master rods trim these to even out the strokes and timing.",
    "Only piston mass is counted. The rods, crank pin and big end add rotating and reciprocating mass that a real counterweight must also cover.",
    "The 2.5·m·r·ω² result treats every rod as a plain rod on the crank pin. The reading for real rods shows what that leaves uncancelled.",
    "All cylinder heads sit at one radius, so the compression ratios differ slightly. Gas forces, friction and valve timing are left out.",
  ],
  controls: [
    {
      title: "Rods",
      items: [
        control("throw", "Crank throw", 45, 30, 50, "mm", 1),
        control("rod", "Master rod length", 160, 150, 220, "mm", 5),
        control("knuckle", "Knuckle pin radius", 30, 0, 40, "mm", 1),
      ],
    },
    {
      title: "Engine",
      items: [
        control("bore", "Bore", 100, 70, 110, "mm", 5),
        control("cr", "Master compression ratio", 6.5, 5, 9, ":1", 0.1),
        control("speed", "Crank speed", 1800, 500, 3000, "rpm", 50),
        control("mass", "Piston mass", 0.8, 0.3, 2, "kg", 0.05),
      ],
    },
  ],
  solve(p) {
    const a = state(p);
    const { centres } = a;
    const mm = 1000;
    const total = centres.reduce((sum, c) => sum + c.stroke_m, 0);
    return {
      readings: [
        {
          label: "Stroke gained by cylinders 2 and 5",
          value: (centres[1].stroke_m - centres[0].stroke_m) * mm,
          unit: "mm",
          digits: 3,
        },
        {
          label: "Stroke gained by cylinders 3 and 4",
          value: (centres[2].stroke_m - centres[0].stroke_m) * mm,
          unit: "mm",
          digits: 3,
        },
        {
          label: "Master stroke",
          value: centres[0].stroke_m * mm,
          unit: "mm",
          digits: 2,
        },
        {
          label: "Cylinder 2 top dead centre is late by",
          value: centres[1].late / deg,
          unit: "°",
          digits: 2,
        },
        {
          label: "Cylinder 3 top dead centre is late by",
          value: centres[2].late / deg,
          unit: "°",
          digits: 2,
        },
        {
          label: "Compression ratio, cylinders 2 and 5",
          value: a.ratios[1],
          unit: ":1",
          digits: 2,
        },
        {
          label: "Compression ratio, cylinders 3 and 4",
          value: a.ratios[2],
          unit: ":1",
          digits: 2,
        },
        {
          label: "Displacement",
          value: total * a.area_m2 * 1e6,
          unit: "cm³",
          digits: 0,
        },
        {
          label: "Firing interval",
          value: (2 * pitch) / deg,
          unit: "°",
          digits: 0,
        },
        {
          label: "Primary inertia force",
          value: a.primary_N,
          unit: "N",
          digits: 0,
        },
        {
          label: "Counterweight mass × radius",
          value: a.balance * 1000,
          unit: "kg·mm",
          digits: 1,
        },
        {
          label: "Shaking force left with real rods",
          value: a.residual,
          unit: "N",
          digits: 0,
        },
        {
          label: "Mean piston speed",
          value: (centres[0].stroke_m * p.speed) / 30,
          unit: "m/s",
          digits: 2,
        },
      ],
      warning: !a.assembled
        ? "A link rod cannot reach its cylinder at this setting"
        : a.strike
          ? "An articulated piston would hit its head"
          : a.crowded
            ? "Neighbouring piston skirts would touch at the bottom of the stroke"
            : undefined,
    };
  },
  plots(p) {
    const a = state(p);
    const { e } = a;
    const angles = Array.from({ length: 121 }, (_, i) => i * 3);
    // Each piston against the master, both timed from their own axis.
    const lead = (k: number, x: number) =>
      (pose(e, x * deg + k * pitch).radius_m[k] -
        pose(e, x * deg).radius_m[0]) *
      1000;
    const size = (v: Vec) => Math.hypot(v[0], v[1]);
    const cycle = Array.from({ length: 121 }, (_, i) => i * 6);
    return [
      {
        title: "Articulated piston minus master, each timed from its own axis",
        axis: "Crank (°)",
        unit: "mm",
        lines: [1, 2, 3, 4].map((k) => ({
          label: "No. " + (k + 1),
          points: angles.map((x) => ({ x, y: lead(k, x) })),
        })),
      },
      {
        title: "Inertia force on the crankcase",
        axis: "Crank (°)",
        unit: "N",
        lines: [
          {
            label: "Primary",
            points: angles.map((x) => ({
              x,
              y: size(primaryForce(e, p.mass, a.omega, x * deg)),
            })),
          },
          {
            label: "Real rods",
            points: angles.map((x) => ({
              x,
              y: size(exactForce(e, p.mass, a.omega, x * deg)),
            })),
          },
          {
            label: "Balanced",
            points: angles.map((x) => {
              const f = exactForce(e, p.mass, a.omega, x * deg);
              const pin = polar(a.primary_N, Math.PI / 2 + x * deg);
              return { x, y: Math.hypot(f[0] - pin[0], f[1] - pin[1]) };
            }),
          },
        ],
      },
      {
        title: "Travel below the master’s top dead centre, cylinders 1 to 3",
        axis: "Crank (°)",
        unit: "mm",
        lines: [0, 1, 2].map((k) => ({
          label: "No. " + (k + 1),
          points: cycle.map((x) => ({
            x,
            y: (pose(e, x * deg).radius_m[k] - e.throw_m - e.rod_m) * 1000,
          })),
        })),
      },
    ];
  },
  draw(p, phase) {
    const a = state(p);
    const { e } = a;
    // Two crank turns make one four-stroke cycle.
    const turns = 2 * Math.max(1, Math.round(p.speed / 1500));
    const theta = 2 * Math.PI * turns * phase;
    const s = pose(e, theta);
    const crown = crownRatio * (p.bore / 1000),
      skirt = skirtRatio * (p.bore / 1000),
      half = p.bore / 2000;
    const top = a.head_m + crown;
    const k = 48 / top; // scene units per metre
    const centre: Vec = [-34, -4];
    const to = ([x, y]: Vec): Vec => [centre[0] + k * x, centre[1] + k * y];
    // A point at a radius along cylinder n and a distance across it.
    const inBore = (n: number, radius: number, side: number): Vec => {
      const [ax, ay] = polar(1, axisAngle(n));
      return to([radius * ax - side * ay, radius * ay + side * ax]);
    };
    // Liners stop where neighbouring cylinders would meet.
    const foot = Math.max(
      e.rod_m - e.throw_m - skirt,
      (half + 0.004) / Math.tan(pitch / 2),
    );
    // Cylinder numbers sit just outside each head.
    const label = (n: number): Vec => {
      const [x, y] = inBore(n, top, 0);
      const [ax, ay] = polar(1, axisAngle(n));
      return [x + 4.5 * ax, y + 4.5 * ay - 1.7];
    };
    const cycleAngle = (n: number) =>
      (((theta - firingAngle(n)) / Math.PI) % 4) + 4;
    const shapes: Shape[] = [];
    let firing = 0;
    for (let n = 0; n < count; n++) {
      const stroke = Math.floor(cycleAngle(n) + 1e-9) % 4;
      if (cycleAngle(n) % 4 < cycleAngle(firing) % 4) firing = n;
      const r = s.radius_m[n];
      shapes.push(
        polygon(
          [
            inBore(n, r + crown, -half),
            inBore(n, r + crown, half),
            inBore(n, top, half),
            inBore(n, top, -half),
          ],
          { fill: strokeTones[stroke], opacity: stroke === 0 ? 0.55 : 0.35 },
        ),
        line(
          [
            inBore(n, foot, -half),
            inBore(n, top, -half),
            inBore(n, top, half),
            inBore(n, foot, half),
          ],
          { width: 1.4 },
        ),
        polygon(
          [
            inBore(n, r + crown, -half),
            inBore(n, r + crown, half),
            inBore(n, r - skirt, half),
            inBore(n, r - skirt, -half),
          ],
          { fill: "metal" },
        ),
        text(label(n), String(n + 1), stroke === 0 ? "hot" : "muted", 5),
      );
    }
    const web = k * e.throw_m;
    const pin = to(s.pin);
    shapes.push(
      // Crank web with its counterweight opposite the pin.
      sector(
        centre,
        0,
        web + 7,
        theta - Math.PI / 2 - 0.9,
        theta - Math.PI / 2 + 0.9,
        { fill: "dark", stroke: "good", width: 0.8 },
      ),
      line([centre, pin], { stroke: "dark", width: 5 }),
      // Master rod: big end, knuckle pins and the shank to piston 1.
      circle(pin, k * e.knuckle_m + 2.2, {
        fill: "accent",
        opacity: 0.5,
        stroke: "accent",
      }),
      line([pin, inBore(0, s.radius_m[0], 0)], {
        stroke: "accent",
        width: 2.8,
      }),
      ...[1, 2, 3, 4].flatMap((n) => [
        line([to(s.knuckles[n]), inBore(n, s.radius_m[n], 0)], { width: 1.8 }),
        circle(to(s.knuckles[n]), 1.1, {
          fill: "dark",
          stroke: "metal",
          width: 0.5,
        }),
      ]),
      ...Array.from({ length: count }, (_, n) =>
        circle(inBore(n, s.radius_m[n], 0), 1.2, {
          fill: "dark",
          stroke: "metal",
          width: 0.5,
        }),
      ),
      circle(pin, 1.6, { fill: "metal" }),
      circle(centre, 1.8, { fill: "metal" }),
    );
    // The pistons' primary force turns with the crank pin. The
    // counterweight pulls the other way.
    const length = 6 + 14 * Math.sqrt(Math.min(1, a.primary_N / 30000));
    const outward = polar(1, Math.PI / 2 + theta);
    shapes.push(
      arrow(
        pin,
        [pin[0] + length * outward[0], pin[1] + length * outward[1]],
        "force",
      ),
      arrow(
        [
          centre[0] - (web + 7) * outward[0],
          centre[1] - (web + 7) * outward[1],
        ],
        [
          centre[0] - (web + 7 + length) * outward[0],
          centre[1] - (web + 7 + length) * outward[1],
        ],
        "good",
      ),
      text([30, 44], "Firing order 1-3-5-2-4", "muted", 4.5, "start"),
      text(
        [30, 36],
        `Last to fire: cylinder ${firing + 1}`,
        "hot",
        4.5,
        "start",
      ),
      text(
        [30, 22],
        `pistons push ${(a.primary_N / 1000).toFixed(2)} kN`,
        "force",
        4.5,
        "start",
      ),
    );
    return shapes;
  },
  checks(p) {
    const a = state(p);
    const { e, centres } = a;
    // Firing angles from the cylinder axes, then from each piston's true
    // top dead centre.
    const byAxis = Array.from({ length: count }, (_, n) => firingAngle(n)).sort(
      (x, y) => x - y,
    );
    const trueAngle = (n: number) =>
      centres[n].top.angle + (n % 2 ? 2 * Math.PI : 0);
    const byMotion = Array.from({ length: count }, (_, n) => n).sort(
      (x, y) => trueAngle(x) - trueAngle(y),
    );
    const gaps = (angles: number[]) =>
      angles.map(
        (v, i) =>
          ((i + 1 < count ? angles[i + 1] : angles[0] + 4 * Math.PI) - v) / deg,
      );
    const axisGaps = gaps(byAxis),
      motionGaps = gaps(byMotion.map(trueAngle));
    const loop = Array.from({ length: count }, (_, n) => strokeByLoop(e, n));
    const gain = (n: number) =>
      (centres[n].stroke_m - centres[0].stroke_m) * 1000;
    const loopGain = (n: number) => (loop[n] - loop[0]) * 1000;
    let sumError = 0,
      rateError = 0,
      rateScale = 0,
      rigid = 0;
    const closed = a.primary_N;
    const step = 1e-5;
    for (let i = 0; i < 24; i++) {
      const t = i * 15 * deg + 0.1;
      const f = primaryForce(e, p.mass, a.omega, t);
      const pin = polar(closed, Math.PI / 2 + t);
      sumError = Math.max(sumError, Math.hypot(f[0] - pin[0], f[1] - pin[1]));
      const rates = pistonRates(e, t),
        ahead = pose(e, t + step).radius_m,
        behind = pose(e, t - step).radius_m,
        here = pose(e, t);
      for (let n = 0; n < count; n++) {
        rateError = Math.max(
          rateError,
          Math.abs(rates[n] - (ahead[n] - behind[n]) / (2 * step)),
        );
        rateScale = Math.max(rateScale, Math.abs(rates[n]));
        if (n === 0) continue;
        // Rod lengths re-measured from the solved joints.
        const [ax, ay] = polar(here.radius_m[n], axisAngle(n));
        rigid = Math.max(
          rigid,
          Math.abs(
            Math.hypot(ax - here.knuckles[n][0], ay - here.knuckles[n][1]) -
              linkLength(e),
          ),
          Math.abs(
            Math.hypot(
              here.knuckles[n][0] - here.pin[0],
              here.knuckles[n][1] - here.pin[1],
            ) - e.knuckle_m,
          ),
        );
      }
      rigid = Math.max(
        rigid,
        Math.abs(
          Math.hypot(here.pin[0], here.radius_m[0] - here.pin[1]) - e.rod_m,
        ),
      );
    }
    const list = (values: number[], digits: number) =>
      values.map((v) => v.toFixed(digits)).join(", ");
    return [
      check(
        "Firing order 1-3-5-2-4 puts 144° of crank between power strokes",
        firingOrder().join("-") === "1-3-5-2-4" &&
          axisGaps.every((v) => near(v, 144, 1e-12)) &&
          byMotion.map((n) => n + 1).join("-") === "1-3-5-2-4",
        `Cylinder axes give ${list(axisGaps, 0)}°. True top dead centres come in the same order at ${list(motionGaps, 2)}°, a total of ${motionGaps.reduce((sum, v) => sum + v, 0).toFixed(2)}°.`,
      ),
      check(
        "Articulated strokes differ from the master’s by the same amount from two solutions of the rod loops",
        [1, 2, 3, 4].every((n) => near(centres[n].stroke_m, loop[n], 1e-9)) &&
          near(centres[0].stroke_m, 2 * e.throw_m, 1e-12),
        `Closed form with velocity zeros: ${list([1, 2, 3, 4].map(gain), 4)} mm for cylinders 2 to 5. Newton’s method with a search on position: ${list([1, 2, 3, 4].map(loopGain), 4)} mm. Master stroke ${(centres[0].stroke_m * 1000).toFixed(3)} mm is twice the throw.`,
      ),
      check(
        "Mirror-image cylinders match: 2 with 5 and 3 with 4",
        near(centres[1].stroke_m, centres[4].stroke_m, 1e-9) &&
          near(centres[2].stroke_m, centres[3].stroke_m, 1e-9) &&
          near(centres[1].late, -centres[4].late, 1e-7, 1e-10) &&
          near(centres[2].late, -centres[3].late, 1e-7, 1e-10),
        `Top dead centre is late by ${list(
          centres.map((c) => c.late / deg),
          3,
        )}° for cylinders 1 to 5.`,
      ),
      check(
        "The five primary inertia forces add to one vector of 2.5·m·r·ω² that turns with the crank pin, so a counterweight cancels it",
        sumError < 1e-9 * Math.max(closed, 1),
        `Vector sum at 24 crank angles stays within ${sumError.toExponential(1)} N of ${closed.toFixed(1)} N along the crank pin. A counterweight of ${(a.balance * 1000).toFixed(1)} kg·mm opposite the pin leaves that difference.`,
      ),
      check(
        "Piston velocity from the differentiated rod loops matches a finite difference of position",
        rateError < 1e-7 * Math.max(rateScale, e.throw_m),
        `Largest difference ${(rateError * 1e9).toFixed(3)} nm per radian over five pistons at 24 angles. The largest velocity is ${(rateScale * 1000).toFixed(2)} mm per radian.`,
      ),
      check(
        "Every rod keeps its length and every knuckle pin its radius",
        rigid < 1e-12,
        `Master rod, four link rods and four knuckle radii stay within ${(rigid * 1e9).toFixed(3)} nm at 24 crank angles.`,
      ),
    ];
  },
};

export { state as radialState };
