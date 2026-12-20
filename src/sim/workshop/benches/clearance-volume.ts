import { saturation } from "../../water";
import { circle, line, polygon, rect, text } from "../shapes";
import {
  check,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
  type Vec,
} from "../types";

// One end of a steam cylinder on an ideal indicator diagram. Volumes are
// in m³ and pressures absolute in Pa. Steam expands and is compressed
// along p V = constant, the hyperbola of the classic hypothetical diagram.
export type CylinderSetup = {
  supply_Pa: number; // admission pressure p₁
  back_Pa: number; // exhaust pressure p_b
  swept_m3: number;
  clearance: number; // clearance volume as a fraction of swept volume
  cutoff: number; // fraction of the stroke at which admission ends
  closure: number; // fraction of the return stroke left when exhaust closes
};

export function diagram(s: CylinderSetup) {
  const { supply_Pa: p1, back_Pa: pb, swept_m3: swept } = s;
  const clear = s.clearance * swept,
    cut = clear + s.cutoff * swept, // V₁, admission ends
    full = clear + swept, // V₂, release at the end of the stroke
    shut = clear + s.closure * swept; // exhaust closes
  // Compression cannot pass the supply pressure: the valve lifts and the
  // surplus goes back to the steam chest (assumed).
  const lift = shut > 0 ? Math.max(clear, (pb * shut) / p1) : clear;
  const forward = (v: number) => (v <= cut ? p1 : (p1 * cut) / v);
  const back = (v: number) =>
    v >= shut ? pb : v >= lift ? (pb * shut) / v : p1;
  const admission_J = p1 * (cut - clear),
    expansion_J = cut > 0 ? p1 * cut * Math.log(full / cut) : 0,
    exhaust_J = pb * (full - shut),
    compression_J = shut > lift ? pb * shut * Math.log(shut / lift) : 0,
    return_J = p1 * (lift - clear);
  const work_J =
    admission_J + expansion_J - exhaust_J - compression_J - return_J;
  // One density law for the whole diagram: mass = p V / (p₁ v₁), with v₁
  // the IF97 volume of dry saturated steam at the supply pressure.
  const v1 = saturation(p1).vapor.v;
  const mass = (p: number, v: number) => (p * v) / (p1 * v1);
  const cushion_kg = mass(pb, shut);
  const steam_kg = mass(p1, cut) - cushion_kg;
  return {
    clear,
    cut,
    full,
    shut,
    lift,
    forward,
    back,
    admission_J,
    expansion_J,
    exhaust_J,
    compression_J,
    return_J,
    work_J,
    mep_Pa: work_J / swept,
    release_Pa: (p1 * cut) / full,
    compressed_Pa:
      shut > 0 ? Math.min(p1, (pb * shut) / Math.max(clear, lift)) : pb,
    ratio: full / cut,
    v1,
    cushion_kg,
    steam_kg,
    // Steam that only raises the clearance to supply pressure.
    refill_kg: steam_kg - mass(p1, s.cutoff * swept),
    kgPerKWh: work_J > 0 ? (steam_kg / work_J) * 3.6e6 : 0,
  };
}

// The exhaust closure whose compression just reaches supply pressure.
export const fullCushion = (s: CylinderSetup) =>
  s.clearance * (s.supply_Pa / s.back_Pa - 1);

function simpson(f: (x: number) => number, a: number, b: number, n = 2000) {
  if (!(b > a)) return 0;
  const h = (b - a) / n;
  let sum = f(a) + f(b);
  for (let i = 1; i < n; i++) sum += (i % 2 ? 4 : 2) * f(a + i * h);
  return (sum * h) / 3;
}

// ∮ p dV by Simpson's rule on the plotted pressures, with a break at
// every valve event.
export function loopWork_J(s: CylinderSetup) {
  const d = diagram(s);
  return (
    simpson(d.forward, d.clear, d.cut) +
    simpson(d.forward, d.cut, d.full) -
    simpson(d.back, d.clear, d.lift) -
    simpson(d.back, d.lift, d.shut) -
    simpson(d.back, d.shut, d.full)
  );
}

const setupOf = (p: Params): CylinderSetup => ({
  supply_Pa: p.supply * 1e5,
  back_Pa: p.back * 1e5,
  swept_m3: p.swept / 1000,
  clearance: p.clearance / 100,
  cutoff: p.cutoff / 100,
  closure: p.closure / 100,
});

const fixed = (v: number, digits = 2) => v.toFixed(digits);

export { setupOf as cylinderSetup };
export function cylinderSample(
  s: CylinderSetup,
  d: ReturnType<typeof diagram>,
  phase: number,
) {
  // Out on the first half of the cycle, back on the second.
  const out = phase < 0.5;
  const travel = (1 - Math.cos(2 * Math.PI * phase)) / 2;
  const volume = d.clear + travel * s.swept_m3;
  const pressure = out ? d.forward(volume) : d.back(volume);
  const event = out
    ? volume <= d.cut
      ? "admission"
      : "expansion"
    : volume >= d.shut
      ? "exhaust"
      : volume > d.lift
        ? "compression"
        : "back to the chest";
  return { travel, volume, pressure, event };
}

export const clearanceVolume: Bench = {
  id: "clearance-volume",
  name: "Cylinder clearance volume",
  family: "Power systems",
  question:
    "What does the space left at the end of a steam cylinder cost in work and in steam?",
  summary:
    "Open up the clearance and watch the steam used per stroke rise faster than the work. Then close the exhaust earlier: the trapped steam cushions the clearance, and the diagram loses a corner to compression.",
  source: {
    label: "Wikipedia · Indicator diagram",
    url: "https://en.wikipedia.org/wiki/Indicator_diagram",
  },
  related: "steam",
  limits: [
    "Expansion and compression follow p V = constant, the usual hypothetical diagram. It is not an isentrope of steam, and it sets no temperature.",
    "Steam mass uses the same law, p V = m p₁ v₁, anchored on IF97 dry saturated steam at the supply pressure. Wall condensation, leakage and wet steam at cut-off, which often cost more than clearance, are left out.",
    "Valves open and close instantly and release is at the end of the stroke. Real diagrams are rounded by wire-drawing, early release and lead.",
    "Compression is capped at the supply pressure, with the surplus returned to the steam chest. One cylinder end is shown and the rod area is ignored.",
  ],
  controls: [
    {
      title: "Steam",
      items: [
        control("supply", "Admission pressure", 12, 4, 20, "bar abs", 0.5),
        control("back", "Back pressure", 1, 0.2, 2, "bar abs", 0.1),
      ],
    },
    {
      title: "Valve events",
      items: [
        control("cutoff", "Admission cut-off", 30, 5, 100, "%"),
        control("closure", "Stroke left at exhaust closure", 20, 0, 60, "%"),
      ],
    },
    {
      title: "Cylinder",
      items: [
        control("clearance", "Clearance volume", 8, 0, 20, "%", 0.5),
        control("swept", "Swept volume", 28, 10, 50, "L"),
      ],
    },
  ],
  solve(p) {
    const s = setupOf(p),
      d = diagram(s);
    const tight = diagram({ ...s, clearance: 0, closure: 0 });
    const cushion = fullCushion(s);
    return {
      readings: [
        {
          label: "Mean effective pressure",
          value: d.mep_Pa / 1e5,
          unit: "bar",
          digits: 3,
        },
        {
          label: "Steam per unit of work",
          value: d.kgPerKWh,
          unit: "kg/kWh",
          digits: 2,
        },
        {
          label: "Indicated work per stroke",
          value: d.work_J / 1000,
          unit: "kJ",
          digits: 3,
        },
        {
          label: "Steam per stroke",
          value: d.steam_kg * 1000,
          unit: "g",
          digits: 2,
        },
        {
          label: "Of which refills the clearance",
          value: d.refill_kg * 1000,
          unit: "g",
          digits: 2,
        },
        {
          label: "Cushion steam trapped",
          value: d.cushion_kg * 1000,
          unit: "g",
          digits: 2,
        },
        { label: "True expansion ratio", value: d.ratio, unit: "", digits: 3 },
        {
          label: "Pressure at release",
          value: d.release_Pa / 1e5,
          unit: "bar",
          digits: 3,
        },
        {
          label: "Pressure after compression",
          value: d.compressed_Pa / 1e5,
          unit: "bar",
          digits: 3,
        },
        {
          label: "No clearance: mean effective pressure",
          value: tight.mep_Pa / 1e5,
          unit: "bar",
          digits: 3,
        },
        {
          label: "No clearance: steam per unit of work",
          value: tight.kgPerKWh,
          unit: "kg/kWh",
          digits: 2,
        },
        {
          label: "Closure for a full cushion",
          value: Math.min(100, 100 * cushion),
          unit: "%",
          digits: 1,
        },
      ],
      warning:
        d.work_J <= 0
          ? "The loop has no net area. Compression and back pressure take all the work."
          : d.release_Pa < s.back_Pa
            ? "The steam expands below the back pressure before release. The toe of the diagram is negative work."
            : d.lift > d.clear
              ? "Compression reaches the supply pressure before the end of the stroke and pushes steam back to the chest."
              : undefined,
    };
  },
  plots(p) {
    const s = setupOf(p),
      d = diagram(s);
    const tight = diagram({ ...s, clearance: 0, closure: 0 });
    const travel = Array.from({ length: 201 }, (_, i) => i / 2);
    const at = (x: number, whole: typeof d) =>
      whole.clear + (x / 100) * s.swept_m3;
    const gaps = Array.from({ length: 81 }, (_, i) => i / 4);
    const open = gaps.map((x) =>
        diagram({ ...s, clearance: x / 100, closure: 0 }),
      ),
      closed = gaps.map((x) => diagram({ ...s, clearance: x / 100 }));
    // A loop without area has no steam rate. Hold the curve at the top.
    const worst =
      2 * Math.max(1, ...[...open, ...closed].map((v) => v.kgPerKWh));
    const rate = (v: typeof d) => (v.work_J > 0 ? v.kgPerKWh : worst);
    return [
      {
        title: "Indicator diagram",
        axis: "Stroke (%)",
        unit: "bar",
        lines: [
          {
            label: "Forward",
            points: travel.map((x) => ({ x, y: d.forward(at(x, d)) / 1e5 })),
          },
          {
            label: "No clearance",
            points: travel.map((x) => ({
              x,
              y: tight.forward(at(x, tight)) / 1e5,
            })),
          },
          {
            label: "Return",
            points: travel.map((x) => ({ x, y: d.back(at(x, d)) / 1e5 })),
          },
        ],
        marker: { x: p.cutoff, label: "Cut-off" },
      },
      {
        title: "Mean effective pressure against clearance",
        axis: "Clearance (%)",
        unit: "bar",
        lines: [
          {
            label: "No compression",
            points: gaps.map((x, i) => ({ x, y: open[i].mep_Pa / 1e5 })),
          },
          {
            label: "This closure",
            points: gaps.map((x, i) => ({ x, y: closed[i].mep_Pa / 1e5 })),
          },
        ],
        marker: { x: p.clearance, label: "Now" },
      },
      {
        title: "Steam per unit of work against clearance",
        axis: "Clearance (%)",
        unit: "kg/kWh",
        lines: [
          {
            label: "No compression",
            points: gaps.map((x, i) => ({ x, y: rate(open[i]) })),
          },
          {
            label: "This closure",
            points: gaps.map((x, i) => ({ x, y: rate(closed[i]) })),
          },
        ],
        marker: { x: p.clearance, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const s = setupOf(p),
      d = diagram(s);
    const { travel, volume, pressure, event } = cylinderSample(s, d, phase);
    const head = -94,
      stroke = 58,
      gap = stroke * s.clearance,
      face = head + gap + stroke * travel;
    const admitting = event === "admission" || event === "back to the chest",
      exhausting = event === "exhaust";
    // Small p–V diagram on the right, with volume measured from zero.
    const left = 40,
      base = -34,
      wide = 54,
      tall = 62;
    const map = (v: number, q: number): Vec => [
      left + (wide * v) / d.full,
      base + (tall * q) / s.supply_Pa,
    ];
    const steps = Array.from(
      { length: 41 },
      (_, i) => d.clear + (i / 40) * s.swept_m3,
    );
    const loop: Vec[] = [
      map(d.clear, s.supply_Pa),
      map(d.cut, s.supply_Pa),
      ...steps.filter((v) => v > d.cut).map((v) => map(v, d.forward(v))),
      map(d.full, s.back_Pa),
      map(d.shut, s.back_Pa),
      ...steps
        .filter((v) => v < d.shut && v > d.lift)
        .reverse()
        .map((v) => map(v, d.back(v))),
      map(d.lift, d.compressed_Pa),
    ];
    const shapes: Shape[] = [
      // Cylinder barrel, head and cover.
      rect(head - 4, -26, 4, 52, { fill: "metal" }),
      line(
        [
          [head, 24],
          [-12, 24],
          [-12, 4],
        ],
        { stroke: "metal", width: 2 },
      ),
      line(
        [
          [head, -24],
          [-12, -24],
          [-12, -4],
        ],
        { stroke: "metal", width: 2 },
      ),
      // Working steam, tinted by what the valves are doing.
      rect(head, -23, face - head, 46, {
        fill: admitting ? "hot" : exhausting ? "cool" : "gas",
        opacity: 0.2 + 0.6 * Math.min(1, pressure / s.supply_Pa),
      }),
      // Clearance space: what is left at the inner dead centre.
      line(
        [
          [head + gap, -23],
          [head + gap, 23],
        ],
        { stroke: "force", dash: true, width: 0.7 },
      ),
      // Piston and rod.
      rect(face, -23, 5, 46, { fill: "accent" }),
      rect(face + 5, -2, 42, 4, { fill: "metal" }),
      // Steam chest: inlet above, exhaust below. A port lights when open.
      rect(head - 2, 30, 20, 7, { fill: "dark", stroke: "metal", width: 0.8 }),
      rect(head + 4, 24, 5, 7, { fill: admitting ? "hot" : "dark" }),
      rect(head - 2, -37, 20, 7, { fill: "dark", stroke: "metal", width: 0.8 }),
      rect(head + 4, -31, 5, 7, { fill: exhausting ? "cool" : "dark" }),
      text(
        [head + 22, 32],
        "steam " + fixed(p.supply, 1) + " bar",
        "hot",
        4,
        "start",
      ),
      text(
        [head + 22, -36.5],
        "exhaust " + fixed(p.back, 1) + " bar",
        "cool",
        4,
        "start",
      ),
      text(
        [head + Math.max(gap / 2, 8), -46],
        "clearance " + fixed(p.clearance, 1) + "%",
        "force",
        4.5,
        "start",
      ),
      text(
        [-52, 50],
        event + " · " + fixed(pressure / 1e5, 2) + " bar",
        "accent",
        5.5,
      ),
      // Indicator diagram.
      line(
        [
          [left, base + tall + 4],
          [left, base],
          [left + wide + 3, base],
        ],
        { stroke: "muted", width: 0.6 },
      ),
      polygon(loop, {
        fill: "gas",
        stroke: "metal",
        width: 0.9,
        opacity: 0.55,
      }),
      line([map(d.clear, 0), map(d.clear, s.supply_Pa)], {
        stroke: "force",
        dash: true,
        width: 0.6,
      }),
      circle(map(volume, pressure), 1.8, { fill: "accent" }),
      text([left + 3, base + tall + 5], "p", "muted", 4.5),
      text([left + wide + 2, base - 7], "V", "muted", 4.5),
      text(
        [left + wide / 2, 50],
        "mep " + fixed(d.mep_Pa / 1e5, 2) + " bar",
        "muted",
        5,
      ),
      text(
        [97, -48],
        "steam " + fixed(d.steam_kg * 1000, 1) + " g a stroke",
        "muted",
        4.5,
        "end",
      ),
    ];
    return shapes;
  },
  checks(p) {
    const s = setupOf(p),
      d = diagram(s);
    const numeric = loopWork_J(s);
    const tight = diagram({ ...s, clearance: 0, closure: 0 });
    const r = 1 / s.cutoff;
    const textbook =
      s.supply_Pa * s.cutoff * s.swept_m3 * (1 + Math.log(r)) -
      s.back_Pa * s.swept_m3;
    // A clearance sized so that closing the exhaust at half stroke
    // compresses the trapped steam exactly to the supply pressure.
    const cushioned = {
      ...s,
      clearance: 0.5 / (s.supply_Pa / s.back_Pa - 1),
      closure: 0.5,
    };
    const soft = diagram(cushioned);
    const swept_kg = (s.cutoff * s.swept_m3) / soft.v1;
    const block = diagram({ ...s, cutoff: 1, closure: 0 });
    // Chest side: what admission adds to the clearance contents, less what
    // compression pushes back. Exhaust side: release less what is trapped.
    const scale = s.supply_Pa * d.v1;
    const drawn_kg =
      (s.supply_Pa * d.cut - d.compressed_Pa * d.clear) / scale -
      (s.supply_Pa * (d.lift - d.clear)) / scale;
    const exhausted_kg = (d.release_Pa * d.full - s.back_Pa * d.shut) / scale;
    return [
      check(
        "Clearance volume is added separately: without it and without compression the work is p₁V₁(1 + ln r) − p_b V₂",
        near(tight.work_J, textbook, 1e-12) && near(tight.ratio, r, 1e-12),
        `With r = ${fixed(r, 3)} the model gives ${fixed(tight.work_J, 3)} J and the textbook form ${fixed(textbook, 3)} J. Clearance of ${fixed(p.clearance, 1)}% lowers the true ratio to ${fixed(d.ratio, 3)}.`,
      ),
      check(
        "Indicated work from integrating p dV round the loop equals the sum of the segments",
        near(numeric, d.work_J, 1e-8, 1e-9 * s.supply_Pa * s.swept_m3),
        `Simpson's rule gives ${fixed(numeric, 4)} J. Admission ${fixed(d.admission_J, 1)} + expansion ${fixed(d.expansion_J, 1)} − exhaust ${fixed(d.exhaust_J, 1)} − compression ${fixed(d.compression_J + d.return_J, 1)} = ${fixed(d.work_J, 4)} J.`,
      ),
      check(
        "Compression that just reaches the supply pressure leaves no clearance to refill",
        near(soft.compressed_Pa, s.supply_Pa, 1e-9) &&
          near(soft.steam_kg, swept_kg, 1e-9) &&
          Math.abs(soft.refill_kg) < 1e-9 * swept_kg,
        `With ${fixed(100 * cushioned.clearance, 2)}% clearance and the exhaust closed at half stroke, compression ends at ${fixed(soft.compressed_Pa / 1e5, 3)} bar and the stroke takes ${fixed(soft.steam_kg * 1000, 3)} g, the ${fixed(swept_kg * 1000, 3)} g that fills the admission volume.`,
      ),
      check(
        "With steam admitted for the full stroke the work is (p₁ − p_b) V_s whatever the clearance",
        near(block.work_J, (s.supply_Pa - s.back_Pa) * s.swept_m3, 1e-12) &&
          block.steam_kg >= (s.swept_m3 / block.v1) * (1 - 1e-12),
        `${fixed(block.work_J, 2)} J against ${fixed((s.supply_Pa - s.back_Pa) * s.swept_m3, 2)} J, while the clearance adds ${fixed(block.refill_kg * 1000, 2)} g of steam that does no work.`,
      ),
      check(
        "Over a cycle the steam drawn from the chest equals the steam sent to exhaust",
        near(drawn_kg, exhausted_kg, 1e-10, 1e-15) &&
          near(d.steam_kg, exhausted_kg, 1e-10, 1e-15),
        `${fixed(drawn_kg * 1000, 4)} g enters past the inlet valve and ${fixed(exhausted_kg * 1000, 4)} g leaves at release, with ${fixed(d.cushion_kg * 1000, 4)} g trapped as cushion.`,
      ),
    ];
  },
};
