import { rad, rpmRad } from "../../common";
import {
  arcPoints,
  circle,
  line,
  polar,
  polygon,
  rect,
  text,
  tracers,
} from "../shapes";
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
// The survey asks for a Pelton bucket at the same flow and head, so this
// bench calls the Pelton bench's model instead of copying it.
import { peltonPoint } from "./pelton-wheel";

// Fresh water and standard gravity. Both are assumed constants.
const rho = 1000,
  g = 9.80665;
// Exit angle of the comparison Pelton bucket. Assumed, not measured.
const peltonExit_deg = 15;

export type CrossflowSetup = {
  head_m: number; // net head at the nozzle
  flow_m3s: number; // admitted once, at the nozzle
  nozzle: number; // velocity coefficient: jet speed / √(2gH)
  ratio: number; // outer rim speed / jet speed
  attack_deg: number; // jet angle to the rim tangent at entry
  inner: number; // inner rim radius / outer rim radius
  friction: number; // relative speed leaving the runner / relative speed entering
  diameter_m: number; // outer diameter of the runner
};

// One-dimensional Bánki theory for a drum of curved blades that are radial
// at the inner rim. The water crosses the blade ring twice:
//   pass 1, rim → centre: whirl falls from V·cos α to the inner rim speed u₂
//   open centre: a free jet keeps its angular momentum, so it arrives with u₂
//   pass 2, centre → rim: the blades return it at the mirror of its entry
//   angle, with the relative speed reduced by the friction factor.
export function crossflowPoint(s: CrossflowSetup) {
  const jet = s.nozzle * Math.sqrt(2 * g * s.head_m);
  const mass = rho * s.flow_m3s;
  const alpha = s.attack_deg * rad;
  const rim = s.ratio * jet,
    innerRim = rim * s.inner;
  const whirlIn = jet * Math.cos(alpha),
    radialIn = jet * Math.sin(alpha);
  const relativeWhirl = whirlIn - rim;
  const relativeIn = Math.hypot(relativeWhirl, radialIn);
  // Moving inwards in a rotating passage at constant pressure trades
  // relative speed for rim speed: w² − u² is conserved. If nothing is
  // left, the stream cannot reach the centre and the two-pass picture fails.
  const innerSquared = relativeIn ** 2 - rim ** 2 + innerRim ** 2;
  const relativeInner = Math.sqrt(Math.max(0, innerSquared));
  const whirlOut = rim - s.friction * relativeWhirl,
    radialOut = s.friction * radialIn;
  const first_W = mass * (rim * whirlIn - innerRim * innerRim);
  const second_W = mass * (innerRim * innerRim - rim * whirlOut);
  const shaft_W = first_W + second_W;
  const input_W = rho * g * s.flow_m3s * s.head_m;
  const omega = s.diameter_m > 0 ? (2 * rim) / s.diameter_m : 0;
  return {
    jet,
    mass,
    rim,
    innerRim,
    whirlIn,
    radialIn,
    relativeIn,
    relativeInner,
    crosses: innerSquared > 0,
    whirlOut,
    radialOut,
    leaving: Math.hypot(whirlOut, radialOut),
    // The outer blade tip angle that meets the relative flow without shock.
    blade_deg: Math.atan2(radialIn, relativeWhirl) / rad,
    rpm: omega / rpmRad,
    torque_Nm: (mass * (whirlIn - whirlOut) * s.diameter_m) / 2,
    input_W,
    first_W,
    second_W,
    shaft_W,
    nozzle_W: input_W - (mass * jet * jet) / 2,
    friction_W: (mass * relativeIn ** 2 * (1 - s.friction ** 2)) / 2,
    exit_W: (mass * (whirlOut ** 2 + radialOut ** 2)) / 2,
    efficiency: input_W > 0 ? shaft_W / input_W : 0,
  };
}

// A single round jet that passes the same flow at the same head.
export function peltonAt(s: CrossflowSetup, ratio: number) {
  const jet = s.nozzle * Math.sqrt(2 * g * s.head_m);
  return peltonPoint({
    head_m: s.head_m,
    jet_mm: jet > 0 ? 1000 * Math.sqrt((4 * s.flow_m3s) / (Math.PI * jet)) : 0,
    nozzle: s.nozzle,
    ratio,
    exit_deg: peltonExit_deg,
    friction: s.friction,
    pitch_m: s.diameter_m,
  });
}

const setupOf = (p: Params): CrossflowSetup => ({
  head_m: p.head,
  flow_m3s: p.flow / 1000,
  nozzle: p.nozzle,
  ratio: p.ratio,
  attack_deg: p.attack,
  inner: p.inner,
  friction: p.friction,
  diameter_m: p.diameter,
});

const ratios = Array.from({ length: 51 }, (_, i) => i / 50);
const bladeCount = 20;

export function crossflowLayout(
  p: Params,
  r: ReturnType<typeof crossflowPoint>,
  hub: Vec,
  outer: number,
) {
  const inner = outer * p.inner;
  const radial = (a: number): Vec => [Math.cos(a), Math.sin(a)];
  const tangent = (a: number): Vec => [Math.sin(a), -Math.cos(a)];
  // Blades are radial at the inner rim and lean back at the outer tip by
  // the smooth-entry angle.
  const middle = (outer + inner) / 2;
  const lean = Math.min(
    0.6,
    Math.max(
      0.1,
      (outer - middle) /
        (outer * Math.tan(Math.max(8, Math.min(r.blade_deg, 80)) * rad)),
    ),
  );
  // Stream centreline. The chord across the centre follows the absolute
  // velocity at the inner rim: inwards at the relative speed, sideways at
  // the rim speed.
  const entry = 100 * rad,
    passage = 0.18 + 0.35 * p.ratio;
  const p1 = polar(outer, entry, hub);
  const a2 = entry - passage;
  const p2 = polar(inner, a2, hub);
  const scaleIn = Math.hypot(r.relativeInner, r.innerRim) || 1;
  const along: Vec = [
    (-radial(a2)[0] * r.relativeInner + tangent(a2)[0] * r.innerRim) / scaleIn,
    (-radial(a2)[1] * r.relativeInner + tangent(a2)[1] * r.innerRim) / scaleIn,
  ];
  const chord = (2 * inner * r.relativeInner) / scaleIn;
  const p3: Vec = [p2[0] + along[0] * chord, p2[1] + along[1] * chord];
  const a3 = Math.atan2(p3[1] - hub[1], p3[0] - hub[0]);
  const a4 = a3 - passage;
  const p4 = polar(outer, a4, hub);
  const speedOut = r.leaving || 1;
  const p5: Vec = [
    p4[0] +
      (9 * (radial(a4)[0] * r.radialOut + tangent(a4)[0] * r.whirlOut)) /
        speedOut,
    p4[1] +
      (9 * (radial(a4)[1] * r.radialOut + tangent(a4)[1] * r.whirlOut)) /
        speedOut,
  ];
  const stream: Vec[] = [
    [-98, 37],
    [-62, 36],
    p1,
    p2,
    p3,
    p4,
    p5,
    [Math.max(-78, Math.min(p5[0] + 3, 16)), -51],
  ];
  return { middle, lean, stream, p1, p5 };
}

export const crossflowTurbine: Bench = {
  id: "crossflow-turbine",
  name: "Cross-flow water turbine",
  family: "Turbines and compressors",
  question:
    "How much work does one stream of water give up on each of its two passes through the blades?",
  summary:
    "Follow the sheet of water in through the blades, across the open centre and out again. Change the rim speed and the inner radius to move work between the passes, then compare the total with a Pelton bucket fed the same water.",
  source: {
    label: "US DOE · Types of hydropower turbines",
    url: "https://www.energy.gov/cmei/water/types-hydropower-turbines",
  },
  limits: [
    "One-dimensional theory on a single streamline. The outer blade tip is assumed to match the relative flow at every speed, so there is no incidence loss and the efficiency curve is an ideal parabola. Measured cross-flow efficiencies are lower.",
    "The open centre is treated as a free jet that keeps its angular momentum. Real runners lose some water to the shaft, to the end discs and to flow that never crosses the centre.",
    "Past the speed where the relative speed at the inner rim reaches zero, the stream cannot reach the centre and the two-pass split no longer describes the machine. The bench warns there.",
    "The nozzle coefficient, the friction factor and the comparison Pelton bucket’s 15° exit angle are assumed constants.",
  ],
  controls: [
    {
      title: "Water",
      items: [
        control("head", "Net head", 20, 2, 200, "m", 1),
        control("flow", "Flow", 500, 50, 2000, "L/s", 50),
        control(
          "nozzle",
          "Nozzle velocity coefficient",
          0.98,
          0.9,
          1,
          "",
          0.01,
        ),
      ],
    },
    {
      title: "Runner",
      items: [
        control("ratio", "Rim speed / jet speed", 0.48, 0, 1, "", 0.01),
        control("diameter", "Outer diameter", 0.5, 0.2, 1.2, "m", 0.1),
        control("inner", "Inner / outer radius", 0.66, 0.5, 0.8, "", 0.01),
      ],
    },
    {
      title: "Blades",
      items: [
        control("attack", "Jet angle to the rim", 16, 10, 30, "°", 1),
        control("friction", "Relative speed kept", 0.96, 0.6, 1, "", 0.01),
      ],
    },
  ],
  solve(p) {
    const setup = setupOf(p);
    const r = crossflowPoint(setup);
    const pelton = peltonAt(setup, 0.5);
    const jet_mm =
      r.jet > 0
        ? 1000 * Math.sqrt((4 * setup.flow_m3s) / (Math.PI * r.jet))
        : 0;
    return {
      readings: [
        { label: "First pass", value: r.first_W / 1000, unit: "kW", digits: 2 },
        {
          label: "Second pass",
          value: r.second_W / 1000,
          unit: "kW",
          digits: 2,
        },
        {
          label: "Shaft power",
          value: r.shaft_W / 1000,
          unit: "kW",
          digits: 2,
        },
        {
          label: "Hydraulic efficiency",
          value: r.efficiency * 100,
          unit: "%",
          digits: 1,
        },
        {
          label: "Pelton bucket, same head and flow",
          value: pelton.efficiency * 100,
          unit: "%",
          digits: 1,
        },
        {
          label: "Round jet a Pelton would need",
          value: jet_mm,
          unit: "mm",
          digits: 0,
        },
        { label: "Jet speed", value: r.jet, unit: "m/s", digits: 2 },
        { label: "Rim speed", value: r.rim, unit: "m/s", digits: 2 },
        { label: "Runner speed", value: r.rpm, unit: "rpm", digits: 0 },
        {
          label: "Blade tip angle for smooth entry",
          value: r.blade_deg,
          unit: "°",
          digits: 1,
        },
        {
          label: "Relative speed at the inner rim",
          value: r.relativeInner,
          unit: "m/s",
          digits: 2,
        },
        {
          label: "Lost in the nozzle",
          value: r.nozzle_W / 1000,
          unit: "kW",
          digits: 2,
        },
        {
          label: "Lost to blade friction",
          value: r.friction_W / 1000,
          unit: "kW",
          digits: 2,
        },
        {
          label: "Left in the leaving water",
          value: r.exit_W / 1000,
          unit: "kW",
          digits: 2,
        },
      ],
      warning: !r.crosses
        ? "At this rim speed the stream cannot reach the open centre. The two-pass split is outside the model."
        : p.ratio === 0
          ? "Stalled. The water pushes hardest but does no work."
          : r.shaft_W < 0
            ? "Past runaway. The blades outrun the jet and the shaft would have to be driven."
            : undefined,
    };
  },
  plots(p) {
    const setup = setupOf(p);
    const sweep = ratios.map((x) => ({
      x,
      ...crossflowPoint({ ...setup, ratio: x }),
    }));
    const floor = (v: number) => Math.max(v, -sweep[0].input_W) / 1000;
    return [
      {
        title: "Hydraulic efficiency against rim speed",
        axis: "Rim / jet speed",
        unit: "%",
        lines: [
          {
            label: "Cross-flow",
            points: sweep.map((r) => ({
              x: r.x,
              y: Math.max(-100, r.efficiency * 100),
            })),
          },
          {
            label: "Pelton",
            points: ratios.map((x) => ({
              x,
              y: peltonAt(setup, x).efficiency * 100,
            })),
          },
        ],
        marker: { x: p.ratio, label: "Now" },
      },
      {
        title: "Work from each pass",
        axis: "Rim / jet speed",
        unit: "kW",
        lines: [
          {
            label: "First",
            points: sweep.map((r) => ({ x: r.x, y: floor(r.first_W) })),
          },
          {
            label: "Second",
            points: sweep.map((r) => ({ x: r.x, y: floor(r.second_W) })),
          },
          {
            label: "Both",
            points: sweep.map((r) => ({ x: r.x, y: floor(r.shaft_W) })),
          },
        ],
        marker: { x: p.ratio, label: "Now" },
      },
      {
        title: "Where the head goes",
        axis: "Rim / jet speed",
        unit: "kW",
        lines: [
          {
            label: "Shaft",
            points: sweep.map((r) => ({ x: r.x, y: floor(r.shaft_W) })),
          },
          {
            label: "Leaving",
            points: sweep.map((r) => ({ x: r.x, y: r.exit_W / 1000 })),
          },
          {
            label: "Friction + nozzle",
            points: sweep.map((r) => ({
              x: r.x,
              y: (r.friction_W + r.nozzle_W) / 1000,
            })),
          },
        ],
        marker: { x: p.ratio, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const setup = setupOf(p);
    const r = crossflowPoint(setup);
    const pelton = peltonAt(setup, 0.5);
    const hub: Vec = [-40, 2],
      outer = 30,
      inner = outer * p.inner;
    // The runner turns clockwise. Whole blade pitches per loop.
    const steps = Math.round(p.ratio * 2 * bladeCount);
    const spin = (-2 * Math.PI * phase * steps) / bladeCount;
    const { middle, lean, stream, p1, p5 } = crossflowLayout(p, r, hub, outer);
    const blade = (a: number) => {
      const from = polar(inner, a, hub),
        via = polar(middle, a, hub),
        to = polar(outer, a + lean, hub);
      return line(
        Array.from({ length: 7 }, (_, i): Vec => {
          const t = i / 6,
            k = 1 - t;
          return [
            k * k * from[0] + 2 * k * t * via[0] + t * t * to[0],
            k * k * from[1] + 2 * k * t * via[1] + t * t * to[1],
          ];
        }),
        { stroke: "accent", width: 1.2 },
      );
    };

    const share = (y: number, name: string, value: number, tone: Tone) => [
      text(
        [62, y - 1.4],
        name + " " + (value * 100).toFixed(0) + " %",
        tone,
        4,
        "end",
      ),
      rect(64, y - 2, Math.max(0.3, 30 * Math.max(0, Math.min(value, 1))), 4, {
        fill: tone,
        opacity: 0.8,
      }),
    ];
    const shapes: Shape[] = [
      // Tailrace.
      rect(-82, -58, 102, 7, { fill: "fluid", opacity: 0.35 }),
      line([
        [-82, -44],
        [-82, -58],
        [20, -58],
        [20, -44],
      ]),
      // Nozzle: a slot as wide as the drum, wrapped round part of the rim.
      polygon(
        [
          [-99, 46],
          [-62, 44],
          ...arcPoints(hub, outer + 1, 80 * rad, 122 * rad, 10),
          [-99, 28],
        ],
        { fill: "fluid", opacity: 0.3 },
      ),
      line([[-99, 46], [-62, 44], polar(outer + 1, 80 * rad, hub)], {
        stroke: "metal",
        width: 1.4,
      }),
      line([[-99, 28], polar(outer + 1, 122 * rad, hub)], {
        stroke: "metal",
        width: 1.4,
      }),
      // Runner: two rims with the blade ring between them.
      circle(hub, outer, { stroke: "metal", width: 0.8 }),
      circle(hub, inner, { stroke: "metal", width: 0.8 }),
      ...Array.from({ length: bladeCount }, (_, i) =>
        blade(spin + (2 * Math.PI * i) / bladeCount),
      ),
      line(stream, { stroke: "fluid", width: 3.2, opacity: 0.45 }),
      ...tracers(stream, 12, phase * 4, "fluid", 1.1),
      text([p1[0] + 24, p1[1] + 6], "pass 1", "fluid", 4.5),
      text(
        [Math.min(p5[0] + 15, 24), Math.max(p5[1] - 3, -40)],
        "pass 2",
        "fluid",
        4.5,
      ),
      text([-97, -38], r.rpm.toFixed(0) + " rpm", "accent", 5, "start"),
      text(
        [-44, 53.5],
        "η " +
          (r.efficiency * 100).toFixed(1) +
          " % · " +
          (r.shaft_W / 1000).toFixed(1) +
          " kW",
        "fluid",
        6,
      ),
      // Right panel: speeds, the split between passes and the Pelton.
      ...share(
        28,
        "pass 1",
        r.input_W > 0 ? r.first_W / r.input_W : 0,
        "fluid",
      ),
      ...share(
        19,
        "pass 2",
        r.input_W > 0 ? r.second_W / r.input_W : 0,
        "cool",
      ),
      ...share(10, "both", r.efficiency, "good"),
      // A Pelton bucket at its own best speed, fed the same water.
      ...share(-4, "Pelton", pelton.efficiency, "metal"),
    ];
    return shapes;
  },
  checks(p) {
    const setup = setupOf(p);
    const r = crossflowPoint(setup);
    const ledger = r.input_W - r.nozzle_W - r.friction_W - r.exit_W;
    const narrow = crossflowPoint({ ...setup, inner: 0.5 }),
      wide = crossflowPoint({ ...setup, inner: 0.8 });
    let best = 0,
      bestPower = -Infinity;
    for (let i = 0; i <= 1000; i++) {
      const power = crossflowPoint({ ...setup, ratio: i / 1000 }).shaft_W;
      if (power > bestPower) [best, bestPower] = [i / 1000, power];
    }
    const cosine = Math.cos(p.attack * rad);
    const peak = crossflowPoint({ ...setup, ratio: cosine / 2 });
    // A Pelton bucket that turns the jet through a full 180°.
    const flat = peltonPoint({
      head_m: p.head,
      jet_mm: 100,
      nozzle: p.nozzle,
      ratio: 0.5,
      exit_deg: 0,
      friction: p.friction,
      pitch_m: 1,
    });
    const perfect = crossflowPoint({
      ...setup,
      nozzle: 1,
      friction: 1,
      attack_deg: 0,
      ratio: 0.5,
    });
    const kW = (w: number) => (w / 1000).toFixed(2);
    return [
      check(
        "Count inlet flow once. The sum of work from both passes cannot exceed the water’s available energy",
        r.shaft_W <= r.input_W && near(r.shaft_W, ledger, 1e-9, 1e-6),
        `${r.mass.toFixed(0)} kg/s enters once and makes both passes. ${kW(r.first_W)} + ${kW(r.second_W)} = ${kW(r.shaft_W)} kW of ${kW(r.input_W)} kW available. Available less nozzle loss, blade friction and leaving kinetic energy is ${kW(ledger)} kW.`,
      ),
      check(
        "Moving the inner rim shifts work between the passes but leaves the total unchanged",
        near(narrow.shaft_W, wide.shaft_W, 1e-9, 1e-6) &&
          (p.ratio === 0 || narrow.first_W > wide.first_W),
        `Inner radius 0.5: ${kW(narrow.first_W)} + ${kW(narrow.second_W)} kW. Inner radius 0.8: ${kW(wide.first_W)} + ${kW(wide.second_W)} kW.`,
      ),
      check(
        "Shaft power peaks where the rim moves at half the jet’s whirl speed, V·cos α / 2",
        Math.abs(best - cosine / 2) <= 0.001 &&
          bestPower <= peak.shaft_W * (1 + 1e-12) + 1e-9,
        `A scan of 1,001 speeds peaks at ${best.toFixed(3)} of the jet speed. Half of cos ${p.attack}° is ${(cosine / 2).toFixed(3)}.`,
      ),
      check(
        "At its best speed the runner recovers cos²α of what a 180° Pelton bucket would",
        near(peak.efficiency, flat.efficiency * cosine ** 2, 1e-9),
        `Cross-flow ${(peak.efficiency * 100).toFixed(3)} % against ${(flat.efficiency * 100).toFixed(3)} % × cos²${p.attack}° = ${(flat.efficiency * cosine ** 2 * 100).toFixed(3)} %.`,
      ),
      check(
        "A loss-free runner fed a tangential jet at half its speed leaves the water at rest",
        near(perfect.efficiency, 1, 1e-12) && perfect.leaving < 1e-9,
        `Efficiency ${(perfect.efficiency * 100).toFixed(2)} % with the water leaving at ${perfect.leaving.toFixed(3)} m/s.`,
      ),
    ];
  },
};

export { setupOf as crossflowSetup, bladeCount };
