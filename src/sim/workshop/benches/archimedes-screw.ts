import { clamp, rad, rpmRad } from "../../common";
import { arrow, line, polygon, text } from "../shapes";
import {
  check,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
  type Vec,
} from "../types";

// Pocket geometry of a blade screw, after J. F. Hall, "Archimedes' Screw:
// Moment Arm and Pocket Volume", Caltech Civil Engineering Report 2024-02
// (the bench's source). Blades are thin helicoids between a shaft and a
// closed casing. Friction and leakage are neglected, as in the report.
const rho = 1000,
  g = 9.80665;

export type ScrewSetup = {
  outer_m: number; // casing radius
  inner_m: number; // shaft radius
  pitch_m: number; // advance of one blade per turn
  blades: number;
  slope_rad: number; // axis above horizontal
  length_m: number; // bladed length along the axis
  rpm: number;
  level: number; // water level, 0 at the pocket bottom to 1 at the spill point
};

// Elevation of the lower blade at radius r and angle θ around the axis,
// with θ = 0 at the bottom of the casing (the report's Equation 9).
const bladeHeight = (s: ScrewSetup, r: number, theta: number) =>
  -r * Math.cos(theta) * Math.cos(s.slope_rad) +
  ((s.pitch_m * theta) / (2 * Math.PI)) * Math.sin(s.slope_rad);

// Sideways offset of the water's weight from the axis (Equation 5). It
// depends only on pitch and slope.
export const momentArm = (s: ScrewSetup) =>
  (s.pitch_m / (2 * Math.PI)) * Math.tan(s.slope_rad);

// Water first escapes over the crest of the blade's inner edge
// (Equations 11 and 12). When the shaft is thinner than the moment arm the
// crest sits out in the channel at that radius instead (Section 3). No
// pocket forms once the moment arm reaches the casing.
export function spillPoint(s: ScrewSetup) {
  const arm = momentArm(s);
  const radius = Math.max(s.inner_m, arm);
  const theta = -Math.PI + Math.asin(Math.min(1, arm / radius));
  return {
    radius,
    theta,
    height: bladeHeight(s, radius, theta),
    pocket: arm < s.outer_m,
  };
}

// Lowest point of the pocket, against the casing (Equations 13 and 14).
export function pocketBottom(s: ScrewSetup) {
  const theta = -Math.asin(Math.min(1, momentArm(s) / s.outer_m));
  return { theta, height: bladeHeight(s, s.outer_m, theta) };
}

export const surfaceHeight = (s: ScrewSetup, level = s.level) => {
  const low = pocketBottom(s).height;
  return low + clamp(level) * (spillPoint(s).height - low);
};

function root(f: (x: number) => number, from: number, to: number) {
  // f(from) and f(to) bracket zero.
  const rising = f(to) >= f(from);
  let a = from,
    b = to;
  for (let i = 0; i < 40; i++) {
    const mid = (a + b) / 2;
    if (f(mid) > 0 === rising) b = mid;
    else a = mid;
  }
  return (a + b) / 2;
}

// Where the blade at radius r dips below elevation z, as a span of θ.
function wetSpan(s: ScrewSetup, r: number, z: number) {
  const arm = momentArm(s);
  if (r <= arm) return undefined;
  const lowest = -Math.asin(arm / r);
  const depth = (theta: number) => bladeHeight(s, r, theta) - z;
  if (depth(lowest) >= 0) return undefined;
  const crest = Math.asin(arm / r);
  return [
    root(depth, -Math.PI + crest, lowest),
    root(depth, lowest, Math.PI + crest),
  ] as const;
}

// One ring of radius r: ∫ depth dθ and ∫ depth sin θ dθ in closed form,
// where depth is water measured along the axis above the lower blade. The
// blade above caps the depth at pitch / blades.
function ring(s: ScrewSetup, r: number, surface: number) {
  const sin = Math.sin(s.slope_rad),
    cos = Math.cos(s.slope_rad);
  const gap = s.pitch_m / s.blades;
  const wet = wetSpan(s, r, surface);
  if (!wet) return { depth: 0, moment: 0 };
  if (sin < 1e-9)
    // Level screw: every wet column fills the whole gap between blades.
    return {
      depth: gap * (wet[1] - wet[0]),
      moment: gap * (Math.cos(wet[0]) - Math.cos(wet[1])),
    };
  const k = (s.pitch_m * sin) / (2 * Math.PI);
  // ∫ (z − blade height) dθ and the same weighted by sin θ.
  const plain = (z: number, [a, b]: readonly [number, number]) =>
    z * (b - a) +
    r * cos * (Math.sin(b) - Math.sin(a)) -
    (k * (b * b - a * a)) / 2;
  const weighted = (z: number, [a, b]: readonly [number, number]) =>
    z * (Math.cos(a) - Math.cos(b)) +
    (r * cos * (Math.sin(b) ** 2 - Math.sin(a) ** 2)) / 2 -
    k * (Math.sin(b) - b * Math.cos(b) - Math.sin(a) + a * Math.cos(a));
  let depth = plain(surface, wet),
    moment = weighted(surface, wet);
  // Remove what would lie above the upper blade.
  const cap = surface - gap * sin;
  const capped = wetSpan(s, r, cap);
  if (capped) {
    depth -= plain(cap, capped);
    moment -= weighted(cap, capped);
  }
  return { depth: depth / sin, moment: moment / sin };
}

// Volume of water in one pocket, in m³, and its first moment about the
// vertical plane through the axis, in m⁴ (negative: the water sits to one
// side). Simpson's rule across the radius.
export function pocket(s: ScrewSetup, level = s.level) {
  const spill = spillPoint(s);
  if (!spill.pocket || !(s.outer_m > spill.radius))
    return { volume: 0, moment: 0, surface: spill.height };
  const surface = surfaceHeight(s, level);
  // Substituting r = spill radius + span × t² removes the square-root
  // behaviour of the wet span next to the spill point.
  const n = 48,
    span = s.outer_m - spill.radius;
  let volume = 0,
    moment = 0;
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const r = spill.radius + span * t * t;
    const weight = ((i === n ? 1 : i % 2 ? 4 : 2) / (3 * n)) * 2 * span * t;
    const strip = ring(s, r, surface);
    volume += weight * r * strip.depth;
    moment += weight * r * r * strip.moment;
  }
  return { volume, moment, surface };
}

// The same volume by brute force: thin columns parallel to the axis,
// each filled from the lower blade to the water surface or the upper
// blade, and none beyond the spill point (the report's Equations 15–17).
export function pocketByColumns(s: ScrewSetup, level = s.level) {
  const spill = spillPoint(s);
  if (!spill.pocket) return 0;
  const surface = surfaceHeight(s, level);
  const sin = Math.sin(s.slope_rad),
    gap = s.pitch_m / s.blades;
  const nr = 96,
    nt = 960;
  let sum = 0;
  for (let i = 0; i < nr; i++) {
    const r = s.inner_m + ((i + 0.5) * (s.outer_m - s.inner_m)) / nr;
    for (let j = 0; j < nt; j++) {
      const theta = spill.theta + ((j + 0.5) * 2 * Math.PI) / nt;
      const under = surface - bladeHeight(s, r, theta);
      if (under <= 0) continue;
      sum += r * (sin < 1e-9 ? gap : Math.min(gap, under / sin));
    }
  }
  return (sum * (s.outer_m - s.inner_m) * 2 * Math.PI) / (nr * nt);
}

export function screwPoint(s: ScrewSetup) {
  const water = pocket(s);
  const full = s.level >= 1 ? water : pocket(s, 1);
  const perTurn = s.blades * water.volume; // m³ delivered each turn
  const flow = (perTurn * s.rpm) / 60;
  const lift_m = s.length_m * Math.sin(s.slope_rad);
  // Every pocket on the screw leans on the blades with the same arm.
  const pockets = (s.blades * s.length_m) / s.pitch_m;
  const torque_Nm =
    rho * g * Math.cos(s.slope_rad) * Math.abs(water.moment) * pockets;
  return {
    pocket_m3: water.volume,
    filling: full.volume > 0 ? water.volume / full.volume : 0,
    perTurn,
    flow,
    lift_m,
    torque_Nm,
    shaft_W: torque_Nm * s.rpm * rpmRad,
    lifting_W: rho * g * flow * lift_m,
    workPerTurn_J: 2 * Math.PI * torque_Nm,
    arm_m: water.volume > 0 ? Math.abs(water.moment) / water.volume : 0,
    carried_kg: rho * water.volume * pockets,
    // Share of one pitch of casing that holds water.
    ratio: perTurn / (Math.PI * s.outer_m ** 2 * s.pitch_m),
    steep: !spillPoint(s).pocket,
  };
}

const setupOf = (p: Params): ScrewSetup => ({
  outer_m: p.diameter / 2,
  inner_m: (p.diameter / 2) * (p.shaft / 100),
  pitch_m: p.pitch * p.diameter,
  blades: p.blades,
  slope_rad: p.slope * rad,
  length_m: p.length,
  rpm: p.speed,
  level: p.level / 100,
});

// The example from Rorres (2000) that the report recomputes on page 13.
const published: ScrewSetup = {
  outer_m: 2,
  inner_m: 1,
  pitch_m: 2 * Math.PI,
  blades: 8,
  slope_rad: Math.atan(0.75),
  length_m: 1,
  rpm: 0,
  level: 1,
};
export const publishedRatio = () =>
  pocket(published).volume /
  ((Math.PI * published.outer_m ** 2 * published.pitch_m) / published.blades);

export const archimedesScrew: Bench = {
  id: "archimedes-screw",
  name: "Archimedes screw",
  family: "Pumps",
  question:
    "How much water can a tilted screw carry in each pocket, and what does lifting it cost per turn?",
  summary:
    "Tip the screw and watch the level water surface between successive blades shrink the pockets. Then compare the work of one turn with the water it raises.",
  source: {
    label: "Caltech · Archimedes’ Screw: Moment Arm and Pocket Volume",
    url: "https://authors.library.caltech.edu/records/y9skc-3z683",
  },
  limits: [
    "Blades are thin helicoids in a closed casing. Leakage through the gap at the casing, friction and blade thickness are left out, so a real screw delivers less and needs more torque.",
    "The pocket is filled to a chosen still-water level. How full the pockets get depends on the intake and on speed, which this bench does not predict. At high speed the water no longer sits still in its pocket.",
    "The drawing is the section through the axis. Most of each pocket lies to one side of that plane, which is why the water's weight turns the screw backwards.",
  ],
  controls: [
    {
      title: "Duty",
      items: [
        control("slope", "Slope of the axis", 30, 0, 60, "°", 1),
        control("speed", "Speed", 40, 0, 80, "rpm", 1),
        control("level", "Water level in each pocket", 100, 10, 100, "%", 5),
      ],
    },
    {
      title: "Screw",
      items: [
        control("diameter", "Casing diameter", 1, 0.6, 1.6, "m", 0.1),
        control("shaft", "Shaft diameter ÷ casing", 50, 30, 70, "%", 5),
        control("pitch", "Pitch ÷ casing diameter", 1, 0.6, 2, "", 0.1),
        control("blades", "Blades", 3, 1, 4, "", 1),
        control("length", "Bladed length", 5, 3, 8, "m", 0.5),
      ],
    },
  ],
  solve(p) {
    const r = screwPoint(setupOf(p));
    return {
      readings: [
        { label: "Delivery", value: r.flow * 1000, unit: "L/s", digits: 1 },
        { label: "Lift", value: r.lift_m, unit: "m", digits: 2 },
        {
          label: "Water in one pocket",
          value: r.pocket_m3 * 1000,
          unit: "L",
          digits: 1,
        },
        {
          label: "Pocket filling",
          value: r.filling * 100,
          unit: "% of full",
          digits: 1,
        },
        {
          label: "Delivered per turn",
          value: r.perTurn * 1000,
          unit: "L",
          digits: 1,
        },
        {
          label: "Casing volume carrying water",
          value: r.ratio * 100,
          unit: "%",
          digits: 1,
        },
        { label: "Shaft torque", value: r.torque_Nm, unit: "N·m", digits: 0 },
        {
          label: "Work per turn",
          value: r.workPerTurn_J / 1000,
          unit: "kJ",
          digits: 2,
        },
        {
          label: "Ideal shaft power",
          value: r.shaft_W / 1000,
          unit: "kW",
          digits: 2,
        },
        {
          label: "Moment arm of the water",
          value: r.arm_m * 1000,
          unit: "mm",
          digits: 1,
        },
        {
          label: "Water on the screw",
          value: r.carried_kg,
          unit: "kg",
          digits: 0,
        },
      ],
      warning: r.steep
        ? "Too steep for this pitch. No pocket forms and the water runs back down."
        : p.slope === 0
          ? "Level screw. Water moves along but is not lifted."
          : p.speed === 0
            ? "Screw at rest, holding its water."
            : undefined,
    };
  },
  plots(p) {
    const setup = setupOf(p);
    const slopes = Array.from({ length: 61 }, (_, i) => i * 1.25);
    const levels = Array.from({ length: 46 }, (_, i) => 10 + i * 2);
    const sweep = slopes.map((x) => {
      const full = screwPoint({ ...setup, slope_rad: x * rad, level: 1 });
      return {
        x,
        full,
        now:
          setup.level >= 1
            ? full
            : screwPoint({ ...setup, slope_rad: x * rad }),
      };
    });
    return [
      {
        title: "Water in one pocket against slope",
        axis: "Slope (°)",
        unit: "L",
        lines: [
          {
            label: "Full",
            points: sweep.map((r) => ({ x: r.x, y: r.full.pocket_m3 * 1000 })),
          },
          {
            label: "At this level",
            points: sweep.map((r) => ({ x: r.x, y: r.now.pocket_m3 * 1000 })),
          },
        ],
        marker: { x: p.slope, label: "Now" },
      },
      {
        title: "Ideal shaft power against slope",
        axis: "Slope (°)",
        unit: "kW",
        lines: [
          {
            label: "Full",
            points: sweep.map((r) => ({ x: r.x, y: r.full.shaft_W / 1000 })),
          },
          {
            label: "At this level",
            points: sweep.map((r) => ({ x: r.x, y: r.now.shaft_W / 1000 })),
          },
        ],
        marker: { x: p.slope, label: "Now" },
      },
      {
        title: "Water in one pocket against its level",
        axis: "Water level (% of spill level)",
        unit: "L",
        lines: [
          {
            label: "Pocket",
            points: levels.map((x) => ({
              x,
              y: pocket(setup, x / 100).volume * 1000,
            })),
          },
        ],
        marker: { x: p.level, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const s = setupOf(p);
    const r = screwPoint(s);
    const sin = Math.sin(s.slope_rad),
      cos = Math.cos(s.slope_rad);
    const gap = s.pitch_m / s.blades;
    const surface = surfaceHeight(s);
    const wet = !r.steep && r.pocket_m3 > 0;
    // Outline of the water resting on a blade, in the section through the
    // axis: [distance up the axis from the blade, radius], in metres. The
    // surface is level, so it is a straight line in this plane.
    const depthAt = (radius: number) =>
      sin < 1e-9 ? gap : Math.min(gap, (surface + radius * cos) / sin);
    const top = clamp(-surface / cos, s.inner_m, s.outer_m);
    const capped = (gap * sin - surface) / cos;
    const water: Vec[] =
      !wet || top >= s.outer_m
        ? []
        : [
            [0, top],
            [0, s.outer_m],
            [depthAt(s.outer_m), s.outer_m],
            ...(capped > top && capped < s.outer_m
              ? [[gap, capped] as Vec]
              : []),
            [depthAt(top), top],
          ];

    // Left: the whole screw at true proportions, fitted to its panel.
    const scale = Math.min(
      112 / (s.length_m * cos + 2 * s.outer_m * sin),
      84 / (s.length_m * sin + 2 * s.outer_m * cos),
    );
    const length = s.length_m * scale,
      outer = s.outer_m * scale,
      inner = s.inner_m * scale;
    // Axis coordinates: u up the slope from the lower end, v across it.
    const foot: Vec = [-40 - (length * cos) / 2, -8 - (length * sin) / 2];
    const at = (u: number, v: number): Vec => [
      foot[0] + u * cos - v * sin,
      foot[1] + u * sin + v * cos,
    ];
    const turns = p.speed > 0 ? Math.max(1, Math.round(p.speed / 20)) : 0;
    const shift = (((phase * turns * s.blades) % 1) + 1) % 1; // in blade gaps
    const low = at(0, -outer)[1],
      high = at(length, -outer)[1],
      edge = 32;
    const shapes: Shape[] = [
      // Lower pool and upper channel.
      polygon(
        [
          [-100, -60],
          [at(0, outer)[0] + 12, -60],
          [at(0, outer)[0] + 12, low + outer * 0.9],
          [-100, low + outer * 0.9],
        ],
        { fill: "fluid", opacity: 0.25 },
      ),
      polygon(
        [
          [at(length, -outer)[0], high - 1],
          [edge, high - 1],
          [edge, high + 4],
          [at(length, -outer)[0], high + 4],
        ],
        { fill: "fluid", opacity: 0.25 },
      ),
      line(
        [
          [at(length, -outer)[0], high - 1],
          [edge, high - 1],
        ],
        { stroke: "metal", width: 1.2 },
      ),
      polygon(
        [at(0, -outer), at(length, -outer), at(length, outer), at(0, outer)],
        { fill: "dark", stroke: "metal", width: 1 },
      ),
    ];
    const blades: Shape[] = [];
    for (let i = -1; (i + shift) * gap * scale < length; i++) {
      const u = (i + shift) * gap * scale;
      if (u >= 0 && water.length)
        shapes.push(
          polygon(
            water.map(([along, radius]) =>
              at(Math.min(length, u + along * scale), -radius * scale),
            ),
            { fill: "fluid", opacity: 0.85 },
          ),
        );
      if (u >= 0)
        blades.push(
          line([at(u, -outer), at(u, -inner)], {
            stroke: "accent",
            width: 1.1,
          }),
        );
      const over = u + (s.pitch_m * scale) / 2;
      if (over >= 0 && over <= length)
        blades.push(
          line([at(over, inner), at(over, outer)], {
            stroke: "accent",
            width: 1.1,
          }),
        );
    }
    shapes.push(
      ...blades,
      polygon(
        [
          at(-3, -inner),
          at(length + 3, -inner),
          at(length + 3, inner),
          at(-3, inner),
        ],
        { fill: "metal" },
      ),
      // Lift between the two ends.
      line(
        [
          [edge, low],
          [edge, high - 1],
        ],
        { stroke: "muted", dash: true, width: 0.6 },
      ),
      line(
        [
          [at(0, -outer)[0], low],
          [edge, low],
        ],
        { stroke: "muted", dash: true, width: 0.4 },
      ),
      text(
        [edge - 2, low + 3],
        r.lift_m.toFixed(2) + " m lift",
        "muted",
        4.5,
        "end",
      ),
      text(
        [at(0, -outer)[0] + 14, low - 6],
        p.slope.toFixed(0) + "° slope",
        "muted",
        4.5,
        "start",
      ),
      text(
        [-97, 51],
        (r.flow * 1000).toFixed(1) + " L/s at " + p.speed.toFixed(0) + " rpm",
        "fluid",
        6,
        "start",
      ),
    );
    if (turns && wet)
      shapes.push(
        arrow(
          at(length * 0.3, outer + 5),
          at(length * 0.3 + Math.min(22, length * 0.4), outer + 5),
          "fluid",
        ),
      );

    // Right: one gap between two blades, enlarged at the same tilt.
    const width = s.outer_m - s.inner_m,
      mid = (s.outer_m + s.inner_m) / 2;
    const zoom = Math.min(
      50 / (1.5 * gap * cos + width * sin),
      74 / (1.5 * gap * sin + width * cos),
    );
    const centre: Vec = [68, -8];
    const near2 = (u: number, radius: number): Vec => [
      centre[0] + zoom * ((u - gap / 2) * cos + (radius - mid) * sin),
      centre[1] + zoom * ((u - gap / 2) * sin - (radius - mid) * cos),
    ];
    const from = -0.25 * gap,
      to = 1.25 * gap;
    shapes.push(
      polygon(
        [
          near2(from, s.outer_m),
          near2(to, s.outer_m),
          near2(to, s.inner_m),
          near2(from, s.inner_m),
        ],
        { fill: "dark" },
      ),
    );
    if (water.length) {
      shapes.push(
        polygon(
          water.map(([along, radius]) => near2(along, radius)),
          { fill: "fluid", opacity: 0.85 },
        ),
        // The next pocket up, as far as the panel shows it.
        polygon(
          water.map(([along, radius]) =>
            near2(Math.min(to, gap + along), radius),
          ),
          { fill: "fluid", opacity: 0.85 },
        ),
      );
      // Elevation is u sin(slope) − radius cos(slope) in this plane.
      const y = centre[1] + zoom * (surface - (gap / 2) * sin + mid * cos);
      // At shallow slopes the level can lie above everything in this panel.
      if (y < 38)
        shapes.push(
          line(
            [
              [40, y],
              [97, y],
            ],
            { stroke: "cool", dash: true, width: 0.5 },
          ),
          text([97, y + 2], "level", "cool", 4.5, "end"),
        );
    }
    shapes.push(
      line([near2(from, s.outer_m), near2(to, s.outer_m)], {
        stroke: "metal",
        width: 1.4,
      }),
      line([near2(from, s.inner_m), near2(to, s.inner_m)], {
        stroke: "metal",
        width: 2.4,
      }),
      ...[0, gap].map((u) =>
        line([near2(u, s.outer_m), near2(u, s.inner_m)], {
          stroke: "accent",
          width: 1.6,
        }),
      ),
      text(
        [68, 51],
        wet ? "one pocket, enlarged" : "no pocket holds water",
        wet ? "muted" : "hot",
        4.5,
      ),
      text([68, 44], (r.pocket_m3 * 1000).toFixed(1) + " L", "fluid", 5.5),
      text([68, -56], "shaft above, casing below", "muted", 4),
    );
    return shapes;
  },
  checks(p) {
    const setup = setupOf(p);
    const point = screwPoint(setup);
    const lifted = rho * g * point.perTurn * point.lift_m;
    const half = pocket(setup, 0.5),
      full = pocket(setup, 1);
    const arm = momentArm(setup);
    const columns = pocketByColumns(setup, 1);
    // Space between two blades, the scale for the column sum's own error.
    const channel =
      (Math.PI * setup.outer_m ** 2 * setup.pitch_m) / setup.blades;
    const steeper = pocket(
      { ...setup, slope_rad: setup.slope_rad + 5 * rad },
      1,
    );
    // The steepest slope that still forms a pocket with this pitch.
    const limit = Math.atan((2 * Math.PI * setup.outer_m) / setup.pitch_m);
    const inside = pocket({ ...setup, slope_rad: limit - 0.02 }, 1),
      beyond = pocket({ ...setup, slope_rad: limit + 0.02 }, 1);
    const ratio = publishedRatio();
    return [
      check(
        "At fixed fill, the ideal work per turn equals the weight of water delivered per turn times the lift",
        near(point.workPerTurn_J, lifted, 1e-9, 1e-9),
        `Torque from the off-centre weight of the water does ${point.workPerTurn_J.toFixed(1)} J per turn. ${(rho * point.perTurn).toFixed(1)} kg raised ${point.lift_m.toFixed(2)} m takes ${lifted.toFixed(1)} J.`,
      ),
      check(
        "The water's weight acts pitch × tan(slope) / 2π to the side of the axis at any level",
        !full.volume ||
          (near(-full.moment / full.volume, arm, 1e-9, 1e-12) &&
            near(-half.moment / half.volume, arm, 1e-9, 1e-12)),
        full.volume
          ? `Centroid offset ${((-1000 * full.moment) / full.volume).toFixed(2)} mm full and ${((-1000 * half.moment) / half.volume).toFixed(2)} mm at half level, against ${(1000 * arm).toFixed(2)} mm.`
          : "No pocket forms at this slope, so there is no water to weigh.",
      ),
      check(
        "The full pocket integrated ring by ring matches a brute-force sum of thin columns",
        near(full.volume, columns, 2e-3, 1e-4 * channel),
        `${(full.volume * 1000).toFixed(2)} L against ${(columns * 1000).toFixed(2)} L.`,
      ),
      check(
        "The source's worked example from Rorres gives a pocket of 0.1703 × π R² × pitch / blades",
        ratio.toFixed(4) === "0.1703",
        `With tan(slope) = 0.75, casing twice the shaft, pitch 2π × shaft radius and 8 blades the model gives ${ratio.toFixed(4)}.`,
      ),
      check(
        "Tipping the screw 5° further never enlarges the full pocket",
        steeper.volume <= full.volume &&
          (full.volume === 0 || steeper.volume < full.volume),
        `${(full.volume * 1000).toFixed(1)} L now and ${(steeper.volume * 1000).toFixed(1)} L when 5° steeper.`,
      ),
      check(
        "Pockets vanish where pitch × tan(slope) / 2π reaches the casing radius",
        inside.volume > 0 && beyond.volume === 0,
        `That slope is ${(limit / rad).toFixed(1)}° here. Just below it a pocket holds ${(inside.volume * 1e6).toFixed(1)} mL, just above it ${(beyond.volume * 1e6).toFixed(1)} mL.`,
      ),
    ];
  },
};

export { setupOf as screwSetup, wetSpan, bladeHeight };
