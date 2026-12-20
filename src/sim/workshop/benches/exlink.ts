import { arrow, circle, line, polygon, text } from "../shapes";
import {
  check,
  control,
  near,
  type Bench,
  type Params,
  type Tone,
  type Vec,
} from "../types";

// An extended-expansion multi-link. A triangular link rides on the crank
// pin. One corner carries the connecting rod and another a swing rod whose
// far end sits on an eccentric shaft geared to half crank speed. The crank
// centre is the origin, the cylinder axis is parallel to y and the crank
// angle is measured from that axis in the direction of rotation.
export type Linkage = {
  crank_m: number; // crank radius
  toRod_m: number; // crank pin to the connecting-rod joint on the link
  toSwing_m: number; // crank pin to the swing-rod joint on the link
  linkAngle: number; // angle at the crank pin from swing joint to rod joint
  rod_m: number; // connecting rod
  swing_m: number; // swing rod
  pivot_m: Vec; // eccentric shaft centre
  offset_m: number; // cylinder axis x
  throw_m: number; // eccentric radius
  phase: number; // eccentric angle at crank angle zero, from +x
};

const deg = Math.PI / 180;

// Assumed layout, chosen so the links assemble with margin over the whole
// control range. None of these lengths is Honda's.
export const layout = {
  crank_m: 0.018,
  toRod_m: 0.045,
  toSwing_m: 0.045,
  linkAngle: 120 * deg,
  rod_m: 0.1,
  swing_m: 0.09,
  pivot_m: [0.04, -0.08] as Vec,
  offset_m: -0.02,
};
// Fitted by fitLinkage(layout) to the two swept volumes in the survey:
// throw sets the 163:110 stroke ratio, phase levels the two top dead
// centres and bore sets the 110 cm³ intake volume.
export const fitted = {
  throw_m: 0.01046907657734139,
  phase: 3.0862003331945647,
  bore_m: 0.05150596872767418,
};
export const fittedLinkage: Linkage = {
  ...layout,
  throw_m: fitted.throw_m,
  phase: fitted.phase,
};
const targetIntake_m3 = 110e-6,
  targetExpansion_m3 = 163e-6;

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]];
const cross = (a: Vec, b: Vec) => a[0] * b[1] - a[1] * b[0];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1];

// Closed-form position. The swing joint is where a circle about the crank
// pin meets one about the eccentric pin, always on the same side. The rod
// joint follows by rotating the link, and the piston pin by dropping the
// connecting rod onto the cylinder axis.
export function pose(l: Linkage, theta: number) {
  const pin: Vec = [-l.crank_m * Math.sin(theta), l.crank_m * Math.cos(theta)];
  const turn = l.phase + theta / 2;
  const eccentric: Vec = [
    l.pivot_m[0] + l.throw_m * Math.cos(turn),
    l.pivot_m[1] + l.throw_m * Math.sin(turn),
  ];
  const [dx, dy] = sub(eccentric, pin);
  const d = Math.hypot(dx, dy) || 1e-12;
  const along =
    (d * d + l.toSwing_m * l.toSwing_m - l.swing_m * l.swing_m) / (2 * d);
  const reach = l.toSwing_m * l.toSwing_m - along * along;
  const h = Math.sqrt(Math.max(0, reach));
  const swing: Vec = [
    pin[0] + (along * dx - h * dy) / d,
    pin[1] + (along * dy + h * dx) / d,
  ];
  const scale = l.toSwing_m > 0 ? l.toRod_m / l.toSwing_m : 0;
  const c = Math.cos(l.linkAngle) * scale,
    s = Math.sin(l.linkAngle) * scale;
  const [ux, uy] = sub(swing, pin);
  const joint: Vec = [pin[0] + ux * c - uy * s, pin[1] + ux * s + uy * c];
  const gap = l.rod_m * l.rod_m - (l.offset_m - joint[0]) ** 2;
  const piston: Vec = [l.offset_m, joint[1] + Math.sqrt(Math.max(0, gap))];
  return {
    pin,
    eccentric,
    swing,
    joint,
    piston,
    height_m: piston[1],
    assembled: reach >= 0 && gap > 0,
  };
}

// Piston height change per radian of crank, from differentiating the
// loop-closure constraints. It never differences two positions.
export function pistonRate(l: Linkage, theta: number) {
  const s = pose(l, theta);
  const turn = l.phase + theta / 2;
  const pinRate: Vec = [
    -l.crank_m * Math.cos(theta),
    -l.crank_m * Math.sin(theta),
  ];
  const eccentricRate: Vec = [
    -0.5 * l.throw_m * Math.sin(turn),
    0.5 * l.throw_m * Math.cos(turn),
  ];
  // The swing joint keeps its distance from both pins.
  const a = sub(s.swing, s.pin),
    b = sub(s.swing, s.eccentric);
  const det = cross(a, b);
  const drop = s.piston[1] - s.joint[1];
  if (Math.abs(det) < 1e-18 || drop <= 0) return 0;
  const ra = dot(a, pinRate),
    rb = dot(b, eccentricRate);
  const swingRate: Vec = [
    (ra * b[1] - a[1] * rb) / det,
    (a[0] * rb - ra * b[0]) / det,
  ];
  const spin = cross(a, sub(swingRate, pinRate)) / dot(a, a);
  const arm = sub(s.joint, s.pin);
  const jointRate: Vec = [
    pinRate[0] - spin * arm[1],
    pinRate[1] + spin * arm[0],
  ];
  return jointRate[1] + ((l.offset_m - s.joint[0]) * jointRate[0]) / drop;
}

type Centre = { angle: number; height_m: number };

function centre(l: Linkage, about: number, top: boolean): Centre {
  let best = about,
    extreme = -Infinity;
  for (let i = -90; i < 90; i++) {
    const value = (top ? 1 : -1) * pose(l, about + i * deg).height_m;
    if (value > extreme) [extreme, best] = [value, about + i * deg];
  }
  let low = best - deg,
    high = best + deg;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (pistonRate(l, mid) > 0 === top) low = mid;
    else high = mid;
  }
  const angle = (low + high) / 2;
  return { angle, height_m: pose(l, angle).height_m };
}

// The same extreme found from piston height alone, by golden section.
function centreByHeight(l: Linkage, about: number, top: boolean): Centre {
  const f = (t: number) => (top ? -1 : 1) * pose(l, t).height_m;
  let best = about;
  for (let i = -90; i < 90; i++)
    if (f(about + i * deg) < f(best)) best = about + i * deg;
  const ratio = (Math.sqrt(5) - 1) / 2;
  let low = best - deg,
    high = best + deg;
  for (let i = 0; i < 80; i++) {
    const a = high - ratio * (high - low),
      b = low + ratio * (high - low);
    if (f(a) < f(b)) high = b;
    else low = a;
  }
  const angle = (low + high) / 2;
  return { angle, height_m: pose(l, angle).height_m };
}

// Valve timing fixes the names. The first revolution draws in and
// compresses the charge. The second expands and expels it.
export function strokes(l: Linkage, find = centre) {
  const exchangeTop = find(l, 0, true),
    intakeBottom = find(l, Math.PI, false),
    firingTop = find(l, 2 * Math.PI, true),
    expansionBottom = find(l, 3 * Math.PI, false);
  const intake_m = exchangeTop.height_m - intakeBottom.height_m,
    compression_m = firingTop.height_m - intakeBottom.height_m,
    expansion_m = firingTop.height_m - expansionBottom.height_m,
    exhaust_m = exchangeTop.height_m - expansionBottom.height_m;
  return {
    exchangeTop,
    intakeBottom,
    firingTop,
    expansionBottom,
    intake_m,
    compression_m,
    expansion_m,
    exhaust_m,
    ratio: intake_m > 0 ? expansion_m / intake_m : 0,
  };
}

// Newton's method in two unknowns with one-sided differences.
export function fitLinkage(
  shape: Omit<Linkage, "throw_m" | "phase">,
  intake_m3 = targetIntake_m3,
  expansion_m3 = targetExpansion_m3,
) {
  let throw_m = 0.6 * shape.crank_m,
    phase = Math.PI;
  const miss = (e: number, f: number) => {
    const s = strokes({ ...shape, throw_m: e, phase: f });
    return [
      s.ratio - expansion_m3 / intake_m3,
      (s.exchangeTop.height_m - s.firingTop.height_m) / shape.crank_m,
    ];
  };
  for (let i = 0; i < 40; i++) {
    const [f0, g0] = miss(throw_m, phase);
    const he = 1e-8,
      hp = 1e-6;
    const [f1, g1] = miss(throw_m + he, phase),
      [f2, g2] = miss(throw_m, phase + hp);
    const a = (f1 - f0) / he,
      b = (f2 - f0) / hp,
      c = (g1 - g0) / he,
      d = (g2 - g0) / hp;
    const det = a * d - b * c;
    const stepThrow = (g0 * b - f0 * d) / det,
      stepPhase = (c * f0 - a * g0) / det;
    throw_m += stepThrow;
    phase += stepPhase;
    if (Math.abs(stepThrow) / shape.crank_m + Math.abs(stepPhase) < 1e-14)
      break;
  }
  const s = strokes({ ...shape, throw_m, phase });
  return {
    throw_m,
    phase,
    bore_m: Math.sqrt((4 * intake_m3) / (Math.PI * s.intake_m)),
  };
}

// Static balance of massless links under a force pushing the piston down
// the bore. Returns the torques the linkage puts on the two shafts.
export function shaftTorques(l: Linkage, theta: number, force_N: number) {
  const s = pose(l, theta);
  const drop = s.piston[1] - s.joint[1];
  // The connecting rod carries force only along its length.
  const rod = sub(s.joint, s.piston);
  const k = drop > 0 ? force_N / drop : 0;
  const onJoint: Vec = [rod[0] * k, rod[1] * k];
  // The swing rod also carries force along its length. Moments about the
  // crank pin set its size.
  const along = sub(s.swing, s.eccentric);
  const lever = cross(sub(s.swing, s.pin), along);
  const m =
    Math.abs(lever) > 1e-18 ? -cross(sub(s.joint, s.pin), onJoint) / lever : 0;
  const onSwing: Vec = [along[0] * m, along[1] * m];
  return {
    crank_Nm: cross(s.pin, [onJoint[0] + onSwing[0], onJoint[1] + onSwing[1]]),
    eccentric_Nm: -cross(sub(s.eccentric, l.pivot_m), onSwing),
    rod_N: k * l.rod_m,
    swing_N: m * l.swing_m,
  };
}

// Air-standard cycle with a longer expansion than compression. Heat enters
// at constant volume. Heat leaves at constant volume down to intake
// pressure, then at constant pressure back to the intake volume.
const gamma = 1.4, // assumed, cold air
  gasConstant = 287.05, // J/(kg·K), dry air
  intake_K = 300, // assumed
  intake_Pa = 100e3; // assumed. It cancels from every ratio.
const cv = gasConstant / (gamma - 1),
  cp = gamma * cv;

export function idealCycle(
  compression: number,
  expansion: number,
  heat_J_kg: number,
) {
  const t2 = intake_K * compression ** (gamma - 1);
  const t3 = t2 + heat_J_kg / cv;
  const t4 = t3 * expansion ** (1 - gamma);
  const t5 = (intake_K * expansion) / compression;
  const rejected_J_kg = cv * (t4 - t5) + cp * (t5 - intake_K);
  const work_J_kg = heat_J_kg - rejected_J_kg;
  return {
    peak_K: t3,
    release_K: t4,
    // Pressure left in the cylinder when the exhaust valve opens.
    release_Pa: (intake_Pa * t4) / t5,
    work_J_kg,
    efficiency: heat_J_kg > 0 ? work_J_kg / heat_J_kg : 0,
  };
}

const simpson = (f: (x: number) => number, a: number, b: number, n = 400) => {
  let sum = f(a) + f(b);
  for (let i = 1; i < n; i++) sum += f(a + ((b - a) * i) / n) * (i % 2 ? 4 : 2);
  return (sum * (b - a)) / (3 * n);
};

// Net work per kilogram of charge from ∮p dV along the piston's own motion.
export function tracedWork_J_kg(
  l: Linkage,
  compression: number,
  heat_J_kg: number,
) {
  const s = strokes(l);
  // Volumes per unit piston area, as lengths.
  const clearance = s.compression_m / (compression - 1);
  const length = (theta: number) =>
    clearance + s.firingTop.height_m - pose(l, theta).height_m;
  const v1 = length(s.intakeBottom.angle),
    v2 = clearance,
    v4 = length(s.expansionBottom.angle);
  const p2 = intake_Pa * (v1 / v2) ** gamma;
  const t2 = intake_K * (v1 / v2) ** (gamma - 1);
  const p3 = (p2 * (t2 + heat_J_kg / cv)) / t2;
  const pdv = (p: (v: number) => number, from: number, to: number) =>
    simpson((t) => -p(length(t)) * pistonRate(l, t), from, to);
  const work =
    pdv(
      (v) => intake_Pa * (v1 / v) ** gamma,
      s.intakeBottom.angle,
      s.firingTop.angle,
    ) +
    pdv(
      (v) => p3 * (v2 / v) ** gamma,
      s.firingTop.angle,
      s.expansionBottom.angle,
    ) -
    intake_Pa * (v4 - v1); // exhaust and intake strokes at intake pressure
  const mass = (intake_Pa * v1) / (gasConstant * intake_K);
  return work / mass;
}

const linkageOf = (p: Params): Linkage => ({
  ...layout,
  throw_m: (fitted.throw_m * p.throw) / 100,
  phase: fitted.phase + p.phase * deg,
});

function analyse(p: Params) {
  const l = linkageOf(p);
  const s = strokes(l);
  const area_m2 = (Math.PI / 4) * fitted.bore_m ** 2;
  const expansionRatio =
    s.compression_m > 0
      ? 1 + ((p.cr - 1) * s.expansion_m) / s.compression_m
      : 1;
  const heat = p.heat * 1000;
  const cycle = idealCycle(p.cr, expansionRatio, heat);
  const otto = idealCycle(p.cr, p.cr, heat);
  const clearance_m = s.compression_m / (p.cr - 1);
  let fastest = 0,
    assembled = true;
  for (let i = 0; i < 720; i++) {
    fastest = Math.max(fastest, Math.abs(pistonRate(l, i * deg)));
    assembled &&= pose(l, i * deg).assembled;
  }
  const omega = (p.speed * Math.PI) / 30;
  return {
    l,
    s,
    area_m2,
    expansionRatio,
    cycle,
    otto,
    clearance_m,
    assembled,
    omega,
    fastest_m_s: fastest * omega,
    mean_m_s:
      ((s.intake_m + s.compression_m + s.expansion_m + s.exhaust_m) * p.speed) /
      120,
    // The piston must stop short of the head at the end of the exhaust
    // stroke as well.
    strike: s.exchangeTop.height_m - s.firingTop.height_m >= clearance_m,
  };
}

// The drawing asks for the same analysis on every frame.
let memoKey = "",
  memo: ReturnType<typeof analyse> | undefined;
function state(p: Params) {
  const key = [p.throw, p.phase, p.speed, p.cr, p.heat].join();
  if (key !== memoKey || !memo) [memoKey, memo] = [key, analyse(p)];
  return memo;
}

const strokeNames = ["Intake", "Compression", "Expansion", "Exhaust"];
const strokeTones: Tone[] = ["cool", "gas", "hot", "muted"];

export const exlink: Bench = {
  id: "exlink",
  name: "Extended-expansion linkage",
  family: "Heat engines and cycles",
  question:
    "How can one crank give the piston a short intake stroke and a long expansion stroke?",
  summary:
    "Overlay two consecutive crank revolutions. The eccentric turns at half crank speed, so the piston travels farther during expansion than during intake. Shrink the eccentric throw to zero and the two revolutions merge.",
  source: {
    label: "Honda R&D Technical Review · EXlink",
    url: "https://www.jstage.jst.go.jp/article/hondatechnicalreview/23/2/23_2011_23_2_5/_supplement/_download/23_2011_23_2_5_1.pdf#page=3",
  },
  period_s: 6,
  limits: [
    "Only the two swept volumes come from Honda. The link lengths are an assumed layout, and the eccentric throw, its phase and the bore are fitted to those volumes.",
    "The cycle estimate is an air-standard ideal with constant specific heats. It has no heat loss, friction, valve timing or pumping loss, so it overstates the efficiency and the gain.",
    "Links are rigid and massless. Inertia forces, bearing loads and the power to turn the eccentric shaft are left out.",
  ],
  controls: [
    {
      title: "Linkage",
      items: [
        control("throw", "Eccentric throw", 100, 0, 150, "% of fitted", 5),
        control("phase", "Eccentric phase shift", 0, -180, 180, "°", 5),
      ],
    },
    {
      title: "Engine",
      items: [
        control("speed", "Crank speed", 5000, 1000, 8000, "rpm", 100),
        control("cr", "Compression ratio", 10, 8, 14, ":1", 0.1),
        control(
          "heat",
          "Heat added to the charge",
          2000,
          800,
          2800,
          "kJ/kg",
          50,
        ),
      ],
    },
  ],
  solve(p) {
    const a = state(p);
    const { s } = a;
    const mm = 1000,
      cm3 = 1e6 * a.area_m2;
    return {
      readings: [
        {
          label: "Expansion to intake stroke",
          value: s.ratio,
          unit: ":1",
          digits: 3,
        },
        { label: "Intake stroke", value: s.intake_m * mm, unit: "mm" },
        {
          label: "Compression stroke",
          value: s.compression_m * mm,
          unit: "mm",
        },
        { label: "Expansion stroke", value: s.expansion_m * mm, unit: "mm" },
        { label: "Exhaust stroke", value: s.exhaust_m * mm, unit: "mm" },
        { label: "Intake swept volume", value: s.intake_m * cm3, unit: "cm³" },
        {
          label: "Expansion swept volume",
          value: s.expansion_m * cm3,
          unit: "cm³",
        },
        {
          label: "Expansion ratio",
          value: a.expansionRatio,
          unit: ":1",
          digits: 2,
        },
        {
          label: "Ideal cycle efficiency",
          value: a.cycle.efficiency * 100,
          unit: "%",
        },
        {
          label: "With equal strokes",
          value: a.otto.efficiency * 100,
          unit: "%",
        },
        {
          label: "Work gained from the same charge",
          value:
            a.otto.work_J_kg > 0
              ? (a.cycle.work_J_kg / a.otto.work_J_kg - 1) * 100
              : 0,
          unit: "%",
        },
        {
          label: "Pressure at exhaust opening",
          value: a.cycle.release_Pa / 1e5,
          unit: "bar",
          digits: 2,
        },
        { label: "Mean piston speed", value: a.mean_m_s, unit: "m/s" },
        { label: "Fastest piston speed", value: a.fastest_m_s, unit: "m/s" },
      ],
      warning: !a.assembled
        ? "The links cannot reach each other at this setting"
        : a.strike
          ? "The piston would hit the head at the end of the exhaust stroke"
          : undefined,
    };
  },
  plots(p) {
    const a = state(p);
    const { l, s } = a;
    const angles = Array.from({ length: 121 }, (_, i) => i * 3);
    const below = (t: number) =>
      (pose(l, t * deg).height_m - s.firingTop.height_m) * 1000;
    const speed = (t: number) => pistonRate(l, t * deg) * a.omega;
    const throws = Array.from({ length: 61 }, (_, i) => i * 2.5);
    const gains = throws.map((x) => {
      const t = strokes({ ...l, throw_m: (fitted.throw_m * x) / 100 });
      const ratio =
        t.compression_m > 0
          ? 1 + ((p.cr - 1) * t.expansion_m) / t.compression_m
          : 1;
      return {
        x,
        y: 100 * idealCycle(p.cr, ratio, p.heat * 1000).efficiency,
      };
    });
    return [
      {
        title: "Piston position, two revolutions overlaid",
        axis: "Crank angle (°)",
        unit: "mm",
        lines: [
          {
            label: "0–360°",
            points: angles.map((x) => ({ x, y: below(x) })),
          },
          {
            label: "360–720°",
            points: angles.map((x) => ({ x, y: below(x + 360) })),
          },
        ],
      },
      {
        title: "Piston speed, two revolutions overlaid",
        axis: "Crank angle (°)",
        unit: "m/s",
        lines: [
          {
            label: "0–360°",
            points: angles.map((x) => ({ x, y: speed(x) })),
          },
          {
            label: "360–720°",
            points: angles.map((x) => ({ x, y: speed(x + 360) })),
          },
        ],
      },
      {
        title: "Ideal efficiency against eccentric throw",
        axis: "Throw (%)",
        unit: "%",
        lines: [
          { label: "Linkage", points: gains },
          {
            label: "Equal strokes",
            points: throws.map((x) => ({ x, y: 100 * a.otto.efficiency })),
          },
        ],
        marker: { x: p.throw, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const a = state(p);
    const { l, s } = a;
    // Two crank turns make one cycle, so the frame loops on an even count.
    const turns = 2 * Math.max(1, Math.round(p.speed / 2500));
    const theta = 2 * Math.PI * turns * phase;
    const j = pose(l, theta);
    // The engine lies on its side: model y runs to the right and model x
    // runs down the frame.
    const k = 620; // scene units per metre
    const to = ([x, y]: Vec): Vec => [-22 + k * y, 3 - k * x];
    const half = fitted.bore_m / 2,
      crown = 0.014, // piston pin to crown, drawing only
      skirt = 0.016;
    const head = s.firingTop.height_m + crown + a.clearance_m;
    const inBore = (height_m: number, side: number): Vec =>
      to([l.offset_m + side * half, height_m]);
    // Strokes change at the piston's own dead centres, which sit a few
    // degrees from the quarter points of the cycle.
    const cycle = 4 * Math.PI;
    const past = (angle: number) =>
      (((angle - s.exchangeTop.angle) % cycle) + cycle) % cycle;
    const stroke =
      past(theta) < past(s.intakeBottom.angle)
        ? 0
        : past(theta) < past(s.firingTop.angle)
          ? 1
          : past(theta) < past(s.expansionBottom.angle)
            ? 2
            : 3;
    const degrees = Math.round(theta / deg) % 720;
    const mark = (height_m: number, label: string, row: number, tone: Tone) => {
      const upper = inBore(height_m + crown, -1),
        lower = inBore(height_m + crown, 1);
      const y = upper[1] + 4 + 6 * row;
      return [
        line([lower, [upper[0], y - 1]], {
          stroke: tone,
          dash: true,
          width: 0.6,
        }),
        text([upper[0], y + 1], label, tone, 4),
      ];
    };
    const pinAt = to(j.piston);
    const corner = to(j.joint),
      hub = to([0, 0]),
      shaft = to(l.pivot_m);
    const middle: Vec = [
      (to(j.pin)[0] + corner[0] + to(j.swing)[0]) / 3,
      (to(j.pin)[1] + corner[1] + to(j.swing)[1]) / 3,
    ];
    return [
      // The gas above the piston, coloured by stroke.
      polygon(
        [
          inBore(j.height_m + crown, -1),
          inBore(j.height_m + crown, 1),
          inBore(head, 1),
          inBore(head, -1),
        ],
        { fill: strokeTones[stroke], opacity: 0.4 },
      ),
      // Cylinder walls and head.
      line([inBore(0.05, -1), inBore(head, -1), inBore(head, 1)], {
        width: 1.6,
      }),
      line([inBore(0.05, 1), inBore(head, 1)], { width: 1.6 }),
      ...mark(s.expansionBottom.height_m, "expansion BDC", 1, "hot"),
      ...mark(s.intakeBottom.height_m, "intake BDC", 0, "cool"),
      ...mark(s.firingTop.height_m, "TDC", 0, "muted"),
      // Crank web and arm.
      circle(hub, k * l.crank_m + 3.5, { fill: "dark", stroke: "metal" }),
      line([hub, to(j.pin)], { width: 2.6 }),
      // Eccentric shaft. The sheave is centred on the moving pin and always
      // covers the shaft centre.
      circle(to(j.eccentric), k * l.throw_m + 3.5, {
        fill: "dark",
        stroke: "metal",
      }),
      circle(shaft, 2, { fill: "metal" }),
      line([to(j.swing), to(j.eccentric)], { width: 2.2 }),
      // The triangular link on the crank pin.
      polygon([to(j.pin), corner, to(j.swing)], {
        fill: "accent",
        opacity: 0.6,
        stroke: "accent",
        width: 1.2,
      }),
      line([corner, pinAt], { width: 2.4 }),
      polygon(
        [
          inBore(j.height_m + crown, -1),
          inBore(j.height_m + crown, 1),
          inBore(j.height_m - skirt, 1),
          inBore(j.height_m - skirt, -1),
        ],
        { fill: "metal" },
      ),
      ...[j.pin, j.joint, j.swing, j.eccentric, j.piston].map((v) =>
        circle(to(v), 1.5, { fill: "dark", stroke: "metal", width: 0.6 }),
      ),
      circle(hub, 1.6, { fill: "metal" }),
      // Piston velocity along the bore.
      arrow(
        pinAt,
        [
          pinAt[0] +
            (16 * pistonRate(l, theta) * a.omega) /
              Math.max(a.fastest_m_s, 1e-9),
          pinAt[1],
        ],
        "force",
      ),
      text(
        [hub[0] - k * l.crank_m - 6, hub[1] - 1.5],
        "crank",
        "muted",
        4,
        "end",
      ),
      line(
        [
          [-60, 31],
          [middle[0], middle[1]],
        ],
        { stroke: "accent", width: 0.4, opacity: 0.6 },
      ),
      text([-60, 33], "trigonal link", "accent", 4, "end"),
      text(
        [
          (to(j.swing)[0] + to(j.eccentric)[0]) / 2,
          (to(j.swing)[1] + to(j.eccentric)[1]) / 2 - 7,
        ],
        "swing rod",
        "muted",
        4,
      ),
      text(
        [-96, -55],
        "eccentric shaft, half crank speed",
        "muted",
        4,
        "start",
      ),
      text(
        [-96, 50],
        `${strokeNames[stroke]} · crank ${degrees}°`,
        strokeTones[stroke],
        5.5,
        "start",
      ),
    ];
  },
  checks(p) {
    const { l, s } = state(p);
    const area = (Math.PI / 4) * fitted.bore_m ** 2;
    // The survey's figures, from the fitted linkage and a search on piston
    // height that does not use the velocity equations.
    const f = strokes(fittedLinkage, centreByHeight);
    const intake_cm3 = f.intake_m * area * 1e6,
      expansion_cm3 = f.expansion_m * area * 1e6;
    let repeat720 = 0,
      repeat360 = 0,
      lengthError = 0,
      powerError = 0,
      powerScale = 0;
    const third = Math.sqrt(
      l.toRod_m ** 2 +
        l.toSwing_m ** 2 -
        2 * l.toRod_m * l.toSwing_m * Math.cos(l.linkAngle),
    );
    for (let i = 0; i < 144; i++) {
      const t = i * 5 * deg;
      const h = pose(fittedLinkage, t).height_m;
      repeat720 = Math.max(
        repeat720,
        Math.abs(pose(fittedLinkage, t + 4 * Math.PI).height_m - h),
      );
      repeat360 = Math.max(
        repeat360,
        Math.abs(pose(fittedLinkage, t + 2 * Math.PI).height_m - h),
      );
      const j = pose(l, t);
      const length = (a: Vec, b: Vec) => Math.hypot(...sub(a, b));
      lengthError = Math.max(
        lengthError,
        Math.abs(length(j.swing, j.eccentric) - l.swing_m),
        Math.abs(length(j.joint, j.piston) - l.rod_m),
        Math.abs(length(j.joint, j.swing) - third),
        Math.abs(length(j.pin, [0, 0]) - l.crank_m),
      );
      // Central difference of position, independent of the statics.
      const step = 1e-5;
      const slope =
        (pose(l, t + step).height_m - pose(l, t - step).height_m) / (2 * step);
      const torque = shaftTorques(l, t, 1);
      powerError = Math.max(
        powerError,
        Math.abs(torque.crank_Nm + torque.eccentric_Nm / 2 + slope),
      );
      powerScale = Math.max(powerScale, Math.abs(slope));
    }
    const search = strokes(l, centreByHeight);
    const turned = strokes({ ...l, phase: l.phase + Math.PI });
    const closed = idealCycle(
      p.cr,
      1 + ((p.cr - 1) * s.expansion_m) / s.compression_m,
      p.heat * 1000,
    ).work_J_kg;
    const traced = tracedWork_J_kg(l, p.cr, p.heat * 1000);
    return [
      check(
        "Honda’s GFV110 has 110 cm³ intake and 163 cm³ expansion swept volumes. The fitted linkage reproduces the 1.48 ratio and the full 720° repeat.",
        near(intake_cm3, 110, 1e-6) &&
          near(expansion_cm3, 163, 1e-6) &&
          repeat720 < 1e-12 &&
          repeat360 > 0.01,
        `Fitted dimensions give ${intake_cm3.toFixed(2)} and ${expansion_cm3.toFixed(2)} cm³, ratio ${f.ratio.toFixed(3)}. Piston height repeats within ${(repeat720 * 1e9).toFixed(3)} nm after 720° and differs by up to ${(repeat360 * 1000).toFixed(1)} mm after 360°.`,
      ),
      check(
        "Dead centres from the loop-closure velocity match a direct search on piston height",
        near(s.intake_m, search.intake_m, 1e-9) &&
          near(s.expansion_m, search.expansion_m, 1e-9) &&
          Math.abs(s.firingTop.angle - search.firingTop.angle) < 1e-5,
        `Intake ${(s.intake_m * 1000).toFixed(4)} against ${(search.intake_m * 1000).toFixed(4)} mm. Expansion ${(s.expansion_m * 1000).toFixed(4)} against ${(search.expansion_m * 1000).toFixed(4)} mm.`,
      ),
      check(
        "Every link keeps its length through both revolutions",
        lengthError < 1e-12,
        `Swing rod, connecting rod, crank and the third side of the link stay within ${(lengthError * 1e9).toFixed(3)} nm at 144 crank angles.`,
      ),
      check(
        "Link-by-link statics give the same shaft work as gas force times piston travel",
        powerError < 1e-7 * Math.max(powerScale, l.crank_m),
        `For 1 N on the piston, crank torque plus half the eccentric torque differs from the piston’s travel per radian by at most ${(powerError * 1e9).toFixed(3)} nN·m. The largest value is ${(powerScale * 1000).toFixed(2)} mN·m.`,
      ),
      check(
        "Turning the eccentric half a turn swaps the short and long strokes",
        near(turned.intake_m, s.expansion_m, 1e-9) &&
          near(turned.expansion_m, s.intake_m, 1e-9) &&
          near(turned.compression_m, s.exhaust_m, 1e-9),
        `Shifted intake ${(turned.intake_m * 1000).toFixed(3)} mm equals this expansion ${(s.expansion_m * 1000).toFixed(3)} mm, and the reverse: ${(turned.expansion_m * 1000).toFixed(3)} and ${(s.intake_m * 1000).toFixed(3)} mm.`,
      ),
      check(
        "Work from ∮p dV along the piston’s motion equals heat added minus heat rejected",
        near(closed, traced, 1e-6),
        `${(traced / 1000).toFixed(3)} kJ/kg traced against ${(closed / 1000).toFixed(3)} kJ/kg from the heat balance.`,
      ),
    ];
  },
};

export { state as expansionState };
