import { clamp, mod, rad } from "../../common";
import { position } from "../../thermal";
import { arrow, circle, gear, line, polar, rect, text } from "../shapes";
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

// Schmidt isothermal analysis. The gas in the hot space is always at the
// heater temperature and the gas in the cold space at the cooler
// temperature. The regenerator dead volume sits at the log-mean of the two.
// Pressure is uniform, so with a fixed mass m of ideal gas
//   p(θ) = m R / (V_hot/T_hot + V_cold/T_cold + V_dead/T_regen).
// Each layout supplies its own V_hot(θ) and V_cold(θ) from its linkage.
// The cited manual surveys the three layouts and the rhombic drive. The
// kinematics and closed forms below are derived here, not copied from it.
const helium = 8.314462618 / 4.002602e-3; // J/(kg·K), gas constant over molar mass
const heatCapacity = 2.5 * helium; // J/(kg·K), cp of a monatomic gas
const clearanceShare = 0.08; // assumed clearance in each working space, as in the alpha preset
const steps = 720;

export const layouts = ["Alpha, 90° V", "Beta, rhombic drive", "Gamma"];

export type Spaces = { hot: number; cold: number };
export type Linkage = {
  rod: number; // rod length ÷ stroke for the slider-cranks; the rhombic links match
  offset: number; // rhombic drive: crank-centre offset from the yoke end ÷ crank radius
};
export type Charge = {
  swept: number; // m³ swept by each piston or displacer
  dead: number; // m³ in the regenerator
  hot: number; // K
  cold: number; // K
  mass: number; // kg of helium
};

export function regeneratorTemperature(hot: number, cold: number) {
  const span = hot - cold;
  return Math.abs(span) < 1e-9 * hot ? hot : span / Math.log(hot / cold);
}

// Rhombic drive in units of the crank radius. Two geared cranks turn in
// opposite directions, mirrored about the cylinder axis. A link of length
// `link` joins each crank pin to the piston yoke and another to the
// displacer yoke. The pin sits offset + cos θ from the yoke ends sideways
// and sin θ along the axis, so the rigid link puts the yokes at sin θ ± w
// with w = √(link² − (offset + cos θ)²).
export function rhombic(angle: number, link: number, offset: number) {
  const t = angle * rad,
    side = offset + Math.cos(t),
    w = Math.sqrt(link * link - side * side);
  return { side, half: w, piston: Math.sin(t) + w, displacer: Math.sin(t) - w };
}
// The yoke end, crank centre and pin are collinear at each dead centre, so
// the yoke is √((link ± 1)² − offset²) from the crank-centre line.
export const rhombicReach = (link: number, offset: number, sign: 1 | -1) =>
  Math.sqrt((link + sign) ** 2 - offset * offset);
export const rhombicStroke = (link: number, offset: number) =>
  rhombicReach(link, offset, 1) - rhombicReach(link, offset, -1);
// Crank angle at which the displacer is nearest the hot end. The piston
// yoke is nearest the cranks when the crank centre lies on the link line
// between the yoke end and the pin, at cos θ = offset / (link − 1) with
// the pin on the far side. The displacer mirrors the piston,
// y_d(θ) = −y_p(−θ), so it is farthest out at the opposite angle.
const rhombicTop = (link: number, offset: number) =>
  Math.acos(clamp(offset / (link - 1), -1, 1)) / rad;

// Working-space volumes over the swept volume, clearance excluded. θ = 0
// is the smallest hot space in every layout.
export function spaces(layout: number, angle: number, l: Linkage): Spaces {
  if (layout === 1) {
    // Beta: the displacer and the power piston share one bore. The cold
    // space is the gap between them, which is 2 w short of its largest.
    const link = 2 * l.rod,
      stroke = rhombicStroke(link, l.offset),
      at = rhombic(angle + rhombicTop(link, l.offset), link, l.offset),
      widest =
        l.offset <= 1 ? link : Math.sqrt(link * link - (l.offset - 1) ** 2);
    return {
      hot: (-rhombicReach(link, l.offset, -1) - at.displacer) / stroke,
      cold: (2 * (widest - at.half)) / stroke,
    };
  }
  const lead = position(angle, 1, l.rod),
    lag = position(angle - 90, 1, l.rod);
  // Alpha: a hot piston and a cold piston 90° apart. Gamma: a displacer
  // moves gas between the ends of one cylinder and a power piston in a
  // second cylinder, open to the cold end, follows 90° behind.
  return layout === 2
    ? { hot: lead, cold: 1 - lead + lag }
    : { hot: lead, cold: lag };
}

// The same layouts with pure sinusoidal motion, for the closed form.
export const sinusoidal = (layout: number, angle: number): Spaces => {
  const hot = (1 - Math.cos(angle * rad)) / 2,
    lag = (1 - Math.sin(angle * rad)) / 2;
  return layout === 2 ? { hot, cold: 1 - hot + lag } : { hot, cold: lag };
};

type Table = {
  hot: number[];
  cold: number[];
  hotSlope: number[];
  coldSlope: number[];
};
// Volumes and their derivatives with respect to θ (per radian) on a
// uniform grid. The slope uses a five-point periodic difference.
function tabulate(space: (angle: number) => Spaces, n = steps): Table {
  const all = Array.from({ length: n }, (_, i) => space((360 * i) / n));
  const slope = (v: number[]) =>
    v.map(
      (_, i) =>
        (-v[(i + 2) % n] +
          8 * v[(i + 1) % n] -
          8 * v[(i + n - 1) % n] +
          v[(i + n - 2) % n]) /
        ((12 * 2 * Math.PI) / n),
    );
  const hot = all.map((s) => s.hot),
    cold = all.map((s) => s.cold);
  return { hot, cold, hotSlope: slope(hot), coldSlope: slope(cold) };
}

function integrate(t: Table, c: Charge) {
  const n = t.hot.length,
    regen = regeneratorTemperature(c.hot, c.cold),
    mR = c.mass * helium,
    step = (2 * Math.PI) / n;
  const pressure: number[] = [],
    hotMass: number[] = [];
  let hotWork = 0,
    coldWork = 0,
    mean = 0,
    high = 0,
    low = Infinity;
  for (let i = 0; i < n; i++) {
    const hot = c.swept * (clearanceShare + t.hot[i]),
      cold = c.swept * (clearanceShare + t.cold[i]),
      p = mR / (hot / c.hot + cold / c.cold + c.dead / regen);
    // Periodic trapezoid rule on ∮ p dV for each space.
    hotWork += p * c.swept * t.hotSlope[i] * step;
    coldWork += p * c.swept * t.coldSlope[i] * step;
    mean += p / n;
    high = Math.max(high, p);
    low = Math.min(low, p);
    pressure.push(p);
    hotMass.push((p * hot) / (helium * c.hot));
  }
  return {
    work: hotWork + coldWork,
    hotWork, // heat taken in at the hot temperature
    coldWork, // minus the heat rejected at the cold temperature
    mean,
    high,
    low,
    shuttle: Math.max(...hotMass) - Math.min(...hotMass), // kg through the regenerator each way
    pressure,
    hotMass,
  };
}

export const schmidtCycle = (
  space: (angle: number) => Spaces,
  c: Charge,
  n = steps,
) => integrate(tabulate(space, n), c);

// Closed form for V_hot = h0 + h1 cos θ + h2 sin θ and the same for cold.
// The pressure denominator is then D = s + a cos θ + b sin θ
// = s + c cos(θ − β) with c = √(a² + b²). Using
//   ∮ dφ / (s + c cos φ) = 2π / √(s² − c²)  and so
//   ∮ cos φ dφ / (s + c cos φ) = (2π / c)(1 − s / √(s² − c²)) = J,
// while the sine integral vanishes, the work in a space is
//   ∮ p dV = m R J (v2 a − v1 b) / c.
// The mean pressure is m R / √(s² − c²) and p_max/p_min = (s + c)/(s − c).
export function schmidtClosed(
  hot: [number, number, number],
  cold: [number, number, number],
  c: Charge,
) {
  const regen = regeneratorTemperature(c.hot, c.cold),
    mR = c.mass * helium,
    s = hot[0] / c.hot + cold[0] / c.cold + c.dead / regen,
    a = hot[1] / c.hot + cold[1] / c.cold,
    b = hot[2] / c.hot + cold[2] / c.cold,
    c2 = a * a + b * b,
    root = Math.sqrt(s * s - c2);
  // J / c, written so that it stays finite as c → 0.
  const factor = (-2 * Math.PI) / (root * (s + root));
  const hotWork = mR * factor * (hot[2] * a - hot[1] * b),
    coldWork = mR * factor * (cold[2] * a - cold[1] * b);
  return {
    work: hotWork + coldWork,
    hotWork,
    coldWork,
    mean: mR / root,
    ratio: (s + Math.sqrt(c2)) / (s - Math.sqrt(c2)),
  };
}

// Fourier coefficients of the sinusoidal layouts, in m³.
export function sinusoidalTerms(layout: number, c: Charge) {
  const v = c.swept,
    rest = clearanceShare * v;
  const hot: [number, number, number] = [rest + v / 2, -v / 2, 0];
  const cold: [number, number, number] =
    layout === 2 ? [rest + v, v / 2, -v / 2] : [rest + v / 2, 0, -v / 2];
  return { hot, cold };
}

// Gas that returns to the hot space through a regenerator of
// effectiveness ε arrives (1 − ε)(T_hot − T_cold) too cold and is reheated
// at constant pressure. This shortfall model is an assumption.
export function heatInput(
  cycle: { hotWork: number; shuttle: number },
  c: Charge,
  effectiveness: number,
) {
  return (
    cycle.hotWork +
    (1 - effectiveness) * heatCapacity * cycle.shuttle * (c.hot - c.cold)
  );
}

let cached: { key: string; tables: Table[] } | undefined;
function tables(l: Linkage) {
  const key = l.rod + "," + l.offset;
  if (cached?.key !== key)
    cached = {
      key,
      tables: layouts.map((_, layout) =>
        tabulate((angle) => spaces(layout, angle, l)),
      ),
    };
  return cached.tables;
}

const chargeOf = (p: Params): Charge => ({
  swept: p.swept * 1e-6,
  dead: p.dead * 1e-6,
  hot: p.hot,
  cold: p.cold,
  mass: p.mass / 1000,
});
const linkageOf = (p: Params): Linkage => ({ rod: p.rod, offset: p.offset });

function state(p: Params) {
  const c = chargeOf(p),
    l = linkageOf(p);
  const cycles = tables(l).map((t) => {
    const cycle = integrate(t, c),
      heat = heatInput(cycle, c, p.regen / 100);
    return {
      ...cycle,
      heat,
      efficiency: heat > 0 && cycle.work > 0 ? cycle.work / heat : 0,
    };
  });
  return { c, l, cycles, carnot: Math.max(0, 1 - c.cold / c.hot) };
}

const short = ["Alpha", "Beta", "Gamma"];

// Alpha and gamma: one crank pin drives a horizontal and a vertical
// slider, so the vertical one follows 90° behind.
function drawPair(
  p: Params,
  layout: number,
  angle: number,
  glow: number,
  toHot: boolean,
): Shape[] {
  const gamma = layout === 2,
    rod = p.rod;
  const unit = Math.min(24, 71 / (rod + 0.98), gamma ? 150 / (rod + 3) : 99);
  const centre: Vec = [62, -30],
    bore = 0.38 * unit;
  const [cx, cy] = centre;
  const pin: Vec = polar(unit / 2, (180 - angle) * rad, centre);
  const across: Vec = [cx - unit * (0.5 + rod - position(angle, 1, rod)), cy],
    up: Vec = [cx, cy + unit * (0.5 + rod - position(angle - 90, 1, rod))];
  const roof = cy + unit * (rod + 0.98), // head of the vertical cylinder
    crownUp = up[1] + 0.4 * unit;
  const pipe = (points: Vec[]): Shape[] => [
    line(points, { width: 3 }),
    line(points, { stroke: "dark", width: 1.6 }),
  ];
  const shapes: Shape[] = [];
  let box: Vec;
  if (gamma) {
    const stem = 0.9 * unit,
      body = 1.5 * unit,
      head = cx - unit * (rod + 0.5) - stem - body - 0.08 * unit,
      end = cx - unit * (rod - 0.5) - stem + 0.08 * unit,
      right = across[0] - stem,
      left = right - body,
      over = cy + bore + 8;
    box = [(head + end) / 2, over];
    shapes.push(
      ...pipe([
        [head + 3, cy + bore],
        [head + 3, over],
        [end - 3, over],
        [end - 3, cy + bore],
      ]),
      ...pipe([
        [end - 3, over],
        [end - 3, roof + 4],
        [cx, roof + 4],
        [cx, roof],
      ]),
      rect(head, cy - bore, left - head, 2 * bore, {
        fill: "hot",
        opacity: glow,
      }),
      rect(right, cy - bore, end - right, 2 * bore, {
        fill: "cool",
        opacity: glow,
      }),
      line(
        [
          [end, cy + bore],
          [head, cy + bore],
          [head, cy - bore],
          [end, cy - bore],
        ],
        { width: 2 },
      ),
      line(
        [
          [end, cy + bore],
          [end, cy + 1.5],
        ],
        { width: 2 },
      ),
      line(
        [
          [end, cy - bore],
          [end, cy - 1.5],
        ],
        { width: 2 },
      ),
      line(
        [
          [head - 2.5, cy - bore],
          [head - 2.5, cy + bore],
        ],
        { stroke: "hot", width: 2.4 },
      ),
      ...[2, 5, 8, 11].map((k) =>
        line(
          [
            [end - k, cy - bore - 1.5],
            [end - k, cy - bore - 5],
          ],
          { stroke: "cool", width: 1 },
        ),
      ),
      rect(left, cy - bore + 1.2, body, 2 * bore - 2.4, {
        fill: "metal",
        opacity: 0.55,
      }),
      line([[right, cy], across], { width: 1.6 }),
      text([(left + right) / 2, cy - 1.4], "displacer", "dark", 4),
      text([head - 2, cy - bore - 7], "heater", "hot", 4, "start"),
      text([end - 6, cy - bore - 10], "cooler", "cool", 4),
    );
  } else {
    const head = cx - unit * (rod + 0.98),
      crown = across[0] - 0.4 * unit;
    box = [(head + 3 + cx) / 2, roof + 4];
    shapes.push(
      ...pipe([
        [head + 3, cy + bore],
        [head + 3, roof + 4],
        [cx, roof + 4],
        [cx, roof],
      ]),
      rect(head, cy - bore, crown - head, 2 * bore, {
        fill: "hot",
        opacity: glow,
      }),
      line(
        [
          [cx - unit * (rod - 0.85), cy + bore],
          [head, cy + bore],
          [head, cy - bore],
          [cx - unit * (rod - 0.85), cy - bore],
        ],
        { width: 2 },
      ),
      line(
        [
          [head - 2.5, cy - bore],
          [head - 2.5, cy + bore],
        ],
        { stroke: "hot", width: 2.4 },
      ),
      rect(crown, cy - bore + 0.7, 0.75 * unit, 2 * bore - 1.4, {
        fill: "accent",
      }),
      text([head - 2, cy - bore - 7], "heater", "hot", 4, "start"),
      ...[2, 5, 8, 11].map((k) =>
        line(
          [
            [cx + bore + 1.5, roof - k],
            [cx + bore + 5, roof - k],
          ],
          { stroke: "cool", width: 1 },
        ),
      ),
      text([cx + bore + 7, roof - 8], "cooler", "cool", 4, "start"),
    );
  }
  shapes.push(
    // Regenerator in the connecting pipe, with the direction of flow.
    rect(box[0] - 8, box[1] - 3, 16, 6, {
      fill: "gas",
      stroke: "metal",
      opacity: 0.8,
    }),
    arrow(
      [box[0] + (toHot ? 6 : -6), box[1] + 6],
      [box[0] + (toHot ? -6 : 6), box[1] + 6],
      toHot ? "hot" : "cool",
    ),
    text([box[0], box[1] + 10], "regenerator", "gas", 4),
    // Vertical cylinder: the cold piston (alpha) or the power piston (gamma).
    rect(cx - bore, crownUp, 2 * bore, roof - crownUp, {
      fill: "cool",
      opacity: glow,
    }),
    line(
      [
        [cx - bore, cy + unit * (rod - 0.85)],
        [cx - bore, roof],
        [cx + bore, roof],
        [cx + bore, cy + unit * (rod - 0.85)],
      ],
      { width: 2 },
    ),
    rect(cx - bore + 0.7, crownUp - 0.75 * unit, 2 * bore - 1.4, 0.75 * unit, {
      fill: "accent",
    }),
    // Crank with one pin and two rods.
    circle(centre, unit / 2 + 3, { fill: "dark", stroke: "metal" }),
    line([centre, pin], { width: 2.4 }),
    line([pin, across], { width: 2 }),
    line([pin, up], { width: 2 }),
    circle(across, 1.5, { fill: gamma ? "metal" : "dark" }),
    circle(up, 1.5, { fill: "dark" }),
    circle(pin, 1.7, { fill: "metal" }),
    circle(centre, 2.2, { fill: "metal" }),
  );
  return shapes;
}

// Beta: displacer and power piston in one bore on a rhombic drive, drawn
// with the hot end on the left and the two geared cranks on the right.
function drawRhombic(
  p: Params,
  angle: number,
  glow: number,
  toHot: boolean,
): Shape[] {
  const link = 2 * p.rod,
    offset = p.offset,
    yoke = 0.8, // assumed half-length of each yoke, in crank radii
    apart = yoke + offset, // crank centres from the axis; also the gear pitch radius
    stroke = rhombicStroke(link, offset),
    near = rhombicReach(link, offset, -1),
    far = rhombicReach(link, offset, 1),
    widest = offset <= 1 ? link : Math.sqrt(link * link - (offset - 1) ** 2);
  // Lengths along the axis in crank radii, measured towards the hot end.
  const gapMin = clearanceShare * stroke,
    piston = 0.8 * stroke,
    body = 1.8 * stroke,
    pistonRod = 2 * stroke,
    displacerRod = pistonRod + 2 * widest + gapMin,
    head = -near + displacerRod + body + gapMin;
  const r = Math.min(10, 188 / (head + far), 43 / (2 * apart));
  const y = -6,
    gears = 95 - far * r,
    bore = 1.15 * r;
  const x = (a: number) => gears - a * r;
  const at = rhombic(angle + rhombicTop(link, offset), link, offset),
    turn = (angle + rhombicTop(link, offset)) * rad;
  const crown = at.piston + pistonRod,
    coldFace = at.displacer + displacerRod,
    hotFace = coldFace + body;
  const pins: Vec[] = [1, -1].map((side) => [
    x(Math.sin(turn)),
    y + side * (apart + Math.cos(turn)) * r,
  ]);
  const open = near + pistonRod - piston - 0.05 * stroke;
  const covered: [number, number] = [
    head - gapMin - body,
    head - gapMin - stroke,
  ];
  const band = (from: number, to: number, tone: "hot" | "cool" | "gas") =>
    [1, -1].map((side) =>
      rect(x(to), y + side * (bore + 3.2) - 1.6, (to - from) * r, 3.2, {
        fill: tone,
        opacity: tone === "gas" ? 0.75 : 0.9,
      }),
    );
  return [
    // Geared cranks, turning in opposite directions.
    ...[1, -1].map((side) =>
      gear(
        [gears, y + side * apart * r],
        apart * r - 1.1,
        apart * r + 1.1,
        20,
        side * turn + (side < 0 ? Math.PI / 20 : 0),
        { fill: "dark", stroke: "metal", width: 0.5 },
      ),
    ),
    // Heater, regenerator and cooler around the bore.
    ...band(covered[1], head, "hot"),
    ...band(covered[0], covered[1], "gas"),
    ...band(near + pistonRod, covered[0], "cool"),
    rect(x(head), y - bore, (head - hotFace) * r, 2 * bore, {
      fill: "hot",
      opacity: glow,
    }),
    rect(x(coldFace), y - bore, (coldFace - crown) * r, 2 * bore, {
      fill: "cool",
      opacity: glow,
    }),
    line(
      [
        [x(open), y + bore],
        [x(head), y + bore],
        [x(head), y - bore],
        [x(open), y - bore],
      ],
      { width: 2 },
    ),
    // Hollow piston rod to the near yoke, displacer rod through it.
    ...[1.7, -1.7].map((side) =>
      line(
        [
          [x(crown - piston), y + side],
          [x(at.piston), y + side],
        ],
        { width: 1 },
      ),
    ),
    rect(x(hotFace), y - bore + 1.2, body * r, 2 * bore - 2.4, {
      fill: "metal",
      opacity: 0.55,
    }),
    rect(x(crown), y - bore + 0.7, piston * r, 2 * bore - 1.4, {
      fill: "accent",
    }),
    line(
      [
        [x(coldFace), y],
        [x(at.displacer), y],
      ],
      { stroke: "muted", width: 1.3 },
    ),
    // Yokes and the four links of the rhombus.
    ...[at.piston, at.displacer].flatMap((a) => [
      line(
        [
          [x(a), y - yoke * r],
          [x(a), y + yoke * r],
        ],
        { width: 2.6 },
      ),
      ...pins.map((pin, i) =>
        line([pin, [x(a), y + (i ? -1 : 1) * yoke * r]], { width: 1.7 }),
      ),
    ]),
    ...[1, -1].map((side) =>
      circle([gears, y + side * apart * r], 1.8, { fill: "metal" }),
    ),
    ...pins.map((pin) => circle(pin, 1.9, { fill: "accent" })),
    arrow(
      [x((covered[0] + covered[1]) / 2) + (toHot ? 6 : -6), y + bore + 9],
      [x((covered[0] + covered[1]) / 2) + (toHot ? -6 : 6), y + bore + 9],
      toHot ? "hot" : "cool",
    ),
    text([x(head) - 2, y + bore + 8], "heater", "hot", 4, "start"),
    text(
      [x((covered[0] + covered[1]) / 2), y - bore - 10],
      "regenerator",
      "gas",
      4,
    ),
    text([x(near + pistonRod) + 2, y + bore + 8], "cooler", "cool", 4, "end"),
    text([gears, y - 2 * apart * r - 6], "geared cranks", "muted", 4),
  ];
}

export const stirlingLinkages: Bench = {
  id: "stirling-linkages",
  name: "Alternative Stirling linkages",
  family: "Heat engines and cycles",
  question:
    "With the same swept volumes, temperatures and gas charge, how much work do alpha, beta and gamma Stirling layouts each deliver?",
  summary:
    "Switch the drawing between a 90° alpha, a beta on a rhombic drive and a gamma. Then change the rhombic offset or the dead volume and compare work and pressure swing.",
  source: {
    label: "NASA CR-168088 · Stirling engine design manual, 2nd edition",
    url: "https://ntrs.nasa.gov/citations/19830022057",
  },
  related: "alpha",
  limits: [
    "Schmidt isothermal analysis: heat exchange is instantaneous, pressure is uniform and there is no flow friction. Real engines deliver well under this work.",
    "With a perfect regenerator the isothermal model gives the Carnot efficiency for every layout. The regenerator shortfall, reheated at constant pressure, is an assumed simple model.",
    "Each working space has an assumed clearance of 8% of the swept volume. Heater and cooler tube volumes, the displacer rod and the buffer space under a beta piston are left out.",
    "The rhombic links are as long as the slider-crank rods and the yokes are symmetric. No published engine is reproduced.",
  ],
  controls: [
    {
      title: "Layout",
      items: [
        choice("layout", "Layout in the drawing", layouts, 1),
        control("rod", "Rod length ÷ stroke", 2, 1.5, 3, "", 0.05),
        control(
          "offset",
          "Rhombic crank offset ÷ radius",
          1.2,
          0.6,
          1.8,
          "",
          0.05,
        ),
      ],
    },
    {
      title: "Volumes",
      items: [
        control("swept", "Swept volume per piston", 120, 40, 400, "cm³", 5),
        control("dead", "Regenerator dead volume", 60, 0, 300, "cm³", 5),
      ],
    },
    {
      title: "Gas and heat",
      items: [
        control("hot", "Hot temperature", 900, 350, 1100, "K", 10),
        control("cold", "Cold temperature", 320, 280, 350, "K", 5),
        control("mass", "Helium charge", 0.4, 0.1, 3, "g", 0.05),
        control("regen", "Regenerator effectiveness", 90, 0, 100, "%"),
      ],
    },
  ],
  solve(p) {
    const { cycles, carnot, c } = state(p);
    const each = (
      label: string,
      unit: string,
      value: (cycle: (typeof cycles)[number]) => number,
      digits = 1,
    ) =>
      cycles.map((cycle, i) => ({
        label: `${label}, ${short[i].toLowerCase()}`,
        value: value(cycle),
        unit,
        digits,
      }));
    return {
      readings: [
        ...each("Work per cycle", "J", (cycle) => cycle.work),
        ...each("Mean pressure", "bar", (cycle) => cycle.mean / 1e5),
        ...each("Pressure ratio", ": 1", (cycle) => cycle.high / cycle.low, 3),
        ...each("Indicated efficiency", "%", (cycle) => 100 * cycle.efficiency),
        { label: "Carnot limit", value: 100 * carnot, unit: "%" },
      ],
      warning:
        c.hot <= c.cold
          ? "No temperature difference, so the cycle delivers no work."
          : undefined,
    };
  },
  plots(p) {
    const { c, l, cycles } = state(p);
    const all = tables(l);
    const angles = Array.from({ length: 181 }, (_, i) => i * 2);
    const index = (angle: number) => ((angle * steps) / 360) % steps;
    const temperatures = Array.from({ length: 51 }, (_, i) => 350 + 15 * i);
    return [
      {
        title: "Pressure over one revolution",
        axis: "Crank angle (°)",
        unit: "bar",
        lines: cycles.map((cycle, i) => ({
          label: short[i],
          points: angles.map((x) => ({
            x,
            y: cycle.pressure[index(x)] / 1e5,
          })),
        })),
      },
      {
        title: "Cold-space volume over one revolution",
        axis: "Crank angle (°)",
        unit: "cm³",
        lines: all.map((t, i) => ({
          label: short[i],
          points: angles.map((x) => ({
            x,
            y: p.swept * (clearanceShare + t.cold[index(x)]),
          })),
        })),
      },
      {
        title: "Work per cycle against hot temperature",
        axis: "Hot side (K)",
        unit: "J",
        lines: all.map((t, i) => ({
          label: short[i],
          points: temperatures.map((x) => ({
            x,
            y: integrate(t, { ...c, hot: x }).work,
          })),
        })),
        marker: { x: p.hot, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const { cycles } = state(p);
    const layout = clamp(Math.round(p.layout), 0, 2),
      cycle = cycles[layout];
    // The paused frame catches the pistons in mid-stroke.
    const angle = mod(360 * (phase + 0.67), 360);
    const i = Math.round((angle * steps) / 360) % steps;
    const glow =
      0.25 +
      (0.5 * (cycle.pressure[i] - cycle.low)) /
        Math.max(cycle.high - cycle.low, 1e-9);
    const toHot = cycle.hotMass[(i + 1) % steps] > cycle.hotMass[i];
    const titles = [
      "Alpha: two power pistons at 90°",
      "Beta: displacer and piston on a rhombic drive",
      "Gamma: displacer and power cylinder",
    ];
    const wide = layout === 1;
    return [
      ...(wide
        ? drawRhombic(p, angle, glow, toHot)
        : drawPair(p, layout, angle, glow, toHot)),
      text(
        [wide ? 0 : -96, 51],
        titles[layout],
        "accent",
        wide ? 5 : 4.6,
        wide ? "middle" : "start",
      ),
      text(
        [wide ? 0 : -96, 44],
        `${cycle.work.toFixed(1)} J/cycle · ${(cycle.low / 1e5).toFixed(1)}–${(cycle.high / 1e5).toFixed(1)} bar`,
        "muted",
        4.2,
        wide ? "middle" : "start",
      ),
    ];
  },
  checks(p) {
    const { c, l, cycles } = state(p);
    const level = { ...c, hot: c.cold };
    const pairs = [0, 2].map((layout) => {
      const terms = sinusoidalTerms(layout, c);
      return {
        numeric: schmidtCycle((angle) => sinusoidal(layout, angle), c),
        closed: schmidtClosed(terms.hot, terms.cold, c),
      };
    });
    const idle = tables(l).map((t) => integrate(t, level));
    const link = 2 * l.rod;
    let reach = 0,
      low = Infinity,
      high = -Infinity,
      gap = Infinity;
    for (let angle = 0; angle < 360; angle += 0.25) {
      const at = rhombic(angle, link, l.offset);
      reach = Math.max(reach, Math.abs(Math.hypot(at.side, at.half) - link));
      low = Math.min(low, at.piston);
      high = Math.max(high, at.piston);
      gap = Math.min(gap, spaces(1, angle, l).cold);
    }
    const stroke = rhombicStroke(link, l.offset);
    const scale = (cycle: { mean: number }) => cycle.mean * c.swept;
    return [
      check(
        "For sinusoidal volume variations the integrated cycle work matches the closed-form Schmidt result; with hot and cold temperatures equal the cycle work is zero",
        pairs.every((pair) =>
          near(pair.numeric.work, pair.closed.work, 1e-8, 1e-12),
        ) && idle.every((cycle) => Math.abs(cycle.work) <= 1e-8 * scale(cycle)),
        `Sinusoidal alpha: ${pairs[0].numeric.work.toFixed(5)} J integrated, ${pairs[0].closed.work.toFixed(5)} J closed form. Sinusoidal gamma: ${pairs[1].numeric.work.toFixed(5)} J and ${pairs[1].closed.work.toFixed(5)} J. With both sides at ${c.cold} K the three linkages give ${idle.map((cycle) => cycle.work.toExponential(1)).join(", ")} J.`,
      ),
      check(
        "The closed form also gives the mean pressure and the pressure ratio of the sinusoidal cycles",
        pairs.every(
          (pair) =>
            near(pair.numeric.mean, pair.closed.mean, 1e-9) &&
            // The extremes are read off a half-degree grid.
            near(pair.numeric.high / pair.numeric.low, pair.closed.ratio, 1e-4),
        ),
        `Alpha: ${(pairs[0].numeric.mean / 1e5).toFixed(4)} bar and ratio ${(pairs[0].numeric.high / pairs[0].numeric.low).toFixed(4)} integrated, ${(pairs[0].closed.mean / 1e5).toFixed(4)} bar and ${pairs[0].closed.ratio.toFixed(4)} closed form.`,
      ),
      check(
        "Every linkage takes in and rejects heat in the ratio of the temperatures, Q_hot/T_hot + Q_cold/T_cold = 0",
        cycles.every(
          (cycle) =>
            Math.abs(cycle.hotWork / c.hot + cycle.coldWork / c.cold) <=
            (1e-8 * scale(cycle)) / c.cold,
        ),
        cycles
          .map(
            (cycle, i) =>
              `${short[i]}: ${cycle.hotWork.toFixed(3)} J in, ${(-cycle.coldWork).toFixed(3)} J out, ratio ${(cycle.coldWork !== 0 ? -cycle.hotWork / cycle.coldWork : 1).toFixed(5)}`,
          )
          .join(". ") + `. Temperature ratio ${(c.hot / c.cold).toFixed(5)}.`,
      ),
      check(
        "The rhombic drive keeps its links rigid, its displacer clear of the piston, and its stroke at √((L + r)² − e²) − √((L − r)² − e²)",
        reach < 1e-12 * link && gap > -1e-12 && near(high - low, stroke, 2e-5),
        `Scanning a revolution in crank radii: link length off by at most ${reach.toExponential(1)}, stroke ${(high - low).toFixed(5)} against ${stroke.toFixed(5)}, smallest gap ${Math.max(0, gap).toFixed(5)} strokes above the clearance.`,
      ),
    ];
  },
};

export { state as linkageState, rhombicTop, clearanceShare, steps };
