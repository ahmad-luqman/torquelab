import { rpmRad } from "../../common";
import { arrow, circle, line, polar, rect, sector, text } from "../shapes";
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

// Torque of a disc machine from the shear stress on its flat air gap.
// A ring of radius r and width dr carries a tangential force σ·2πr·dr at
// a lever arm r, so each gap face gives
//
//   T = ∫ σ(r)·2π·r² dr   from Ri to Ro
//
// With sinusoidal field and current sheet in phase, the mean shear stress
// is B̂·A/√2 for a peak flux density B̂ and an rms electric loading A, the
// same product as in MIT 6.685 chapter 1 (B₀·K₀ in rms terms).
//
// Two loadings are offered. `uniform` holds σ constant. `radial` has
// straight radial conductors: the same ampere-conductors cross every
// circle, so the loading falls as A(r) = A_inner·Ri/r.
export type DiscMachine = {
  outer_m: number;
  inner_m: number;
  peak_T: number;
  loading_A_m: number; // rms, at the inner radius
  faces: number; // air gaps that produce torque
  uniform: boolean;
};

const shearAtInner = (m: DiscMachine) =>
  (m.peak_T * m.loading_A_m) / Math.SQRT2;

export const shearStress = (m: DiscMachine, r: number) =>
  m.uniform ? shearAtInner(m) : (shearAtInner(m) * m.inner_m) / r;

// Composite Simpson rule over the ring, for any integrand.
export function overRing(m: DiscMachine, f: (r: number) => number, n = 200) {
  const h = (m.outer_m - m.inner_m) / n;
  let sum = f(m.inner_m) + f(m.outer_m);
  for (let i = 1; i < n; i++) sum += (i % 2 ? 4 : 2) * f(m.inner_m + i * h);
  return (sum * h) / 3;
}

// Torque and tangential force by integrating the shear stress numerically.
export function discTorque(m: DiscMachine) {
  const perFace = overRing(m, (r) => shearStress(m, r) * 2 * Math.PI * r * r);
  const force = overRing(m, (r) => shearStress(m, r) * 2 * Math.PI * r);
  return {
    torque_Nm: m.faces * perFace,
    force_N: m.faces * force,
    area_m2: m.faces * Math.PI * (m.outer_m ** 2 - m.inner_m ** 2),
  };
}

// The same torque in closed form.
export function discTorqueClosed(m: DiscMachine) {
  const s = shearAtInner(m);
  return (
    m.faces *
    (m.uniform
      ? ((2 * Math.PI) / 3) * s * (m.outer_m ** 3 - m.inner_m ** 3)
      : Math.PI * s * m.inner_m * (m.outer_m ** 2 - m.inner_m ** 2))
  );
}

// Radius ratio Ri/Ro that gives the most torque at a fixed outer radius,
// found by scanning the numerical integral and refining the best cell.
export function bestRatio(m: DiscMachine) {
  const at = (k: number) =>
    discTorque({ ...m, inner_m: k * m.outer_m }).torque_Nm;
  let best = 0.001;
  for (let i = 1; i < 1000; i++) if (at(i / 1000) > at(best)) best = i / 1000;
  let low = Math.max(0.0005, best - 0.001),
    high = Math.min(0.9995, best + 0.001);
  for (let i = 0; i < 60; i++) {
    const a = low + (high - low) / 3,
      b = high - (high - low) / 3;
    if (at(a) < at(b)) low = a;
    else high = b;
  }
  return (low + high) / 2;
}

// A drum (radial-flux) machine in the same cylindrical envelope: outer
// radius Ro, axial length h, and an air gap at `split` times Ro. Its
// torque is the shear stress on the gap cylinder times the gap radius.
export const drumTorque = (
  outer_m: number,
  length_m: number,
  split: number,
  stress_Pa: number,
) => 2 * Math.PI * (split * outer_m) ** 2 * length_m * stress_Pa;

const machineOf = (p: Params): DiscMachine => ({
  outer_m: p.outer / 1000,
  inner_m: (p.ratio * p.outer) / 1000,
  peak_T: p.field,
  loading_A_m: p.loading * 1000,
  faces: p.faces + 1,
  uniform: p.model === 1,
});

function compute(p: Params) {
  const m = machineOf(p);
  const disc = discTorque(m);
  const mean_Pa = disc.force_N / disc.area_m2; // area-weighted mean
  const length_m = p.length / 1000,
    split = p.split;
  const drum_Nm = drumTorque(m.outer_m, length_m, split, mean_Pa);
  const volume_m3 = Math.PI * m.outer_m ** 2 * length_m;
  return {
    m,
    disc,
    mean_Pa,
    drum_Nm,
    volume_m3,
    length_m,
    split,
    // Envelope length at which the drum machine catches up.
    even_m: disc.torque_Nm / drumTorque(m.outer_m, 1, split, mean_Pa),
  };
}
let memo: { key: string; value: ReturnType<typeof compute> } | undefined;
function state(p: Params) {
  const key = JSON.stringify(p);
  if (memo?.key !== key) memo = { key, value: compute(p) };
  return memo.value;
}
// The optimum scan depends only on the loading model.
let optimum: number | undefined;

const fixed = (v: number, digits = 2) => v.toFixed(digits);
const poles = 10; // drawn magnets; the torque model does not need a count

export const axialFluxMotor: Bench = {
  id: "axial-flux-motor",
  name: "Axial-flux PM motor",
  family: "Motors and drives",
  question:
    "When does a flat disc motor give more torque than a drum motor that fits the same envelope?",
  summary:
    "Shorten the envelope and the disc motor pulls ahead, because its torque comes from the faces, not the length. Then move the inner radius: with radial conductors the torque peaks near Ri/Ro = 0.58.",
  source: {
    label: "MIT OpenCourseWare 6.685 · Air-gap shear stress",
    url: "https://ocw.mit.edu/courses/6-685-electric-machines-fall-2013/06deccf046b565a8295e5ada36b252df_MIT6_685F13_chapter1.pdf#page=2",
  },
  related: "pmsm",
  limits: [
    "Shear stress is set by a stated flux density and electric loading. Nothing here checks that the copper can carry that loading at the inner radius or that the iron avoids saturation.",
    "Both machines are given the same mean shear stress and the same cylindrical envelope. That envelope is an assumed measure of active volume: end windings, housing and cooling are left out, and so is the split of length between rotor, stator and gaps.",
    "The drum machine’s gap radius is an assumed fraction of the outer radius. The comparison moves with it.",
    "Losses, the axial pull between the discs and the rotor’s mechanical speed limit are not modelled.",
  ],
  controls: [
    {
      title: "Disc",
      items: [
        control("outer", "Outer radius", 150, 50, 300, "mm", 5),
        control("ratio", "Inner to outer radius", 0.58, 0.2, 0.9, "", 0.01),
        choice("faces", "Air gaps", ["One", "Two (stator between two rotors)"]),
      ],
    },
    {
      title: "Loading",
      items: [
        control("field", "Gap flux density (peak)", 0.8, 0.3, 1.2, "T", 0.01),
        control("loading", "Electric loading at Ri (rms)", 40, 5, 100, "kA/m"),
        choice("model", "Conductors", [
          "Radial, loading falls as 1/r",
          "Uniform shear stress",
        ]),
      ],
    },
    {
      title: "Envelope",
      items: [
        control("length", "Axial length", 80, 20, 300, "mm", 5),
        control(
          "split",
          "Drum gap radius / outer radius",
          0.6,
          0.4,
          0.8,
          "",
          0.01,
        ),
        control("speed", "Shaft speed", 3000, 0, 10000, "rpm", 100),
      ],
    },
  ],
  solve(p) {
    const s = state(p),
      { m } = s;
    const w = p.speed * rpmRad;
    return {
      readings: [
        {
          label: "Disc motor torque",
          value: s.disc.torque_Nm,
          unit: "N·m",
          digits: 1,
        },
        {
          label: "Drum motor torque, same envelope",
          value: s.drum_Nm,
          unit: "N·m",
          digits: 1,
        },
        {
          label: "Disc over drum",
          value: s.drum_Nm > 0 ? s.disc.torque_Nm / s.drum_Nm : 0,
          unit: "×",
          digits: 2,
        },
        {
          label: "Envelope length where they match",
          value: s.even_m * 1000,
          unit: "mm",
        },
        {
          label: "Mean shear stress",
          value: s.mean_Pa / 1000,
          unit: "kPa",
          digits: 2,
        },
        {
          label: "Shear stress at the inner radius",
          value: shearStress(m, m.inner_m) / 1000,
          unit: "kPa",
          digits: 2,
        },
        {
          label: "Shear stress at the outer radius",
          value: shearStress(m, m.outer_m) / 1000,
          unit: "kPa",
          digits: 2,
        },
        {
          label: "Effective radius of the force",
          value: (1000 * s.disc.torque_Nm) / s.disc.force_N,
          unit: "mm",
        },
        {
          label: "Disc torque per envelope volume",
          value: s.disc.torque_Nm / s.volume_m3 / 1000,
          unit: "kN·m/m³",
          digits: 2,
        },
        {
          label: "Drum torque per envelope volume",
          value: s.drum_Nm / s.volume_m3 / 1000,
          unit: "kN·m/m³",
          digits: 2,
        },
        {
          label: "Disc shaft power",
          value: (s.disc.torque_Nm * w) / 1000,
          unit: "kW",
          digits: 2,
        },
        {
          label: "Ampere-conductors at the inner radius",
          value: (m.loading_A_m * 2 * Math.PI * m.inner_m) / 1000,
          unit: "kA",
          digits: 2,
        },
      ],
    };
  },
  plots(p) {
    const s = state(p),
      { m } = s;
    const radii = Array.from(
      { length: 61 },
      (_, i) => m.inner_m + ((m.outer_m - m.inner_m) * i) / 60,
    );
    const ratios = Array.from({ length: 91 }, (_, i) => 0.05 + i * 0.01);
    const lengths = Array.from({ length: 57 }, (_, i) => 20 + 5 * i);
    const other = { ...m, uniform: !m.uniform };
    const name = (uniform: boolean) =>
      uniform ? "Uniform shear" : "Radial winding";
    return [
      {
        title: "Shear stress across the ring",
        axis: "Radius (mm)",
        unit: "kPa",
        lines: [m, other].map((machine) => ({
          label: name(machine.uniform),
          points: radii.map((r) => ({
            x: r * 1000,
            y: shearStress(machine, r) / 1000,
          })),
        })),
      },
      {
        title: "Torque against inner radius / outer radius",
        axis: "Ri / Ro",
        unit: "N·m",
        lines: [m, other].map((machine) => ({
          label: name(machine.uniform),
          points: ratios.map((x) => ({
            x,
            y: discTorqueClosed({ ...machine, inner_m: x * m.outer_m }),
          })),
        })),
        marker: { x: p.ratio, label: "Now" },
      },
      {
        title: "Disc and drum against envelope length",
        axis: "Envelope length (mm)",
        unit: "N·m",
        lines: [
          {
            label: "Disc motor",
            points: lengths.map((x) => ({ x, y: s.disc.torque_Nm })),
          },
          {
            label: "Drum motor",
            points: lengths.map((x) => ({
              x,
              y: drumTorque(m.outer_m, x / 1000, s.split, s.mean_Pa),
            })),
          },
        ],
        marker: { x: p.length, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const s = state(p),
      { m } = s;
    // Face view on the right, scaled with the outer radius.
    const face: Vec = [50, 5];
    const R = 22 + (18 * (p.outer - 50)) / 250,
      r = p.ratio * R;
    const pitch = (2 * Math.PI) / poles;
    const spin = Math.round(p.speed / 1000) * 2 * pitch * phase;
    const shapes: Shape[] = [
      circle(face, R + 2.5, { fill: "dark", stroke: "metal", width: 0.8 }),
    ];
    for (let i = 0; i < poles; i++)
      shapes.push(
        sector(
          face,
          r,
          R,
          spin + (i + 0.08) * pitch,
          spin + (i + 0.92) * pitch,
          {
            fill: i % 2 ? "muted" : "field",
            opacity: 0.85,
          },
        ),
      );
    shapes.push(circle(face, Math.max(1.5, r - 1.5), { fill: "dark" }));
    // Radial conductors of the stator, seen through the rotor.
    for (let i = 0; i < 30; i++) {
      const a = (i * Math.PI) / 15;
      shapes.push(
        line([polar(r, a, face), polar(R, a, face)], {
          stroke: "metal",
          width: 0.35,
          opacity: 0.55,
        }),
      );
    }
    // Shear force per unit radius at three radii: σ·2πr, drawn tangentially.
    const largest = Math.max(
      shearStress(m, m.inner_m) * m.inner_m,
      shearStress(m, m.outer_m) * m.outer_m,
    );
    for (const f of [0.12, 0.5, 0.88]) {
      const radius = r + f * (R - r),
        metres = m.inner_m + f * (m.outer_m - m.inner_m);
      const reach =
        (0.5 * shearStress(m, metres) * metres) / Math.max(largest, 1e-9);
      for (const a of [
        0.35,
        0.35 + (2 * Math.PI) / 3,
        0.35 + (4 * Math.PI) / 3,
      ])
        shapes.push(
          arrow(
            polar(radius, a - reach * (R / radius) * 0.5, face),
            polar(radius, a + reach * (R / radius) * 0.5, face),
            "force",
          ),
        );
    }

    // Section through the shaft on the left. Lengths scale with the envelope.
    const axis: Vec = [-58, 5];
    const width = 10 + (26 * (p.length - 20)) / 280;
    const twin = m.faces === 2;
    const gap = 2.2;
    // Layers from left to right: rotor, gap, stator (, gap, rotor).
    const parts = twin
      ? [0.26, 0.48, 0.26].map((f) => f * (width - 2 * gap))
      : [0.42, 0.58].map((f) => f * (width - gap));
    let x = axis[0] - width / 2;
    const gaps: number[] = [];
    parts.forEach((thickness, i) => {
      const rotor = twin ? i !== 1 : i === 0;
      for (const side of [1, -1]) {
        const y0 = axis[1] + side * r,
          y1 = axis[1] + side * R;
        shapes.push(
          rect(x, Math.min(y0, y1), thickness, Math.abs(y1 - y0), {
            fill: rotor ? "field" : "dark",
            stroke: "metal",
            width: 0.5,
            opacity: rotor ? 0.85 : 1,
          }),
        );
        if (!rotor)
          shapes.push(
            rect(
              x + 0.2 * thickness,
              Math.min(y0, y1) + 1.2,
              0.6 * thickness,
              Math.abs(y1 - y0) - 2.4,
              { fill: "hot", opacity: 0.8 },
            ),
          );
      }
      if (rotor)
        shapes.push(
          rect(x, axis[1] - r, thickness, 2 * r, {
            fill: "metal",
            opacity: 0.5,
          }),
        );
      x += thickness;
      if (i < parts.length - 1) {
        gaps.push(x + gap / 2);
        x += gap;
      }
    });
    shapes.push(
      rect(axis[0] - width / 2 - 9, axis[1] - 2, width + 18, 4, {
        fill: "metal",
      }),
    );
    // Flux crosses each gap along the shaft.
    for (const g of gaps)
      for (const side of [1, -1])
        shapes.push(
          arrow(
            [g - 5.5, axis[1] + side * (r + 0.5 * (R - r))],
            [g + 5.5, axis[1] + side * (r + 0.5 * (R - r))],
            "field",
          ),
        );
    shapes.push(
      text([axis[0], 53], "section along the shaft", "muted", 4),
      text([face[0], 53], "face of the gap", "muted", 4),
      text([axis[0], -43], "flux crosses the flat gap", "field", 4),
      text([face[0], -43], "arrows: shear force per mm of radius", "force", 4),
      text(
        [0, -54],
        "disc " +
          fixed(s.disc.torque_Nm, 0) +
          " N·m · drum in the same envelope " +
          fixed(s.drum_Nm, 0) +
          " N·m",
        "accent",
        5,
      ),
    );
    return shapes;
  },
  checks(p) {
    const s = state(p),
      { m } = s;
    const uniform = { ...m, uniform: true },
      radial = { ...m, uniform: false };
    const stress = shearStress(uniform, m.inner_m);
    const integrated = discTorque(uniform).torque_Nm / m.faces,
      closed = ((2 * Math.PI) / 3) * stress * (m.outer_m ** 3 - m.inner_m ** 3);
    optimum ??= bestRatio({ ...radial, faces: 1 });
    // EMF of one radial conductor, ∫ B·ω·r dr, times the rms ampere-
    // conductors that cross the inner circle.
    const w = p.speed * rpmRad;
    const emf = overRing(radial, (r) => (m.peak_T / Math.SQRT2) * w * r),
      amps = m.loading_A_m * 2 * Math.PI * m.inner_m;
    const electrical = m.faces * emf * amps,
      mechanical = discTorque(radial).torque_Nm * w;
    const doubled = discTorque({
      ...m,
      outer_m: 2 * m.outer_m,
      inner_m: 2 * m.inner_m,
    }).torque_Nm;
    const ring = discTorque(radial),
      arm = ring.torque_Nm / ring.force_N;
    return [
      check(
        "For uniform shear stress σ the integrated torque equals (2π/3)·σ·(Ro³ − Ri³); for a fixed outer radius the torque of a machine with constant electric loading at the inner radius is maximised near Ri/Ro = 1/√3",
        near(integrated, closed, 1e-9) &&
          Math.abs(optimum - 1 / Math.sqrt(3)) < 1e-5,
        `Per gap at ${fixed(stress / 1000, 2)} kPa: Simpson integral ${fixed(integrated, 4)} N·m against ${fixed(closed, 4)} N·m. Scanning Ri/Ro with radial conductors puts the peak at ${fixed(optimum, 5)} against 1/√3 = ${fixed(1 / Math.sqrt(3), 5)}.`,
      ),
      check(
        "With radial conductors the back-EMF power equals torque times speed",
        near(electrical, mechanical, 1e-9, 1e-9),
        `Conductor EMF ${fixed(emf, 3)} V rms times ${fixed(amps / 1000, 2)} kA${m.faces === 2 ? " on each of two gaps" : ""} gives ${fixed(electrical / 1000, 3)} kW against ${fixed(mechanical / 1000, 3)} kW from the shear integral at ${p.speed} rpm.`,
      ),
      check(
        "At a fixed radius ratio and loading, doubling the outer radius multiplies the torque by eight",
        near(doubled, 8 * s.disc.torque_Nm, 1e-9),
        `${fixed(s.disc.torque_Nm, 2)} N·m becomes ${fixed(doubled, 2)} N·m, a ratio of ${fixed(doubled / s.disc.torque_Nm, 4)}.`,
      ),
      check(
        "With radial conductors the tangential force acts at the mean radius (Ro + Ri)/2",
        near(arm, (m.outer_m + m.inner_m) / 2, 1e-9),
        `Integrated torque over integrated force ${fixed(arm * 1000, 3)} mm against ${fixed(((m.outer_m + m.inner_m) / 2) * 1000, 3)} mm.`,
      ),
    ];
  },
};

export { state as discState, poles as discPoles };
