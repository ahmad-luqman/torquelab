import { clamp, rad } from "../../common";
import { position } from "../../thermal";
import { arcPoints, arrow, circle, line, polar, rect, text } from "../shapes";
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

// A piston-ported two-stroke. The piston crown uncovers ports cut in the
// cylinder wall, so the timing follows from port height and slider-crank
// geometry alone. Angles are degrees of crank rotation after top dead centre.
// The two scavenging limits are derived in the comments below. They are the
// textbook bounds, not figures taken from the cited report.
const gamma = 1.4; // assumed ratio of specific heats for the air-standard cycle
const scavengeDensity = 1.2; // kg/m³, assumed density of fresh charge in the cylinder

// The crank pin, wrist pin and crank centre form a triangle with sides
// crank radius r, rod l and pin height y. A port whose top edge lies
// `height` above the crown at bottom dead centre opens when
// y = r + l − (stroke − height), and the cosine rule gives the crank angle.
export function portOpens_deg(stroke: number, rod: number, height: number) {
  if (height <= 0) return 180;
  if (height >= stroke) return 0;
  const r = stroke / 2,
    y = r + rod - (stroke - height);
  return (
    Math.acos(clamp((y * y + r * r - rod * rod) / (2 * y * r), -1, 1)) / rad
  );
}

// The same event found by bisection on the piston position, on the way
// down (0–180°) or on the way back up (180–360°).
export function portEvent_deg(
  stroke: number,
  rod: number,
  height: number,
  closing: boolean,
) {
  let covered = closing ? 360 : 0,
    open = 180;
  for (let i = 0; i < 60; i++) {
    const mid = (covered + open) / 2;
    if (position(mid, stroke, rod) < stroke - height) covered = mid;
    else open = mid;
  }
  return (covered + open) / 2;
}

export const openHeight = (
  angle: number,
  stroke: number,
  rod: number,
  height: number,
) => Math.max(0, position(angle, stroke, rod) - (stroke - height));

// Delivery ratio Λ is the delivered fresh mass over the mass that fills
// the cylinder. Perfect displacement: fresh charge pushes burnt gas out
// like a piston, so nothing is lost until the cylinder is full.
export const displacementScavenging = (delivery: number) =>
  clamp(delivery, 0, 1);
// Perfect mixing: every increment dΛ mixes at once and an equal mass of
// mixture leaves, dx = (1 − x) dΛ, which integrates to x = 1 − e^(−Λ).
export const mixingScavenging = (delivery: number) =>
  -Math.expm1(-Math.max(0, delivery));
// Share of the delivered charge that stays. Both models tend to 1 as Λ → 0.
export const trappingEfficiency = (scavenging: number, delivery: number) =>
  delivery > 0 ? scavenging / delivery : 1;

export const trappedRatio = (geometric: number, portFraction: number) =>
  1 + (geometric - 1) * (1 - clamp(portFraction, 0, 1));

export const airStandard = (ratio: number) =>
  1 - Math.pow(Math.max(1, ratio), 1 - gamma);

// The well-mixed cylinder, integrated over crank angle with fourth-order
// Runge–Kutta. Fresh charge arrives in proportion to the uncovered
// transfer-port height a(θ): dΛ/dθ = Λ a / ∫a dθ. The cylinder holds its
// volume, pressure and temperature, so mixture leaves at the same rate:
//   dx/dθ = (1 − x) dΛ/dθ      fresh fraction in the cylinder
//   dL/dθ = x dΛ/dθ            fresh charge lost through the exhaust
export function mixedCylinder(
  stroke: number,
  rod: number,
  transfer: number,
  delivery: number,
  steps = 240,
) {
  const opens = portOpens_deg(stroke, rod, transfer),
    closes = 360 - opens,
    h = (closes - opens) / steps;
  const a = (angle: number) => openHeight(angle, stroke, rod, transfer);
  // Simpson's rule on the nodes that the Runge–Kutta stages use.
  let area = 0;
  for (let i = 0; i < steps; i++) {
    const t = opens + i * h;
    area += (h / 6) * (a(t) + 4 * a(t + h / 2) + a(t + h));
  }
  const rate = (angle: number) =>
    area > 0 ? (Math.max(0, delivery) * a(angle)) / area : 0;
  const angle = [opens],
    fresh = [0],
    delivered = [0];
  let x = 0,
    lost = 0,
    sent = 0;
  for (let i = 0; i < steps; i++) {
    const t = opens + i * h,
      r1 = rate(t),
      r2 = rate(t + h / 2),
      r3 = rate(t + h);
    const k1 = (1 - x) * r1,
      k2 = (1 - (x + (h / 2) * k1)) * r2,
      k3 = (1 - (x + (h / 2) * k2)) * r2,
      k4 = (1 - (x + h * k3)) * r3;
    const l1 = x * r1,
      l2 = (x + (h / 2) * k1) * r2,
      l3 = (x + (h / 2) * k2) * r2,
      l4 = (x + h * k3) * r3;
    x += (h / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
    lost += (h / 6) * (l1 + 2 * l2 + 2 * l3 + l4);
    sent += (h / 6) * (r1 + 4 * r2 + r3);
    angle.push(t + h);
    fresh.push(x);
    delivered.push(sent);
  }
  return { opens, closes, angle, fresh, delivered, final: x, lost };
}

let cached:
  { key: string; value: ReturnType<typeof mixedCylinder> } | undefined;
function mixed(p: Params) {
  const key = [p.stroke, p.rod, p.transfer, p.delivery].join();
  if (cached?.key !== key)
    cached = {
      key,
      value: mixedCylinder(
        p.stroke,
        p.rod * p.stroke,
        (p.transfer / 100) * p.stroke,
        p.delivery,
      ),
    };
  return cached.value;
}

function state(p: Params) {
  const stroke = p.stroke / 1000,
    rod = p.rod * stroke,
    area = (Math.PI * (p.bore / 1000) ** 2) / 4,
    swept = area * stroke,
    clearance = swept / (p.ratio - 1);
  const exhaust = (p.exhaust / 100) * stroke,
    transfer = (p.transfer / 100) * stroke;
  const exhaustOpens = portOpens_deg(stroke, rod, exhaust),
    transferOpens = portOpens_deg(stroke, rod, transfer);
  const trappedVolume = clearance + area * (stroke - exhaust);
  const trapped = trappedRatio(p.ratio, p.exhaust / 100);
  const displaced = displacementScavenging(p.delivery),
    stirred = mixingScavenging(p.delivery);
  const reference_kg = scavengeDensity * trappedVolume;
  return {
    stroke,
    rod,
    area,
    clearance,
    exhaust,
    transfer,
    exhaustOpens,
    transferOpens,
    trappedVolume,
    trapped,
    displaced,
    stirred,
    reference_kg,
    chosen: p.model === 1 ? displaced : stirred,
  };
}

const degrees = (v: number) => v.toFixed(0) + "°";

export function scavengingAt(
  p: Params,
  s: ReturnType<typeof state>,
  run: ReturnType<typeof mixed>,
  angle: number,
) {
  const exhaustCloses = 360 - s.exhaustOpens;
  // Fresh fraction in the cylinder at this crank angle.
  const model = (i: number) =>
    p.model === 1 ? Math.min(1, run.delivered[i]) : run.fresh[i];
  const last = run.angle.length - 1;
  let fresh = angle >= run.closes ? model(last) : 0;
  if (angle > run.opens && angle < run.closes) {
    const at = ((angle - run.opens) / (run.closes - run.opens)) * last;
    const i = Math.min(last - 1, Math.floor(at));
    fresh = model(i) + (at - i) * (model(i + 1) - model(i));
  }
  const burning = angle < s.exhaustOpens;
  const squeezed =
    angle > exhaustCloses
      ? (angle - exhaustCloses) / (360 - exhaustCloses)
      : burning
        ? 1 - angle / Math.max(1, s.exhaustOpens)
        : 0;
  const density = 0.4 + 0.4 * squeezed;
  return { fresh, density };
}

export const twoStroke: Bench = {
  id: "two-stroke",
  name: "Two-stroke scavenging",
  family: "Heat engines and cycles",
  question:
    "How much of the fresh charge delivered to a two-stroke cylinder stays in it, and how much compression do the ports cost?",
  summary:
    "Raise the delivery ratio and watch the two limiting scavenging models part. Then make the exhaust port taller and see the trapped compression ratio fall below the geometric one.",
  source: {
    label: "NACA TM 732 · Evaluation of scavenging in two-stroke-cycle engines",
    url: "https://ntrs.nasa.gov/citations/19930094685",
  },
  related: "single",
  limits: [
    "Perfect displacement and perfect mixing are limits. A real cylinder falls between them and also short-circuits fresh charge straight to the exhaust.",
    "Both models hold the cylinder at constant volume, pressure and temperature while the ports are open. The delivery ratio refers to the mass that fills the cylinder at exhaust closure, at an assumed 1.2 kg/m³.",
    "The delivery ratio is a control. The crankcase pump, port widths, engine speed and exhaust pressure waves that set it are left out.",
    "Charge arrives in proportion to the uncovered transfer-port height. The air-standard efficiency assumes γ = 1.4 with no heat loss.",
  ],
  controls: [
    {
      title: "Scavenging",
      items: [
        control("delivery", "Delivery ratio Λ", 1, 0.1, 2.5, "", 0.05),
        choice("model", "Model in the drawing", [
          "Perfect mixing",
          "Perfect displacement",
        ]),
      ],
    },
    {
      title: "Ports",
      items: [
        control("exhaust", "Exhaust port height", 30, 10, 50, "% of stroke"),
        control("transfer", "Transfer port height", 20, 5, 45, "% of stroke"),
      ],
    },
    {
      title: "Cylinder",
      items: [
        control("ratio", "Geometric compression ratio", 11, 6, 16, "", 0.5),
        control("bore", "Bore", 70, 40, 100, "mm"),
        control("stroke", "Stroke", 70, 40, 100, "mm"),
        control("rod", "Rod length ÷ stroke", 2, 1.5, 3, "", 0.05),
      ],
    },
  ],
  solve(p) {
    const s = state(p);
    return {
      readings: [
        {
          label: "Scavenging efficiency, perfect mixing",
          value: 100 * s.stirred,
          unit: "%",
        },
        {
          label: "Scavenging efficiency, perfect displacement",
          value: 100 * s.displaced,
          unit: "%",
        },
        {
          label: "Trapping efficiency, perfect mixing",
          value: 100 * trappingEfficiency(s.stirred, p.delivery),
          unit: "%",
        },
        {
          label: "Trapping efficiency, perfect displacement",
          value: 100 * trappingEfficiency(s.displaced, p.delivery),
          unit: "%",
        },
        {
          label: "Air delivered per cycle",
          value: 1e6 * p.delivery * s.reference_kg,
          unit: "mg",
          digits: 0,
        },
        {
          label: "Fresh charge trapped, perfect mixing",
          value: 1e6 * s.stirred * s.reference_kg,
          unit: "mg",
          digits: 0,
        },
        {
          label: "Exhaust opens",
          value: s.exhaustOpens,
          unit: "° after TDC",
        },
        {
          label: "Exhaust closes",
          value: 360 - s.exhaustOpens,
          unit: "° after TDC",
        },
        {
          label: "Transfer opens",
          value: s.transferOpens,
          unit: "° after TDC",
        },
        {
          label: "Blowdown before transfer",
          value: s.transferOpens - s.exhaustOpens,
          unit: "°",
        },
        { label: "Geometric compression ratio", value: p.ratio, unit: ": 1" },
        {
          label: "Trapped compression ratio",
          value: s.trapped,
          unit: ": 1",
          digits: 2,
        },
        {
          label: "Air-standard efficiency, trapped",
          value: 100 * airStandard(s.trapped),
          unit: "%",
        },
        {
          label: "Air-standard efficiency, geometric",
          value: 100 * airStandard(p.ratio),
          unit: "%",
        },
      ],
      warning:
        p.transfer >= p.exhaust
          ? "No blowdown. The transfer ports open with or before the exhaust, so burnt gas enters the transfer passage."
          : undefined,
    };
  },
  plots(p) {
    const ratios = Array.from({ length: 51 }, (_, i) => i * 0.05);
    const heights = Array.from({ length: 61 }, (_, i) => i);
    const curve = (xs: number[], label: string, y: (x: number) => number) => ({
      label,
      points: xs.map((x) => ({ x, y: y(x) })),
    });
    return [
      {
        title: "Scavenging efficiency against delivery ratio",
        axis: "Delivery ratio Λ",
        unit: "%",
        lines: [
          curve(ratios, "Displacement", (x) => 100 * displacementScavenging(x)),
          curve(ratios, "Mixing", (x) => 100 * mixingScavenging(x)),
        ],
        marker: { x: p.delivery, label: "Now" },
      },
      {
        title: "Trapping efficiency against delivery ratio",
        axis: "Delivery ratio Λ",
        unit: "%",
        lines: [
          curve(
            ratios,
            "Displacement",
            (x) => 100 * trappingEfficiency(displacementScavenging(x), x),
          ),
          curve(
            ratios,
            "Mixing",
            (x) => 100 * trappingEfficiency(mixingScavenging(x), x),
          ),
        ],
        marker: { x: p.delivery, label: "Now" },
      },
      {
        title: "Compression ratio against exhaust port height",
        axis: "Port height (% stroke)",
        unit: ": 1",
        lines: [
          curve(heights, "Geometric", () => p.ratio),
          curve(heights, "Trapped", (x) => trappedRatio(p.ratio, x / 100)),
        ],
        marker: { x: p.exhaust, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const s = state(p);
    const run = mixed(p);
    // The paused frame shows the ports open with scavenging under way.
    const angle = (360 * (phase + 0.45)) % 360;
    const exhaustCloses = 360 - s.exhaustOpens,
      transferCloses = 360 - s.transferOpens;

    // Scene units per stroke, chosen so the tallest engine fits the frame.
    const head = 1 / (p.ratio - 1);
    const unit = Math.min(27, 102 / (1.5 + p.rod + head));
    const axis = -44;
    const half = clamp((unit * p.bore) / p.stroke / 2, 8, 18);
    const crank: Vec = [axis, -53 + unit / 2];
    const top = crank[1] + unit * (0.5 + p.rod + 0.5);
    const crown = top - unit * position(angle, 1, p.rod);
    const bottom = top - unit; // crown at bottom dead centre
    const roof = top + unit * head;
    const left = axis - half,
      right = axis + half;
    const exhaustTop = bottom + (unit * p.exhaust) / 100,
      transferTop = bottom + (unit * p.transfer) / 100;
    const pin = polar(unit / 2, (90 - angle) * rad, crank);
    const wrist: Vec = [axis, crown - 0.5 * unit];
    const caseRadius = unit / 2 + 4;
    const sill = crank[1] + Math.sqrt(Math.max(0, caseRadius ** 2 - half ** 2));

    const { fresh, density } = scavengingAt(p, s, run, angle);
    const gasHeight = roof - crown;
    const gas: Shape[] =
      p.model === 1
        ? [
            rect(left, crown, 2 * half * fresh, gasHeight, {
              fill: "cool",
              opacity: density,
            }),
            rect(
              left + 2 * half * fresh,
              crown,
              2 * half * (1 - fresh),
              gasHeight,
              { fill: "hot", opacity: density },
            ),
          ]
        : [
            rect(left, crown, 2 * half, gasHeight, {
              fill: "hot",
              opacity: density * (1 - fresh),
            }),
            rect(left, crown, 2 * half, gasHeight, {
              fill: "cool",
              opacity: density * fresh,
            }),
          ];

    const exhaustOpen = clamp((exhaustTop - crown) / (exhaustTop - bottom)),
      transferOpen = clamp((transferTop - crown) / (transferTop - bottom));
    const dial: Vec = [48, 3];
    const onDial = (r: number, a: number) => polar(r, (90 - a) * rad, dial);
    const shapes: Shape[] = [
      // Crankcase and transfer passage.
      circle(crank, caseRadius, { fill: "dark", stroke: "metal" }),
      line(
        [
          [left, transferTop],
          [left - 9, transferTop],
          [left - 9, crank[1]],
          [axis - caseRadius, crank[1]],
        ],
        { width: 1.2 },
      ),
      line(
        [
          [left, bottom],
          [left - 4, bottom],
          [left - 4, sill],
        ],
        { width: 1.2 },
      ),
      ...gas,
      // Cylinder walls with a gap at each port, and the head.
      line(
        [
          [left, sill],
          [left, bottom],
        ],
        { width: 2 },
      ),
      line(
        [
          [left, transferTop],
          [left, roof],
          [right, roof],
          [right, exhaustTop],
        ],
        { width: 2 },
      ),
      line(
        [
          [right, bottom],
          [right, sill],
        ],
        { width: 2 },
      ),
      line(
        [
          [right, exhaustTop],
          [right + 13, exhaustTop],
        ],
        { width: 1.2 },
      ),
      line(
        [
          [right, bottom],
          [right + 13, bottom],
        ],
        { width: 1.2 },
      ),
      // Compression starts where the crown covers the exhaust port.
      line(
        [
          [left, exhaustTop],
          [right, exhaustTop],
        ],
        { stroke: "muted", dash: true, width: 0.6 },
      ),
      // Spark plug.
      rect(axis - 1.2, roof, 2.4, 3.5, { fill: "metal" }),
      // Crank, rod and piston.
      circle(crank, unit / 2, { stroke: "metal", width: 0.8 }),
      line([crank, pin], { width: 2.4 }),
      line([pin, wrist], { width: 2 }),
      // The skirt is a full stroke long so it keeps the exhaust port shut at TDC.
      rect(left + 0.7, crown - 1.02 * unit, 2 * half - 1.4, 1.02 * unit, {
        fill: "accent",
      }),
      circle(wrist, 1.5, { fill: "dark" }),
      circle(pin, 1.7, { fill: "metal" }),
      circle(crank, 2.2, { fill: "metal" }),
      text(
        [right + 15, (bottom + exhaustTop) / 2 - 1.5],
        "exhaust",
        "hot",
        4,
        "start",
      ),
      text([left - 11, transferTop - 5], "transfer", "cool", 4, "end"),
      // Port timing diagram: TDC at the top, the crank turning clockwise.
      circle(dial, 27, { stroke: "muted", width: 0.5 }),
      line(
        arcPoints(
          dial,
          27,
          (90 - s.exhaustOpens) * rad,
          (90 - exhaustCloses) * rad,
          48,
        ),
        { stroke: "hot", width: 3 },
      ),
      line(
        arcPoints(
          dial,
          21.5,
          (90 - s.transferOpens) * rad,
          (90 - transferCloses) * rad,
          48,
        ),
        { stroke: "cool", width: 3 },
      ),
      line([onDial(24, 0), onDial(30, 0)], { stroke: "muted", width: 0.8 }),
      line([dial, onDial(27, angle)], { stroke: "accent", width: 1.4 }),
      circle(onDial(27, angle), 1.6, { fill: "accent" }),
      circle(dial, 1.4, { fill: "metal" }),
      line([onDial(24, 180), onDial(30, 180)], { stroke: "muted", width: 0.8 }),
      text([dial[0], dial[1] + 32], "TDC", "muted", 4),
      text([dial[0], dial[1] - 35], "BDC", "muted", 4),
      text(
        [dial[0], 51],
        `Λ ${p.delivery.toFixed(2)} leaves ${(100 * s.chosen).toFixed(1)}% fresh`,
        "cool",
        5.5,
      ),
      text(
        [dial[0], 44],
        `trapped ${s.trapped.toFixed(1)} : 1 of ${p.ratio.toFixed(1)} : 1`,
        "muted",
        4.5,
      ),
      text(
        [dial[0], -44],
        `exhaust open ${degrees(s.exhaustOpens)} to ${degrees(exhaustCloses)}`,
        "hot",
        4.5,
      ),
      text(
        [dial[0], -51],
        `transfer open ${degrees(s.transferOpens)} to ${degrees(transferCloses)}`,
        "cool",
        4.5,
      ),
    ];
    if (angle > 352 || angle < 14)
      shapes.push(circle([axis, roof - 2], 2.4, { fill: "force" }));
    if (transferOpen > 0) {
      const y = (bottom + Math.min(transferTop, Math.max(crown, bottom))) / 2;
      shapes.push(
        arrow(
          [left - 6.5, crank[1] + 3],
          [left - 6.5, bottom - 1 + 2 * transferOpen],
          "cool",
        ),
        arrow([left - 3, y + 1], [left + 3 + 6 * transferOpen, y + 2], "cool"),
      );
    }
    if (exhaustOpen > 0)
      shapes.push(
        arrow(
          [right - 2, (bottom + exhaustTop) / 2],
          [right + 4 + 8 * exhaustOpen, (bottom + exhaustTop) / 2],
          angle < s.transferOpens ? "hot" : "gas",
        ),
      );
    return shapes;
  },
  checks(p) {
    const s = state(p);
    const run = mixedCylinder(s.stroke, s.rod, s.transfer, p.delivery);
    const events = [s.exhaust, s.transfer].map((height) => ({
      formula: portOpens_deg(s.stroke, s.rod, height),
      opens: portEvent_deg(s.stroke, s.rod, height, false),
      closes: portEvent_deg(s.stroke, s.rod, height, true),
    }));
    const [exhaust, transfer] = events;
    const closure =
      (s.clearance + s.area * position(exhaust.closes, s.stroke, s.rod)) /
      s.clearance;
    const slim =
      (s.clearance +
        s.area *
          position(
            portEvent_deg(s.stroke, 5 * s.stroke, s.exhaust, true),
            s.stroke,
            5 * s.stroke,
          )) /
      s.clearance;
    return [
      check(
        "Under perfect mixing the scavenging efficiency is 1 − e^(−Λ), and port timing is symmetric about bottom dead centre",
        near(run.final, s.stirred, 1e-6) &&
          events.every((e) => Math.abs(e.opens + e.closes - 360) < 1e-6),
        `Integrating the dilution equation through the transfer window gives ${(100 * run.final).toFixed(4)}% against ${(100 * s.stirred).toFixed(4)}%. Exhaust opens ${exhaust.opens.toFixed(2)}° and closes ${exhaust.closes.toFixed(2)}°; transfer ${transfer.opens.toFixed(2)}° and ${transfer.closes.toFixed(2)}°.`,
      ),
      check(
        "The slider-crank triangle gives the same opening angles as a search on the piston position",
        events.every((e) => Math.abs(e.opens - e.formula) < 1e-6),
        `Exhaust ${exhaust.formula.toFixed(3)}° by the cosine rule and ${exhaust.opens.toFixed(3)}° by bisection. Transfer ${transfer.formula.toFixed(3)}° and ${transfer.opens.toFixed(3)}°.`,
      ),
      check(
        "The trapped compression ratio follows from port height alone, whatever the rod length",
        near(closure, s.trapped, 1e-9) && near(slim, s.trapped, 1e-9),
        `Volume at exhaust closure over clearance is ${closure.toFixed(4)} with this rod and ${slim.toFixed(4)} with a rod five strokes long. The port-height formula gives ${s.trapped.toFixed(4)}.`,
      ),
      check(
        "Delivered charge is either retained or lost through the exhaust",
        near(run.final + run.lost, p.delivery, 1e-6),
        `Per cylinder mass: ${run.final.toFixed(4)} retained + ${run.lost.toFixed(4)} lost = ${p.delivery.toFixed(4)} delivered.`,
      ),
    ];
  },
};

export { state as twoStrokeState, mixed as mixingTrace };
