import { clamp, mod, rad, rpmRad } from "../../common";
import { position } from "../../thermal";
import { arrow, circle, line, rect, text } from "../shapes";
import {
  check,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
  type Vec,
} from "../types";

// Two pistons share one cylinder and each has its own crankshaft. There is
// no cylinder head. Crank angle θ is measured on the intake crank from its
// inner dead centre, in degrees. The exhaust crank runs `lead` degrees
// ahead of it. Piston travel x is measured outwards from inner dead centre.
// Quantities that scale with piston area are kept per square metre of bore.
const gamma = 1.4; // assumed ratio of specific heats for the air-standard cycle
const pressureRise = 2; // assumed pressure ratio of the heat release at minimum volume
const scavenge_Pa = 150e3; // assumed cylinder pressure while any port is open

export type OpposedSetup = {
  stroke: number; // m, of each piston
  rod: number; // m
  ratio: number; // geometric compression ratio with the cranks in phase
  lead: number; // degrees
  exhaustPort: number; // m, port height from the crown at outer dead centre
  intakePort: number; // m
  exhaustMass: number; // kg, reciprocating
  intakeMass: number; // kg
  rpm: number;
};

// Clearance length between the crowns at inner dead centre, with no lead.
export const clearance = (s: OpposedSetup) => (2 * s.stroke) / (s.ratio - 1);

// Gas column length between the crowns, which is volume per unit bore area.
export const column = (s: OpposedSetup, angle: number) =>
  clearance(s) +
  position(angle + s.lead, s.stroke, s.rod) +
  position(angle, s.stroke, s.rod);

// Both pistons follow the same even function of their own crank angle, so
// the column is even about θ = −lead/2. Its extremes sit there and half a
// turn later. The rod terms are equal at a and 180° − a, which leaves
// x(180° − a) − x(a) = S cos a for each piston, whatever the rod length.
export const minimumAngle = (s: OpposedSetup) => -s.lead / 2;
export const effectiveStroke = (s: OpposedSetup) =>
  2 * s.stroke * Math.cos((s.lead / 2) * rad);

// The same extremes by golden-section search on the column itself.
export function columnExtreme(s: OpposedSetup, maximum: boolean) {
  const sign = maximum ? -1 : 1,
    centre = maximum ? 180 : 0,
    f = (a: number) => sign * column(s, a),
    g = (Math.sqrt(5) - 1) / 2;
  let lo = centre - 90,
    hi = centre + 90;
  for (let i = 0; i < 80; i++) {
    const a = hi - g * (hi - lo),
      b = lo + g * (hi - lo);
    if (f(a) < f(b)) hi = b;
    else lo = a;
  }
  const angle = (lo + hi) / 2;
  return { angle, column: column(s, angle) };
}

// Own-crank angle at which a piston uncovers a port of this height: the
// cosine rule on the triangle of crank radius, rod and pin distance.
export function portOpens_deg(stroke: number, rod: number, height: number) {
  if (height <= 0) return 180;
  if (height >= stroke) return 0;
  const r = stroke / 2,
    y = r + rod - (stroke - height);
  return (
    Math.acos(clamp((y * y + r * r - rod * rod) / (2 * y * r), -1, 1)) / rad
  );
}

// Port events on the intake-crank angle scale. Each port is symmetric about
// its own piston's outer dead centre, and the exhaust crank reaches every
// position `lead` degrees early.
export function timing(s: OpposedSetup) {
  const exhaust = portOpens_deg(s.stroke, s.rod, s.exhaustPort),
    intake = portOpens_deg(s.stroke, s.rod, s.intakePort);
  const exhaustOpens = exhaust - s.lead,
    exhaustCloses = 360 - exhaust - s.lead,
    intakeOpens = intake,
    intakeCloses = 360 - intake;
  return {
    exhaustOpens,
    exhaustCloses,
    intakeOpens,
    intakeCloses,
    opens: Math.min(exhaustOpens, intakeOpens),
    trapped: Math.max(exhaustCloses, intakeCloses),
  };
}

// The exhaust events again, by bisection on the exhaust piston's travel
// along the intake-crank angle scale.
export function exhaustEvent_deg(s: OpposedSetup, closing: boolean) {
  let covered = (closing ? 360 : 0) - s.lead,
    open = 180 - s.lead;
  for (let i = 0; i < 60; i++) {
    const mid = (covered + open) / 2;
    if (position(mid + s.lead, s.stroke, s.rod) < s.stroke - s.exhaustPort)
      covered = mid;
    else open = mid;
  }
  return (covered + open) / 2;
}

// d²x/dθ² of the slider-crank, differentiating
// x = r(1 − cos θ) + l − q with q = √(l² − r² sin² θ).
export function travelCurvature(angle: number, stroke: number, rod: number) {
  const r = stroke / 2,
    t = angle * rad,
    sin = Math.sin(t),
    cos = Math.cos(t),
    q = Math.sqrt(rod * rod - r * r * sin * sin);
  return (
    r * cos +
    (r * r * Math.cos(2 * t)) / q +
    (r ** 4 * sin * sin * cos * cos) / q ** 3
  );
}
// dx/dθ, for the work integrals.
function travelSlope(angle: number, stroke: number, rod: number) {
  const r = stroke / 2,
    t = angle * rad,
    sin = Math.sin(t);
  return (
    r * sin +
    (r * r * sin * Math.cos(t)) / Math.sqrt(rod * rod - r * r * sin * sin)
  );
}
// The same second derivative from five neighbouring positions.
export function travelCurvatureNumeric(
  angle: number,
  stroke: number,
  rod: number,
  step = 1,
) {
  const x = (k: number) => position(angle + k * step, stroke, rod);
  return (
    (-x(2) + 16 * x(1) - 30 * x(0) + 16 * x(-1) - x(-2)) /
    (12 * (step * rad) ** 2)
  );
}

// Inertia forces along the cylinder axis, positive from the exhaust end
// towards the intake end. At inner dead centre each piston's inertia force
// points at the other piston, so equal pistons in phase cancel.
export function inertia(s: OpposedSetup, angle: number, numeric = false) {
  const w2 = (s.rpm * rpmRad) ** 2,
    curve = numeric ? travelCurvatureNumeric : travelCurvature;
  const exhaust = s.exhaustMass * w2 * curve(angle + s.lead, s.stroke, s.rod),
    intake = -s.intakeMass * w2 * curve(angle, s.stroke, s.rod);
  return { exhaust, intake, net: exhaust + intake };
}

// The rod term q has period 180°, so only r cos θ contributes at crank
// frequency. Two such forces of opposite sign, `lead` apart, add to
// r ω² √(mₑ² + mᵢ² − 2 mₑ mᵢ cos lead), or 2 m r ω² sin(lead/2) when equal.
export const firstOrderResidual = (s: OpposedSetup) =>
  (s.stroke / 2) *
  (s.rpm * rpmRad) ** 2 *
  Math.sqrt(
    Math.max(
      0,
      s.exhaustMass ** 2 +
        s.intakeMass ** 2 -
        2 * s.exhaustMass * s.intakeMass * Math.cos(s.lead * rad),
    ),
  );

export function residual(s: OpposedSetup, numeric = false) {
  let peak = 0,
    single = 0,
    cosine = 0,
    sine = 0;
  for (let angle = 0; angle < 360; angle++) {
    const f = inertia(s, angle, numeric);
    peak = Math.max(peak, Math.abs(f.net));
    single = Math.max(single, Math.abs(f.exhaust), Math.abs(f.intake));
    cosine += (f.net * Math.cos(angle * rad)) / 180;
    sine += (f.net * Math.sin(angle * rad)) / 180;
  }
  return { peak, single, firstOrder: Math.hypot(cosine, sine) };
}

// Air-standard cycle on the real volume history: isentropic compression
// from trapping, an assumed pressure rise at minimum volume, isentropic
// expansion to the first port opening, then scavenge pressure. The work on
// each piston is ∮ p dx for that piston, in joules per square metre of bore.
export function gasWork(s: OpposedSetup) {
  const t = timing(s),
    least = minimumAngle(s),
    low = column(s, least),
    held = column(s, t.trapped),
    released = column(s, t.opens);
  const compressed = scavenge_Pa * (held / low) ** gamma,
    fired = pressureRise * compressed;
  const segments: [number, number, (angle: number) => number][] = [
    [least, t.opens, (a) => fired * (low / column(s, a)) ** gamma],
    [t.opens, t.trapped, () => scavenge_Pa],
    [
      t.trapped,
      least + 360,
      (a) => scavenge_Pa * (held / column(s, a)) ** gamma,
    ],
  ];
  let exhaust = 0,
    intake = 0;
  const n = 200; // Simpson intervals per segment
  for (const [from, to, pressure] of segments) {
    const h = (to - from) / n;
    for (let i = 0; i <= n; i++) {
      const a = from + i * h,
        weight = ((i === 0 || i === n ? 1 : i % 2 ? 4 : 2) * h * rad) / 3,
        p = pressure(a);
      exhaust += weight * p * travelSlope(a + s.lead, s.stroke, s.rod);
      intake += weight * p * travelSlope(a, s.stroke, s.rod);
    }
  }
  // The same total from the end states of each process.
  const closed =
    (fired * low * (1 - (low / released) ** (gamma - 1))) / (gamma - 1) -
    (scavenge_Pa * held * ((held / low) ** (gamma - 1) - 1)) / (gamma - 1) +
    scavenge_Pa * (held - released);
  return { exhaust, intake, closed, peak_Pa: fired };
}

const setupOf = (p: Params): OpposedSetup => ({
  stroke: p.stroke / 1000,
  rod: (p.rod * p.stroke) / 1000,
  ratio: p.ratio,
  lead: p.lead,
  exhaustPort: (p.exhaust / 100) * (p.stroke / 1000),
  intakePort: (p.intake / 100) * (p.stroke / 1000),
  exhaustMass: p.emass,
  intakeMass: p.imass,
  rpm: p.speed,
});

export function gasColumn(
  s: OpposedSetup,
  t: ReturnType<typeof timing>,
  angle: number,
) {
  // Gas between the crowns, by degrees after minimum volume.
  const after = (a: number) => mod(a - minimumAngle(s), 360);
  const at = after(angle),
    opens = after(t.opens),
    trapped = after(t.trapped),
    sweepFrom = after(t.intakeOpens),
    sweepTo = after(t.exhaustCloses);
  let fresh = at >= trapped ? 1 : 0;
  if (at >= opens && at < trapped)
    fresh =
      sweepTo > sweepFrom
        ? clamp((at - sweepFrom) / (sweepTo - sweepFrom))
        : clamp((at - opens) / (trapped - opens));
  const dense =
    at < opens
      ? 0.8 - (0.45 * at) / opens
      : at >= trapped
        ? 0.35 + (0.45 * (at - trapped)) / (360 - trapped)
        : 0.35;
  return { at, sweepFrom, fresh, dense };
}

function state(p: Params) {
  const s = setupOf(p),
    t = timing(s),
    low = column(s, minimumAngle(s)),
    high = column(s, 180 - s.lead / 2);
  return {
    s,
    t,
    low,
    high,
    effective: high / low,
    trapped: column(s, t.trapped) / low,
    expansion: column(s, t.opens) / low,
  };
}

const timingWarning = (t: ReturnType<typeof timing>) =>
  t.intakeOpens <= t.exhaustOpens
    ? "No blowdown. The intake ports open with or before the exhaust ports."
    : t.exhaustCloses >= t.intakeCloses
      ? "The exhaust ports close last, so fresh charge escapes before it is trapped. Add lead or shorten the exhaust ports."
      : undefined;

export const opposedPiston: Bench = {
  id: "opposed-piston",
  name: "Opposed-piston engine",
  family: "Heat engines and cycles",
  question:
    "What does running the exhaust crank a few degrees ahead of the intake crank do to port timing, compression and balance?",
  summary:
    "Start with no lead: the ports open and close together and the two pistons balance each other. Add lead and watch the exhaust ports open and close first while a residual force appears.",
  source: {
    label:
      "US DOE Vehicle Technologies review · Achates Power opposed-piston engine (2022)",
    url: "https://www1.eere.energy.gov/vehiclesandfuels/downloads/2022_AMR/ace166_redon_2022_o_5-1_1203pm_ML.pdf",
  },
  limits: [
    "This is kinematics and an air-standard cycle. Port flow, scavenging quality, combustion timing and friction are left out, so it cannot rank leads by efficiency.",
    "The work split uses assumed values: γ = 1.4, a doubling of pressure at minimum volume and 1.5 bar while any port is open. The split depends on them.",
    "Only reciprocating inertia along the cylinder axis is counted. Rod side forces, rotating masses, crankcase torque reactions and the load in the gear train that joins the cranks are not.",
    "Both pistons have the same stroke and rod length. The cited review is for the engine type; no figure here is taken from it.",
  ],
  controls: [
    {
      title: "Cranks",
      items: [
        control("lead", "Exhaust crank lead", 10, 0, 20, "°", 0.5),
        control("speed", "Speed", 2400, 600, 4000, "rpm", 100),
        control("stroke", "Stroke of each piston", 100, 60, 160, "mm"),
        control("rod", "Rod length ÷ stroke", 2.2, 1.6, 3, "", 0.05),
      ],
    },
    {
      title: "Cylinder and ports",
      items: [
        control("ratio", "Geometric compression ratio", 16, 10, 22, "", 0.5),
        control("exhaust", "Exhaust port height", 26, 10, 45, "% of stroke"),
        control("intake", "Intake port height", 22, 10, 45, "% of stroke"),
      ],
    },
    {
      title: "Reciprocating mass",
      items: [
        control("emass", "Exhaust piston", 2, 1, 4, "kg", 0.05),
        control("imass", "Intake piston", 2, 1, 4, "kg", 0.05),
      ],
    },
  ],
  solve(p) {
    const { s, t, effective, trapped } = state(p);
    const force = residual(s),
      work = gasWork(s);
    return {
      readings: [
        {
          label: "Minimum volume before intake dead centre",
          value: -minimumAngle(s),
          unit: "°",
          digits: 2,
        },
        {
          label: "Effective stroke of both pistons",
          value: 1000 * effectiveStroke(s),
          unit: "mm",
          digits: 2,
        },
        {
          label: "Effective compression ratio",
          value: effective,
          unit: ": 1",
          digits: 2,
        },
        {
          label: "Trapped compression ratio",
          value: trapped,
          unit: ": 1",
          digits: 2,
        },
        { label: "Exhaust opens", value: t.exhaustOpens, unit: "°" },
        { label: "Intake opens", value: t.intakeOpens, unit: "°" },
        { label: "Exhaust closes", value: t.exhaustCloses, unit: "°" },
        { label: "Intake closes", value: t.intakeCloses, unit: "°" },
        {
          label: "Blowdown before intake opens",
          value: t.intakeOpens - t.exhaustOpens,
          unit: "°",
        },
        {
          label: "Intake still open after exhaust closes",
          value: t.intakeCloses - t.exhaustCloses,
          unit: "°",
        },
        {
          label: "Peak residual inertia force",
          value: force.peak / 1000,
          unit: "kN",
          digits: 2,
        },
        {
          label: "First-order residual force",
          value: firstOrderResidual(s) / 1000,
          unit: "kN",
          digits: 2,
        },
        {
          label: "Peak inertia force of one piston",
          value: force.single / 1000,
          unit: "kN",
          digits: 2,
        },
        {
          label: "Exhaust crank share of gas work",
          value: (100 * work.exhaust) / (work.exhaust + work.intake),
          unit: "%",
        },
      ],
      warning: timingWarning(t),
    };
  },
  plots(p) {
    const { s } = state(p);
    const angles = Array.from({ length: 181 }, (_, i) => i * 2);
    const leads = Array.from({ length: 61 }, (_, i) => i * 0.5);
    const forces = angles.map((x) => ({ x, ...inertia(s, x) }));
    const ratios = leads.map((x) => {
      const at = { ...s, lead: x },
        low = column(at, minimumAngle(at));
      return {
        x,
        effective: column(at, 180 - x / 2) / low,
        trapped: column(at, timing(at).trapped) / low,
      };
    });
    return [
      {
        title: "Port opening over one revolution",
        axis: "Intake crank (°)",
        unit: "mm",
        lines: [
          {
            label: "Exhaust",
            points: angles.map((x) => ({
              x,
              y:
                1000 *
                Math.max(
                  0,
                  position(x + s.lead, s.stroke, s.rod) -
                    (s.stroke - s.exhaustPort),
                ),
            })),
          },
          {
            label: "Intake",
            points: angles.map((x) => ({
              x,
              y:
                1000 *
                Math.max(
                  0,
                  position(x, s.stroke, s.rod) - (s.stroke - s.intakePort),
                ),
            })),
          },
        ],
        marker: { x: 180, label: "Intake outer dead centre" },
      },
      {
        title: "Inertia force along the cylinder",
        axis: "Intake crank (°)",
        unit: "kN",
        lines: [
          {
            label: "Exhaust",
            points: forces.map((f) => ({ x: f.x, y: f.exhaust / 1000 })),
          },
          {
            label: "Intake",
            points: forces.map((f) => ({ x: f.x, y: f.intake / 1000 })),
          },
          {
            label: "Net",
            points: forces.map((f) => ({ x: f.x, y: f.net / 1000 })),
          },
        ],
      },
      {
        title: "Compression ratio against crank lead",
        axis: "Lead (°)",
        unit: ": 1",
        lines: [
          {
            label: "Geometric",
            points: ratios.map((r) => ({ x: r.x, y: s.ratio })),
          },
          {
            label: "Effective",
            points: ratios.map((r) => ({ x: r.x, y: r.effective })),
          },
          {
            label: "Trapped",
            points: ratios.map((r) => ({ x: r.x, y: r.trapped })),
          },
        ],
        marker: { x: s.lead, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const { s, t } = state(p);
    // The paused frame shows both port rings open and air sweeping through.
    const angle = mod(360 * (phase + 0.47), 360);
    const force = residual(s),
      now = inertia(s, angle);

    // Scene units per piston stroke, so the longest rods still fit.
    const unit = Math.min(25, 93 / (1.5 + p.rod + 1 / (p.ratio - 1)));
    const y = 8,
      half = 10,
      gap = (2 * unit) / (p.ratio - 1),
      crankX = gap / 2 + unit * (p.rod + 1);
    const leftCrown = -gap / 2 - unit * position(angle + s.lead, 1, p.rod),
      rightCrown = gap / 2 + unit * position(angle, 1, p.rod);
    const leftPin: Vec = [
        -crankX + (unit / 2) * Math.cos((angle + s.lead) * rad),
        y + (unit / 2) * Math.sin((angle + s.lead) * rad),
      ],
      rightPin: Vec = [
        crankX - (unit / 2) * Math.cos(angle * rad),
        y - (unit / 2) * Math.sin(angle * rad),
      ];
    // The liner stops at the wrist pin's outer limit, so the rods swing clear.
    const liner = gap / 2 + 1.5 * unit;
    const exhaustFrom = -gap / 2 - unit,
      exhaustTo = exhaustFrom + (unit * p.exhaust) / 100,
      intakeTo = gap / 2 + unit,
      intakeFrom = intakeTo - (unit * p.intake) / 100;
    const exhaustOpen = clamp(
        (exhaustTo - leftCrown) / (exhaustTo - exhaustFrom),
      ),
      intakeOpen = clamp((rightCrown - intakeFrom) / (intakeTo - intakeFrom));

    const length = rightCrown - leftCrown;
    const { at, sweepFrom, fresh, dense } = gasColumn(s, t, angle);
    const wall = (yy: number, from: number, to: number) =>
      line(
        [
          [from, yy],
          [to, yy],
        ],
        { width: 2 },
      );
    const stub = (x: number, side: number) =>
      line(
        [
          [x, y + side * half],
          [x, y + side * (half + 7)],
        ],
        { width: 1.2 },
      );
    const scale = 14 / Math.max(force.single, 1);
    const shapes: Shape[] = [
      // Crankcases, cranks and rods.
      ...[-crankX, crankX].map((x) =>
        circle([x, y], unit / 2 + 3, { fill: "dark", stroke: "metal" }),
      ),
      ...[-crankX, crankX].map((x) =>
        circle([x, y], unit / 2, { stroke: "metal", width: 0.7 }),
      ),
      line([[-crankX, y], leftPin], { width: 2.4 }),
      line([[crankX, y], rightPin], { width: 2.4 }),
      line([leftPin, [leftCrown - unit / 2, y]], { width: 2 }),
      line([rightPin, [rightCrown + unit / 2, y]], { width: 2 }),
      // Working gas: burnt on the exhaust side, fresh air from the intake side.
      rect(leftCrown, y - half, length * (1 - fresh), 2 * half, {
        fill: "hot",
        opacity: dense,
      }),
      rect(rightCrown - length * fresh, y - half, length * fresh, 2 * half, {
        fill: "cool",
        opacity: dense,
      }),
      // Liner with a ring of ports near each outer dead centre.
      ...[-1, 1].flatMap((side) => [
        wall(y + side * half, -liner, exhaustFrom),
        wall(y + side * half, exhaustTo, intakeFrom),
        wall(y + side * half, intakeTo, liner),
        stub(exhaustFrom, side),
        stub(exhaustTo, side),
        stub(intakeFrom, side),
        stub(intakeTo, side),
      ]),
      // Fuel injector at the middle of the liner.
      rect(-1.2, y + half, 2.4, 4, { fill: "metal" }),
      // Pistons. Each skirt is a stroke long, so it covers its ports.
      rect(
        leftCrown - 1.05 * unit,
        y - half + 0.8,
        1.05 * unit,
        2 * half - 1.6,
        {
          fill: "accent",
        },
      ),
      rect(rightCrown, y - half + 0.8, 1.05 * unit, 2 * half - 1.6, {
        fill: "accent",
      }),
      circle([leftCrown - unit / 2, y], 1.5, { fill: "dark" }),
      circle([rightCrown + unit / 2, y], 1.5, { fill: "dark" }),
      circle(leftPin, 1.7, { fill: "metal" }),
      circle(rightPin, 1.7, { fill: "metal" }),
      circle([-crankX, y], 2.2, { fill: "metal" }),
      circle([crankX, y], 2.2, { fill: "metal" }),
      // The gear train that holds the phase between the cranks.
      line(
        [
          [-crankX, y - unit / 2 - 3],
          [-crankX, -43],
          [crankX, -43],
          [crankX, y - unit / 2 - 3],
        ],
        { stroke: "muted", dash: true, width: 0.7 },
      ),
      text(
        [0, -51],
        `geared cranks · exhaust leads by ${p.lead.toFixed(1)}°`,
        "muted",
        4.5,
      ),
      text([-97, y + unit / 2 + 8], "exhaust crank", "muted", 4, "start"),
      text([97, y + unit / 2 + 8], "intake crank", "muted", 4, "end"),
      text(
        [(exhaustFrom + exhaustTo) / 2, y + half + 10],
        "exhaust ports",
        "hot",
        4,
      ),
      text(
        [(intakeFrom + intakeTo) / 2, y + half + 10],
        "intake ports",
        "cool",
        4,
      ),
      text(
        [0, 51],
        `minimum volume ${(p.lead / 2).toFixed(2)}° before intake dead centre`,
        "accent",
        5,
      ),
      text(
        [0, 44],
        `effective stroke ${(1000 * effectiveStroke(s)).toFixed(1)} of ${(2 * p.stroke).toFixed(0)} mm`,
        "muted",
        4.5,
      ),
      // Inertia forces of each piston and what is left of their sum.
      arrow(
        [leftCrown - unit / 2, -13],
        [leftCrown - unit / 2 + scale * now.exhaust, -13],
        "force",
      ),
      arrow(
        [rightCrown + unit / 2, -13],
        [rightCrown + unit / 2 + scale * now.intake, -13],
        "force",
      ),
      arrow([0, -24], [scale * now.net, -24], "force"),
      text(
        [0, -33],
        `net inertia force ${(now.net / 1000).toFixed(2)} kN, peak ${(force.peak / 1000).toFixed(2)} kN`,
        "force",
        4.5,
      ),
    ];
    if (at < 10 || at > 354) shapes.push(circle([0, y], 3, { fill: "force" }));
    if (intakeOpen > 0) {
      const x = (intakeFrom + intakeTo) / 2;
      for (const side of [-1, 1])
        shapes.push(
          arrow(
            [x, y + side * (half + 6)],
            [x, y + side * (half - 1 - 3 * intakeOpen)],
            "cool",
          ),
        );
    }
    if (exhaustOpen > 0) {
      const x = (exhaustFrom + exhaustTo) / 2;
      for (const side of [-1, 1])
        shapes.push(
          arrow(
            [x, y + side * (half - 3)],
            [x, y + side * (half + 2 + 4 * exhaustOpen)],
            at < sweepFrom ? "hot" : "gas",
          ),
        );
    }
    if (intakeOpen > 0 && exhaustOpen > 0)
      shapes.push(arrow([rightCrown - 4, y], [leftCrown + 4, y], "cool"));
    return shapes;
  },
  checks(p) {
    const { s, t } = state(p);
    const balanced = residual(
      { ...s, lead: 0, exhaustMass: s.intakeMass },
      true,
    );
    const w2 = (s.rpm * rpmRad) ** 2,
      scale = Math.max(s.exhaustMass, s.intakeMass) * (s.stroke / 2) * w2;
    let worst = 0;
    for (let angle = 0; angle < 360; angle += 3)
      worst = Math.max(
        worst,
        Math.abs(inertia(s, angle).net - inertia(s, angle, true).net),
      );
    const closed = residual(s),
      numeric = residual(s, true);
    const least = columnExtreme(s, false),
      most = columnExtreme(s, true);
    const opens = exhaustEvent_deg(s, false),
      closes = exhaustEvent_deg(s, true);
    const work = gasWork(s),
      level = gasWork({ ...s, lead: 0 });
    return [
      check(
        "With equal reciprocating masses and no lead the two inertia forces cancel at every crank angle; with a lead the residual equals the closed-form sum of the two phase-shifted forces",
        balanced.peak === 0 && worst <= 1e-6 * scale,
        `Equal pistons in phase leave ${balanced.peak} N. At these settings the peak residual is ${numeric.peak.toFixed(1)} N from differenced positions and ${closed.peak.toFixed(1)} N from the closed form; they differ by at most ${worst.toExponential(1)} N.`,
      ),
      check(
        "The residual at crank frequency is r ω² √(mₑ² + mᵢ² − 2 mₑ mᵢ cos lead)",
        near(numeric.firstOrder, firstOrderResidual(s), 1e-6, 1e-6 * scale),
        `A Fourier sum over the differenced forces gives ${numeric.firstOrder.toFixed(1)} N against ${firstOrderResidual(s).toFixed(1)} N.`,
      ),
      check(
        "Minimum volume falls half the lead before the intake crank's dead centre, and the effective stroke is 2 S cos(lead/2)",
        Math.abs(least.angle - minimumAngle(s)) < 1e-3 &&
          near(most.column - least.column, effectiveStroke(s), 1e-9),
        `A search on the gas column finds its minimum at ${least.angle.toFixed(3)}° against ${minimumAngle(s).toFixed(3)}°, and a swing of ${(1000 * (most.column - least.column)).toFixed(4)} mm against ${(1000 * effectiveStroke(s)).toFixed(4)} mm.`,
      ),
      check(
        "The lead moves both exhaust-port events earlier by the same angle, so the exhaust ports open and close first when the ports are equal",
        Math.abs(opens - t.exhaustOpens) < 1e-6 &&
          Math.abs(closes - t.exhaustCloses) < 1e-6 &&
          Math.abs(opens + closes - (360 - 2 * s.lead)) < 1e-6,
        `Bisection on the exhaust piston gives ${opens.toFixed(3)}° and ${closes.toFixed(3)}°, centred ${(180 - (opens + closes) / 2).toFixed(3)}° before the intake crank's outer dead centre. The intake ports open at ${t.intakeOpens.toFixed(3)}° and close at ${t.intakeCloses.toFixed(3)}°.`,
      ),
      check(
        "The work on the two pistons adds up to the cycle's ∮p dV, and with no lead they share it equally",
        near(work.exhaust + work.intake, work.closed, 1e-6) &&
          near(level.exhaust, level.intake, 1e-9),
        `Per square metre of bore: ${(work.exhaust / 1000).toFixed(3)} + ${(work.intake / 1000).toFixed(3)} kJ on the pistons against ${(work.closed / 1000).toFixed(3)} kJ from the end states. With no lead each piston takes ${(level.exhaust / 1000).toFixed(3)} kJ.`,
      ),
    ];
  },
};

export { state as opposedState };
