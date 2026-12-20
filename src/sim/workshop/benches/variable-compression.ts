import { arcPoints, arrow, circle, line, polygon, text } from "../shapes";
import {
  check,
  control,
  near,
  type Bench,
  type Params,
  type Vec,
} from "../types";

// A variable-compression multi-link. A lower link rides on the crank pin.
// One end carries the upper link to the piston. The other end hangs on a
// control link whose foot sits on an eccentric of the control shaft. The
// actuator turns that shaft and holds it while the engine runs. The crank
// centre is the origin, the cylinder axis is parallel to y and the crank
// angle is measured from that axis in the direction of rotation.
export type Linkage = {
  crank_m: number; // crank radius
  toUpper_m: number; // crank pin to the upper-link joint on the lower link
  toControl_m: number; // crank pin to the control-link joint
  linkAngle: number; // angle at the crank pin from control joint to upper joint
  upper_m: number; // upper link, lower link to piston pin
  control_m: number; // control link
  shaft_m: Vec; // control shaft centre
  offset_m: number; // cylinder axis x
  throw_m: number; // control shaft eccentric radius
  head_m: number; // piston pin height at which the crown would meet the head
};

const deg = Math.PI / 180;

// Assumed layout and bore. None of these lengths is Nissan's.
export const layout = {
  crank_m: 0.024,
  toUpper_m: 0.06,
  toControl_m: 0.06,
  linkAngle: 150 * deg,
  upper_m: 0.14,
  control_m: 0.11,
  shaft_m: [0.055, -0.1] as Vec,
  offset_m: -0.053,
};
const bore_m = 0.08; // assumed
const travel = 90 * deg; // assumed control shaft travel
// Fitted by fitControl(layout): the head height gives 8:1 at one end of
// the actuator travel and the eccentric throw gives 14:1 at the other.
export const fitted = {
  throw_m: 0.006600766154186819,
  head_m: 0.21520653907914358,
};
export const fittedLinkage: Linkage = { ...layout, ...fitted };
const low = 8,
  high = 14; // the range Nissan quotes

// Actuator position in percent to control shaft angle. At 0% the control
// link foot is highest, which lowers the piston.
export const shaftAngle = (setting: number) =>
  travel / 2 - (travel * setting) / 100;

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]];
const cross = (a: Vec, b: Vec) => a[0] * b[1] - a[1] * b[0];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1];

// Closed-form position. The control joint is where a circle about the
// crank pin meets one about the eccentric pin, always on the same side.
// The upper joint follows by rotating the lower link, and the piston pin by
// dropping the upper link onto the cylinder axis.
export function pose(l: Linkage, alpha: number, theta: number) {
  const pin: Vec = [-l.crank_m * Math.sin(theta), l.crank_m * Math.cos(theta)];
  const foot: Vec = [
    l.shaft_m[0] + l.throw_m * Math.cos(alpha),
    l.shaft_m[1] + l.throw_m * Math.sin(alpha),
  ];
  const [dx, dy] = sub(foot, pin);
  const d = Math.hypot(dx, dy) || 1e-12;
  const along =
    (d * d + l.toControl_m * l.toControl_m - l.control_m * l.control_m) /
    (2 * d);
  const reach = l.toControl_m * l.toControl_m - along * along;
  const h = Math.sqrt(Math.max(0, reach));
  const hang: Vec = [
    pin[0] + (along * dx - h * dy) / d,
    pin[1] + (along * dy + h * dx) / d,
  ];
  const scale = l.toControl_m > 0 ? l.toUpper_m / l.toControl_m : 0;
  const c = Math.cos(l.linkAngle) * scale,
    s = Math.sin(l.linkAngle) * scale;
  const [ux, uy] = sub(hang, pin);
  const joint: Vec = [pin[0] + ux * c - uy * s, pin[1] + ux * s + uy * c];
  const gap = l.upper_m * l.upper_m - (l.offset_m - joint[0]) ** 2;
  const piston: Vec = [l.offset_m, joint[1] + Math.sqrt(Math.max(0, gap))];
  return {
    pin,
    foot,
    hang,
    joint,
    piston,
    height_m: piston[1],
    assembled: reach >= 0 && gap > 0,
  };
}

// Piston height change per radian of crank with the control shaft held,
// from differentiating the loop-closure constraints. It never differences
// two positions.
export function pistonRate(l: Linkage, alpha: number, theta: number) {
  const s = pose(l, alpha, theta);
  const pinRate: Vec = [
    -l.crank_m * Math.cos(theta),
    -l.crank_m * Math.sin(theta),
  ];
  // The control joint keeps its distance from the crank pin and the foot.
  const a = sub(s.hang, s.pin),
    b = sub(s.hang, s.foot);
  const det = cross(a, b);
  const drop = s.piston[1] - s.joint[1];
  if (Math.abs(det) < 1e-18 || drop <= 0) return 0;
  const ra = dot(a, pinRate);
  const hangRate: Vec = [(ra * b[1]) / det, (-ra * b[0]) / det];
  const spin = cross(a, sub(hangRate, pinRate)) / dot(a, a);
  const arm = sub(s.joint, s.pin);
  const jointRate: Vec = [
    pinRate[0] - spin * arm[1],
    pinRate[1] + spin * arm[0],
  ];
  return jointRate[1] + ((l.offset_m - s.joint[0]) * jointRate[0]) / drop;
}

type Centre = { angle: number; height_m: number };

function centre(l: Linkage, alpha: number, about: number, top: boolean) {
  let best = about,
    extreme = -Infinity;
  for (let i = -90; i < 90; i++) {
    const value = (top ? 1 : -1) * pose(l, alpha, about + i * deg).height_m;
    if (value > extreme) [extreme, best] = [value, about + i * deg];
  }
  let from = best - deg,
    to = best + deg;
  for (let i = 0; i < 60; i++) {
    const mid = (from + to) / 2;
    if (pistonRate(l, alpha, mid) > 0 === top) from = mid;
    else to = mid;
  }
  const angle = (from + to) / 2;
  return { angle, height_m: pose(l, alpha, angle).height_m };
}

// The same extreme found from piston height alone, by golden section.
function centreByHeight(
  l: Linkage,
  alpha: number,
  about: number,
  top: boolean,
): Centre {
  const f = (t: number) => (top ? -1 : 1) * pose(l, alpha, t).height_m;
  let best = about;
  for (let i = -90; i < 90; i++)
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
  const angle = (from + to) / 2;
  return { angle, height_m: pose(l, alpha, angle).height_m };
}

// Cylinder volume per unit piston area is the gap between crown and head.
// The compression ratio is the largest gap over the smallest.
export function compression(l: Linkage, alpha: number, find = centre) {
  const top = find(l, alpha, 0, true),
    bottom = find(l, alpha, Math.PI, false);
  const clearance_m = l.head_m - top.height_m;
  return {
    top,
    bottom,
    stroke_m: top.height_m - bottom.height_m,
    clearance_m,
    ratio: clearance_m > 0 ? (l.head_m - bottom.height_m) / clearance_m : 0,
  };
}

// For each trial throw the head height follows from the low ratio at 0%.
// Bisection on the throw then meets the high ratio at 100%.
export function fitControl(shape: Omit<Linkage, "throw_m" | "head_m">) {
  const trial = (throw_m: number) => {
    const l = { ...shape, throw_m, head_m: 1 };
    const a = compression(l, shaftAngle(0)),
      b = compression(l, shaftAngle(100));
    const head_m = (low * a.top.height_m - a.bottom.height_m) / (low - 1);
    const clearance = head_m - b.top.height_m;
    return {
      head_m,
      miss: clearance > 0 ? (head_m - b.bottom.height_m) / clearance - high : 1,
    };
  };
  let small = 0,
    large = 0.4 * shape.crank_m;
  for (let i = 0; i < 60; i++) {
    const mid = (small + large) / 2;
    if (trial(mid).miss < 0) small = mid;
    else large = mid;
  }
  const throw_m = (small + large) / 2;
  return { throw_m, head_m: trial(throw_m).head_m };
}

// Static balance of massless links under a force pushing the piston down
// the bore. Returns the torques the linkage puts on the crank and on the
// control shaft, and the tension in the two links.
export function shaftTorques(
  l: Linkage,
  alpha: number,
  theta: number,
  force_N: number,
) {
  const s = pose(l, alpha, theta);
  const drop = s.piston[1] - s.joint[1];
  // The upper link carries force only along its length.
  const upper = sub(s.joint, s.piston);
  const k = drop > 0 ? force_N / drop : 0;
  const onJoint: Vec = [upper[0] * k, upper[1] * k];
  // So does the control link. Moments about the crank pin set its size.
  const along = sub(s.hang, s.foot);
  const lever = cross(sub(s.hang, s.pin), along);
  const m =
    Math.abs(lever) > 1e-18 ? -cross(sub(s.joint, s.pin), onJoint) / lever : 0;
  const onHang: Vec = [along[0] * m, along[1] * m];
  return {
    crank_Nm: cross(s.pin, [onJoint[0] + onHang[0], onJoint[1] + onHang[1]]),
    control_Nm: -cross(sub(s.foot, l.shaft_m), onHang),
    upper_N: -k * l.upper_m, // negative in compression
    control_N: -m * l.control_m,
  };
}

const gamma = 1.4; // assumed, cold air
const loadAngle = 15 * deg; // assumed crank angle of peak pressure after TDC

const linkageOf = (p: Params): Linkage => ({
  ...fittedLinkage,
  throw_m: (fitted.throw_m * p.throw) / 100,
});

function analyse(p: Params) {
  const l = linkageOf(p);
  const alpha = shaftAngle(p.setting);
  const now = compression(l, alpha);
  const ends = [compression(l, shaftAngle(0)), compression(l, shaftAngle(100))];
  const area_m2 = (Math.PI / 4) * bore_m ** 2;
  const omega = (p.speed * Math.PI) / 30;
  let fastest = 0,
    hardest = 0,
    assembled = true;
  for (let i = 0; i < 360; i++) {
    const t = i * deg;
    fastest = Math.max(fastest, Math.abs(pistonRate(l, alpha, t)));
    hardest = Math.max(
      hardest,
      Math.abs(
        pistonRate(l, alpha, t + 1e-4) - pistonRate(l, alpha, t - 1e-4),
      ) / 2e-4,
    );
    assembled &&= pose(l, alpha, t).assembled;
  }
  const force_N = p.pressure * 1e5 * area_m2;
  const load = shaftTorques(l, alpha, now.top.angle + loadAngle, force_N);
  return {
    l,
    alpha,
    now,
    ends,
    area_m2,
    omega,
    assembled,
    force_N,
    load,
    fastest_m_s: fastest * omega,
    peak_m_s2: hardest * omega * omega,
    efficiency: now.ratio > 0 ? 1 - now.ratio ** (1 - gamma) : 0,
  };
}

// The drawing asks for the same analysis on every frame.
let memoKey = "",
  memo: ReturnType<typeof analyse> | undefined;
function state(p: Params) {
  const key = [p.setting, p.throw, p.speed, p.pressure].join();
  if (key !== memoKey || !memo) [memoKey, memo] = [key, analyse(p)];
  return memo;
}

export const variableCompression: Bench = {
  id: "variable-compression",
  name: "Variable-compression linkage",
  family: "Heat engines and cycles",
  question:
    "How does turning one control shaft change an engine’s compression ratio while it runs?",
  summary:
    "Move the linkage actuator and track both dead centres on the cutaway. The top one moves against a small clearance, so a few millimetres take the compression ratio from 8:1 to 14:1.",
  source: {
    label: "Nissan · VC-Turbo engine",
    url: "https://www2.nissan-global.com/EN/INNOVATION/TECHNOLOGY/ARCHIVE/VC_TURBO_ENGINE/",
  },
  limits: [
    "Geometry alone cannot predict knock. The bench reports the ratio a setting gives, not whether an engine could run at it.",
    "Only the 8:1 to 14:1 range comes from Nissan. The link lengths, bore and actuator travel are assumed, and the eccentric throw and head height are fitted to that range.",
    "The chamber is a flat disc above the piston, and the control shaft angle is set directly. The actuator arm and its reduction gear are not modelled.",
    "Link forces are static with massless links. Inertia, friction and the pressure history through the cycle are left out.",
  ],
  controls: [
    {
      title: "Actuator",
      items: [
        control("setting", "Actuator position", 50, 0, 100, "%", 1),
        control("throw", "Control shaft throw", 100, 50, 150, "% of fitted", 5),
      ],
    },
    {
      title: "Engine",
      items: [
        control("speed", "Crank speed", 3000, 1000, 6000, "rpm", 100),
        control("pressure", "Peak cylinder pressure", 80, 20, 140, "bar", 5),
      ],
    },
  ],
  solve(p) {
    const a = state(p);
    const { now, ends } = a;
    const mm = 1000;
    return {
      readings: [
        { label: "Compression ratio", value: now.ratio, unit: ":1", digits: 2 },
        {
          label: "Top dead centre above the 8:1 end",
          value: (now.top.height_m - ends[0].top.height_m) * mm,
          unit: "mm",
          digits: 2,
        },
        {
          label: "Bottom dead centre above the 8:1 end",
          value: (now.bottom.height_m - ends[0].bottom.height_m) * mm,
          unit: "mm",
          digits: 2,
        },
        { label: "Stroke", value: now.stroke_m * mm, unit: "mm", digits: 2 },
        {
          label: "Clearance under the head",
          value: now.clearance_m * mm,
          unit: "mm",
          digits: 2,
        },
        {
          label: "Swept volume",
          value: now.stroke_m * a.area_m2 * 1e6,
          unit: "cm³",
        },
        {
          label: "Clearance volume",
          value: now.clearance_m * a.area_m2 * 1e6,
          unit: "cm³",
        },
        {
          label: "Top dead centre crank angle",
          value: now.top.angle / deg,
          unit: "°",
          digits: 2,
        },
        {
          label: "Ideal air-cycle efficiency",
          value: a.efficiency * 100,
          unit: "%",
        },
        {
          label: "Mean piston speed",
          value: (now.stroke_m * p.speed) / 30,
          unit: "m/s",
          digits: 2,
        },
        {
          label: "Peak piston acceleration",
          value: a.peak_m_s2,
          unit: "m/s²",
          digits: 0,
        },
        {
          label: "Gas force at peak pressure",
          value: a.force_N / 1000,
          unit: "kN",
        },
        {
          label: "Control link load",
          value: a.load.control_N / 1000,
          unit: "kN",
          digits: 2,
        },
        {
          label: "Torque to hold the control shaft",
          value: Math.abs(a.load.control_Nm),
          unit: "N·m",
        },
      ],
      warning: !a.assembled
        ? "The links cannot reach each other at this setting"
        : now.clearance_m <= 0
          ? "The piston would hit the head at this setting"
          : undefined,
    };
  },
  plots(p) {
    const { l, alpha, ends } = state(p);
    const settings = Array.from({ length: 51 }, (_, i) => i * 2);
    const sweep = settings.map((x) => compression(l, shaftAngle(x)));
    const angles = Array.from({ length: 121 }, (_, i) => i * 3);
    const gap = (a: number, t: number) =>
      Math.max(0, l.head_m - pose(l, a, t * deg).height_m) * 1000;
    return [
      {
        title: "Compression ratio against actuator position",
        axis: "Actuator position (%)",
        unit: ":1",
        lines: [
          {
            label: "Compression ratio",
            points: settings.map((x, i) => ({ x, y: sweep[i].ratio })),
          },
        ],
        marker: { x: p.setting, label: "Now" },
      },
      {
        title: "Dead centres against actuator position",
        axis: "Actuator position (%)",
        unit: "mm",
        lines: [
          {
            label: "Top rises",
            points: settings.map((x, i) => ({
              x,
              y: (sweep[i].top.height_m - ends[0].top.height_m) * 1000,
            })),
          },
          {
            label: "Bottom rises",
            points: settings.map((x, i) => ({
              x,
              y: (sweep[i].bottom.height_m - ends[0].bottom.height_m) * 1000,
            })),
          },
        ],
        marker: { x: p.setting, label: "Now" },
      },
      {
        title: "Gap between piston crown and head",
        axis: "Crank (°)",
        unit: "mm",
        lines: [
          {
            label: "Now",
            points: angles.map((x) => ({ x, y: gap(alpha, x) })),
          },
          {
            label: "0%",
            points: angles.map((x) => ({ x, y: gap(shaftAngle(0), x) })),
          },
          {
            label: "100%",
            points: angles.map((x) => ({ x, y: gap(shaftAngle(100), x) })),
          },
        ],
      },
    ];
  },
  draw(p, phase) {
    const a = state(p);
    const { l, alpha, now, ends } = a;
    const turns = Math.max(1, Math.round(p.speed / 1500));
    const theta = 2 * Math.PI * turns * phase;
    const j = pose(l, alpha, theta);
    // The engine lies on its side: model y runs to the right and model x
    // runs down the frame.
    const k = 450; // scene units per metre
    const to = ([x, y]: Vec): Vec => [-32 + k * y, -4 - k * x];
    const half = bore_m / 2,
      crown = 0.03, // piston pin to crown, drawing only
      skirt = 0.022;
    const head = l.head_m + crown;
    const inBore = (height_m: number, side: number): Vec =>
      to([l.offset_m + side * half, height_m]);
    const band = (from_m: number, to_m: number) =>
      polygon(
        [
          inBore(from_m + crown, -1),
          inBore(from_m + crown, 1),
          inBore(to_m + crown, 1),
          inBore(to_m + crown, -1),
        ],
        { fill: "good", opacity: 0.35 },
      );
    const mark = (height_m: number, label: string) => {
      const upper = inBore(height_m + crown, -1),
        lower = inBore(height_m + crown, 1);
      return [
        line([lower, [upper[0], upper[1] + 4]], {
          stroke: "muted",
          dash: true,
          width: 0.6,
        }),
        text([upper[0], upper[1] + 6], label, "muted", 4),
      ];
    };
    const hub = to([0, 0]),
      shaft = to(l.shaft_m),
      pinAt = to(j.piston);
    const firing = Math.cos(theta - now.top.angle) > 0.94;
    const middle: Vec = [
      (to(j.pin)[0] + to(j.joint)[0] + to(j.hang)[0]) / 3,
      (to(j.pin)[1] + to(j.joint)[1] + to(j.hang)[1]) / 3,
    ];
    return [
      // The gas above the piston.
      polygon(
        [
          inBore(j.height_m + crown, -1),
          inBore(j.height_m + crown, 1),
          inBore(head, 1),
          inBore(head, -1),
        ],
        { fill: firing ? "hot" : "gas", opacity: 0.4 },
      ),
      // The range each dead centre covers over the actuator travel.
      band(ends[0].top.height_m, ends[1].top.height_m),
      band(ends[0].bottom.height_m, ends[1].bottom.height_m),
      // Cylinder walls and head.
      line([inBore(0.085, -1), inBore(head, -1), inBore(head, 1)], {
        width: 1.6,
      }),
      line([inBore(0.085, 1), inBore(head, 1)], { width: 1.6 }),
      ...mark(now.top.height_m, "TDC"),
      ...mark(now.bottom.height_m, "BDC"),
      // Crank web and arm.
      circle(hub, k * l.crank_m + 3.5, { fill: "dark", stroke: "metal" }),
      line([hub, to(j.pin)], { width: 2.6 }),
      // Control shaft, its eccentric and the arc the actuator can cover.
      line(
        arcPoints(
          shaft,
          k * l.throw_m + 12,
          shaftAngle(0) - Math.PI / 2,
          shaftAngle(100) - Math.PI / 2,
        ),
        { stroke: "good", width: 1.2 },
      ),
      line(
        [
          shaft,
          [
            shaft[0] + (k * l.throw_m + 14) * Math.sin(alpha),
            shaft[1] - (k * l.throw_m + 14) * Math.cos(alpha),
          ],
        ],
        { stroke: "good", width: 1.8 },
      ),
      circle(to(j.foot), k * l.throw_m + 3, { fill: "dark", stroke: "metal" }),
      circle(shaft, 1.8, { fill: "metal" }),
      line([to(j.hang), to(j.foot)], { width: 2.2 }),
      // The lower link on the crank pin.
      polygon([to(j.pin), to(j.joint), to(j.hang)], {
        fill: "accent",
        opacity: 0.6,
        stroke: "accent",
        width: 1.2,
      }),
      line([to(j.joint), pinAt], { width: 2.4 }),
      polygon(
        [
          inBore(j.height_m + crown, -1),
          inBore(j.height_m + crown, 1),
          inBore(j.height_m - skirt, 1),
          inBore(j.height_m - skirt, -1),
        ],
        { fill: "metal" },
      ),
      ...[j.pin, j.joint, j.hang, j.foot, j.piston].map((v) =>
        circle(to(v), 1.5, { fill: "dark", stroke: "metal", width: 0.6 }),
      ),
      circle(hub, 1.6, { fill: "metal" }),
      // Piston velocity along the bore.
      arrow(
        pinAt,
        [
          pinAt[0] +
            (14 * pistonRate(l, alpha, theta) * a.omega) /
              Math.max(a.fastest_m_s, 1e-9),
          pinAt[1],
        ],
        "force",
      ),
      line([[-56, 26], middle], { stroke: "accent", width: 0.4, opacity: 0.6 }),
      text([-57, 25], "lower link", "accent", 4, "end"),
      text(
        [
          0.75 * to(j.hang)[0] + 0.25 * to(j.foot)[0],
          0.75 * to(j.hang)[1] + 0.25 * to(j.foot)[1] - 8,
        ],
        "control link",
        "muted",
        4,
      ),
      text([-96, -14], "control shaft", "muted", 4, "start"),
      text([-96, -55], `actuator at ${p.setting}%`, "good", 4, "start"),
      text(
        [-96, 50],
        `Compression ratio ${now.ratio.toFixed(1)}:1`,
        "accent",
        5.5,
        "start",
      ),
      text(
        [96, -55],
        `clearance ${(now.clearance_m * 1000).toFixed(1)} mm · stroke ${(now.stroke_m * 1000).toFixed(1)} mm`,
        "muted",
        4.5,
        "end",
      ),
    ];
  },
  checks(p) {
    const { l, alpha, now } = state(p);
    // Largest and smallest gap from a search on piston height alone.
    const search = compression(l, alpha, centreByHeight);
    const lowEnd = compression(fittedLinkage, shaftAngle(0), centreByHeight),
      highEnd = compression(fittedLinkage, shaftAngle(100), centreByHeight);
    let lengthError = 0,
      powerError = 0,
      powerScale = 0;
    const third = Math.sqrt(
      l.toUpper_m ** 2 +
        l.toControl_m ** 2 -
        2 * l.toUpper_m * l.toControl_m * Math.cos(l.linkAngle),
    );
    const length = (a: Vec, b: Vec) => Math.hypot(...sub(a, b));
    const step = 1e-5;
    for (let i = 0; i < 72; i++) {
      const t = i * 5 * deg;
      const j = pose(l, alpha, t);
      lengthError = Math.max(
        lengthError,
        Math.abs(length(j.hang, j.foot) - l.control_m),
        Math.abs(length(j.joint, j.piston) - l.upper_m),
        Math.abs(length(j.joint, j.hang) - third),
        Math.abs(length(j.pin, [0, 0]) - l.crank_m),
      );
      // Central difference of position, independent of the statics.
      const slope =
        (pose(l, alpha, t + step).height_m -
          pose(l, alpha, t - step).height_m) /
        (2 * step);
      powerError = Math.max(
        powerError,
        Math.abs(shaftTorques(l, alpha, t, 1).crank_Nm + slope),
      );
      powerScale = Math.max(powerScale, Math.abs(slope));
    }
    // How far the actuator moves each dead centre, per radian of shaft.
    const moved = (top: boolean) => {
      const at = (a: number) =>
        compression(l, a)[top ? "top" : "bottom"].height_m;
      return (at(alpha + step) - at(alpha - step)) / (2 * step);
    };
    const hold = (top: boolean) =>
      -shaftTorques(l, alpha, (top ? now.top : now.bottom).angle, 1).control_Nm;
    let monotonic = true,
      previous = compression(l, shaftAngle(0)).ratio;
    for (let i = 1; i <= 50; i++) {
      const next = compression(l, shaftAngle(2 * i)).ratio;
      monotonic &&= next > previous;
      previous = next;
    }
    // Stroke as the integral of the loop-closure velocity over the down
    // stroke, by Simpson's rule.
    const n = 400,
      span = now.bottom.angle - now.top.angle;
    let integral = 0;
    for (let i = 0; i <= n; i++)
      integral +=
        pistonRate(l, alpha, now.top.angle + (span * i) / n) *
        (i === 0 || i === n ? 1 : i % 2 ? 4 : 2);
    integral *= -span / (3 * n);
    const mm = (v: number) => (v * 1000).toFixed(3);
    return [
      check(
        "Compute compression ratio from maximum and minimum cylinder volumes at each setting. The fitted linkage spans 8:1 to 14:1.",
        near(now.ratio, search.ratio, 1e-9) &&
          near(lowEnd.ratio, low, 1e-9) &&
          near(highEnd.ratio, high, 1e-9),
        `Here ${now.ratio.toFixed(3)}:1 from velocity zeros and ${search.ratio.toFixed(3)}:1 from a search on piston height. With the fitted throw the ends of the travel give ${lowEnd.ratio.toFixed(3)}:1 and ${highEnd.ratio.toFixed(3)}:1.`,
      ),
      check(
        "Every link keeps its length through the revolution",
        lengthError < 1e-12,
        `Control link, upper link, crank and the third side of the lower link stay within ${(lengthError * 1e9).toFixed(3)} nm at 72 crank angles.`,
      ),
      check(
        "Link-by-link statics give the same crank work as gas force times piston travel",
        powerError < 1e-7 * Math.max(powerScale, l.crank_m),
        `For 1 N on the piston, crank torque differs from the piston’s travel per radian by at most ${(powerError * 1e9).toFixed(3)} nN·m. The largest value is ${(powerScale * 1000).toFixed(2)} mN·m.`,
      ),
      check(
        "The torque on the held control shaft equals how far the actuator moves each dead centre",
        near(hold(true), moved(true), 1e-6, 1e-9) &&
          near(hold(false), moved(false), 1e-6, 1e-9),
        `Top: ${mm(hold(true))} mN·m per newton against ${mm(moved(true))} mm per radian. Bottom: ${mm(hold(false))} against ${mm(moved(false))}.`,
      ),
      check(
        "Each actuator position gives one compression ratio",
        monotonic,
        `The ratio rises at every 2% step from ${compression(l, shaftAngle(0)).ratio.toFixed(2)}:1 to ${previous.toFixed(2)}:1.`,
      ),
      check(
        "Integrating the loop-closure velocity over the down stroke returns the stroke",
        near(integral, now.stroke_m, 1e-8),
        `${mm(integral)} mm integrated against ${mm(now.stroke_m)} mm between dead centres.`,
      ),
    ];
  },
};

export { state as compressionState, bore_m };
