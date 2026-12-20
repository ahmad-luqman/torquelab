import { defaults, getMachine } from "../../catalog";
import { motor } from "../../electric";
import { fieldVector, type Annulus } from "../../field";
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

// A surface-magnet rotor inside a slotted three-phase stator, modelled as
// a smooth bore. Two routes to the torque share only B, the turns and the
// geometry:
//
//   field route    T = r²·l·∮ B(θ)·K(θ) dθ      Maxwell shear B·K on the rotor
//   circuit route  T = 1.5·p·λ·iq               λ = kw·N·(2·B̂·r·l/p)
//
// B(θ) is the radial flux density of the existing one-harmonic field probe
// at the stator bore. K(θ) is the stator current sheet: the ampere-
// conductors of each slot spread evenly over its slot pitch. Currents are
// peak values, with the dq convention of src/sim/pmDrive.ts.
export type GapMachine = {
  pairs: number;
  perPolePhase: number; // slots per pole per phase, q
  shortSlots: number; // slots by which each coil is shorter than a pole pitch
  turnsPerCoil: number;
  rotor_m: number; // rotor radius
  gap_m: number;
  length_m: number; // active length
  peak_T: number; // radial fundamental at mid-gap
};

// Double-layer winding in 60° phase belts, in the order a, −c, b, −a, c, −b.
const beltPhase = [0, 2, 1, 0, 2, 1],
  beltSign = [1, -1, 1, -1, 1, -1];

export function winding(m: GapMachine) {
  const q = m.perPolePhase,
    slots = 6 * m.pairs * q,
    pitch = 3 * q - m.shortSlots, // coil span in slots
    slot = (2 * Math.PI) / slots, // mechanical slot pitch
    electrical = Math.PI / (3 * q); // electrical slot pitch
  // Distribution over the belt, short pitching, and the spread of each
  // slot's current over one slot pitch.
  const kd = Math.sin((q * electrical) / 2) / (q * Math.sin(electrical / 2)),
    kp = Math.sin(((pitch / (3 * q)) * Math.PI) / 2),
    ks = Math.sin(electrical / 2) / (electrical / 2);
  return {
    slots,
    pitch,
    slot,
    turns: 2 * m.pairs * q * m.turnsPerCoil, // series turns per phase
    kd,
    kp,
    ks,
    kw: kd * kp * ks,
    // Magnetic axis of phase a: the centre of the coils of its first belt.
    axis: ((q + pitch) / 2) * slot,
  };
}

const annulus = (m: GapMachine, rotorAngle: number): Annulus => ({
  rotor: m.rotor_m,
  stator: m.rotor_m + m.gap_m,
  pairs: m.pairs,
  peak: m.peak_T,
  phase: rotorAngle,
  outerSource: false,
});

// Radial flux density at the stator bore, from the existing field probe.
export const boreField = (m: GapMachine, rotorAngle: number, theta: number) =>
  fieldVector(annulus(m, rotorAngle), m.rotor_m + m.gap_m, theta).radial;

// Magnet flux linking one phase when its axis faces a pole. Each turn
// spans a pole pitch of bore area and sees 2·B̂·r·l/p.
export function fluxLinkage(m: GapMachine) {
  const w = winding(m),
    bore = m.rotor_m + m.gap_m;
  const perPole = (2 * boreField(m, 0, 0) * bore * m.length_m) / m.pairs;
  return w.kw * w.turns * perPole;
}

export const dqTorque = (m: GapMachine, iq: number) =>
  1.5 * m.pairs * fluxLinkage(m) * iq;

// Balanced phase currents for a rotor whose d-axis sits at rotorAngle.
export function phaseAmps(
  m: GapMachine,
  rotorAngle: number,
  id: number,
  iq: number,
) {
  const theta = m.pairs * (rotorAngle - winding(m).axis);
  return [0, 1, 2].map((k) => {
    const a = theta - (k * 2 * Math.PI) / 3;
    return id * Math.cos(a) - iq * Math.sin(a);
  });
}

// Ampere-conductors in each slot, positive into the page. A coil enters at
// its go side and returns `pitch` slots further on. With that sense the
// coil links outward flux positively, and a go-side conductor in outward
// flux pushes the rotor counter-clockwise.
export function slotAmps(m: GapMachine, amps: number[]) {
  const w = winding(m),
    q = m.perPolePhase;
  const go = (s: number) => {
    const belt = Math.floor((((s % (6 * q)) + 6 * q) % (6 * q)) / q);
    return beltSign[belt] * amps[beltPhase[belt]];
  };
  return Array.from(
    { length: w.slots },
    (_, s) => m.turnsPerCoil * (go(s) - go(s - w.pitch)),
  );
}

// Surface current density of the smooth-bore current sheet, A/m.
export function sheet(m: GapMachine, slotCurrents: number[], theta: number) {
  const w = winding(m),
    turn = 2 * Math.PI;
  const s = Math.min(
    w.slots - 1,
    Math.floor((((theta % turn) + turn) % turn) / w.slot),
  );
  return slotCurrents[s] / ((m.rotor_m + m.gap_m) * w.slot);
}

// Five-point Gauss–Legendre nodes and weights on [−1, 1].
const nodes = [
    0, -0.5384693101056831, 0.5384693101056831, -0.906179845938664,
    0.906179845938664,
  ],
  weights = [
    0.5688888888888889, 0.4786286704993665, 0.4786286704993665,
    0.2369268850561891, 0.2369268850561891,
  ];

// Integrates the shear stress B·K around the bore, slot by slot, and
// multiplies by r·l for the force and by r again for the torque.
export function shearTorque(
  m: GapMachine,
  rotorAngle: number,
  id: number,
  iq: number,
) {
  const w = winding(m),
    bore = m.rotor_m + m.gap_m,
    currents = slotAmps(m, phaseAmps(m, rotorAngle, id, iq));
  let integral = 0; // ∮ B·K dθ, in Pa·rad
  for (let s = 0; s < w.slots; s++) {
    if (currents[s] === 0) continue;
    const K = currents[s] / (bore * w.slot);
    let field = 0;
    for (let i = 0; i < 5; i++)
      field +=
        weights[i] *
        boreField(m, rotorAngle, (s + 0.5 + nodes[i] / 2) * w.slot);
    integral += K * field * (w.slot / 2);
  }
  return {
    torque_Nm: bore * bore * m.length_m * integral,
    mean_Pa: integral / (2 * Math.PI),
  };
}

// Fundamental of the current sheet of one phase carrying 1 A, by Fourier
// projection, turned back into a winding factor: K̂ = 2·kw·N·i/(π·r).
export function measuredWindingFactor(m: GapMachine) {
  const w = winding(m),
    bore = m.rotor_m + m.gap_m,
    currents = slotAmps(m, [1, 0, 0]);
  let cos = 0,
    sin = 0;
  for (let s = 0; s < w.slots; s++) {
    const K = currents[s] / (bore * w.slot);
    for (let i = 0; i < 5; i++) {
      const theta = (s + 0.5 + nodes[i] / 2) * w.slot;
      cos += weights[i] * K * Math.cos(m.pairs * theta) * (w.slot / 2);
      sin += weights[i] * K * Math.sin(m.pairs * theta) * (w.slot / 2);
    }
  }
  // Fourier amplitude hypot/π, then kw = K̂·π·r/(2·N).
  return (Math.hypot(cos, sin) * bore) / (2 * w.turns);
}

const gap_m = 0.0008; // fixed, the PM preset's default
const machineOf = (p: Params): GapMachine => ({
  pairs: p.pairs,
  perPolePhase: p.spp,
  shortSlots: p.short,
  turnsPerCoil: p.turns,
  rotor_m: p.radius / 1000,
  gap_m,
  length_m: p.length / 1000,
  peak_T: p.field,
});
const currentsOf = (p: Params) => {
  const angle = (p.angle * Math.PI) / 180;
  // A positive angle advances the current into the negative d-axis. The
  // `+ 0` avoids a negative zero in the readings.
  return {
    id: -p.amps * Math.sin(angle) + 0,
    iq: p.amps * Math.cos(angle) + 0,
  };
};

function compute(p: Params) {
  const m = machineOf(p),
    w = winding(m),
    { id, iq } = currentsOf(p);
  const shear = shearTorque(m, 0, id, iq);
  const bore = m.rotor_m + m.gap_m;
  // One pole pair of the gap, in mechanical degrees.
  const span = 360 / m.pairs;
  const currents = slotAmps(m, phaseAmps(m, 0, id, iq));
  const around = Array.from({ length: 241 }, (_, i) => {
    // Sample just inside each step so the staircase edges stay sharp.
    const x = (i * span) / 240,
      theta = ((x + 1e-9) * Math.PI) / 180;
    const B = boreField(m, 0, theta),
      K = sheet(m, currents, theta);
    return { x, B, K, stress: B * K };
  });
  return {
    m,
    w,
    id,
    iq,
    shear,
    bore,
    around,
    linkage: fluxLinkage(m),
    circuit: dqTorque(m, iq),
    boreField: boreField(m, 0, 0),
    // Fundamental of the three-phase current sheet, peak.
    loading: (3 * w.kw * w.turns * p.amps) / (Math.PI * bore),
  };
}
let memo: { key: string; value: ReturnType<typeof compute> } | undefined;
function state(p: Params) {
  const key = JSON.stringify(p);
  if (memo?.key !== key) memo = { key, value: compute(p) };
  return memo.value;
}

// The PM preset states a flux linkage but no geometry. Give this winding
// the probe's 50 mm rotor and the preset's gap field, then choose the one
// free dimension, the active length, so that it links the preset's
// 0.072 Wb. The integrated shear at the preset's currents should then
// equal the preset's electromagnetic torque before drag.
const preset = getMachine("pmsm");
function presetComparison() {
  const base: Params = { ...defaults(preset), weakening: 1 };
  const reference = motor(preset, base, 8000, 25),
    drive = reference.field!.drive!;
  const unit: GapMachine = {
    pairs: base.pairs,
    perPolePhase: 2,
    shortSlots: 1,
    turnsPerCoil: 2,
    rotor_m: 0.05,
    gap_m: base.gap / 1000,
    length_m: 1,
    peak_T: reference.field!.flux,
  };
  const m = { ...unit, length_m: base.ke / fluxLinkage(unit) };
  return {
    m,
    drive,
    electromagnetic: reference.details.find(
      (d) => d[0] === "Electromagnetic torque",
    )![1],
    shaft: reference.torque,
    shear: shearTorque(m, 0.2, drive.id_A, drive.iq_A).torque_Nm,
  };
}
let presetRow: ReturnType<typeof presetComparison> | undefined;

const fixed = (v: number, digits = 2) => v.toFixed(digits);

export const airgapShear: Bench = {
  id: "airgap-shear",
  name: "Air-gap shear torque",
  family: "Motors and drives",
  question:
    "Does the magnetic shear stress integrated around the air gap give the same torque as the motor’s circuit equation?",
  summary:
    "Swing the current angle from the q-axis to the d-axis and watch the shear pattern change from all forward to half forward, half backward. Then change the winding and see both torque figures move together.",
  source: {
    label: "MIT OpenCourseWare 6.685 · Electromagnetic forces",
    url: "https://ocw.mit.edu/courses/6-685-electric-machines-fall-2013/06deccf046b565a8295e5ada36b252df_MIT6_685F13_chapter1.pdf#page=2",
  },
  related: "pmsm",
  limits: [
    "The magnet field is one sinusoidal harmonic from the existing field probe. Real magnets add harmonics that produce torque ripple with the winding’s own harmonics.",
    "The bore is smooth: each slot’s current is spread over its slot pitch. Slot openings, cogging torque and saturation are left out.",
    "The stator current does not alter the magnet field here (no armature reaction), so the d-axis current changes no flux and gives no reluctance torque.",
    "The 0.8 mm gap is fixed. The default radius, length and turns are assumed so that the winding links about 0.072 Wb, the PM preset’s value. The preset itself states no geometry.",
  ],
  controls: [
    {
      title: "Current",
      items: [
        control("amps", "Phase current (peak)", 182, 0, 400, "A", 2),
        control("angle", "Current angle from the q-axis", 0, -180, 180, "°", 5),
      ],
    },
    {
      title: "Field and geometry",
      items: [
        control("field", "Gap flux density (peak)", 0.88, 0.2, 1.2, "T", 0.01),
        control("radius", "Rotor radius", 50, 20, 150, "mm", 5),
        control("length", "Active length", 110, 20, 300, "mm", 5),
      ],
    },
    {
      title: "Winding",
      items: [
        control("pairs", "Pole pairs", 4, 1, 6),
        control("spp", "Slots per pole per phase", 2, 1, 4),
        choice(
          "short",
          "Coil pitch",
          ["Full pitch", "One slot short", "Two slots short"],
          1,
        ),
        control("turns", "Turns per coil", 2, 1, 12),
      ],
    },
  ],
  solve(p) {
    const s = state(p);
    const volume = Math.PI * s.bore * s.bore * s.m.length_m;
    return {
      readings: [
        {
          label: "Torque from air-gap shear",
          value: s.shear.torque_Nm,
          unit: "N·m",
          digits: 2,
        },
        {
          label: "Torque from 1.5·p·λ·iq",
          value: s.circuit,
          unit: "N·m",
          digits: 2,
        },
        {
          label: "Mean shear stress",
          value: s.shear.mean_Pa / 1000,
          unit: "kPa",
          digits: 2,
        },
        {
          label: "Largest local shear stress",
          value: Math.max(...s.around.map((v) => Math.abs(v.stress))) / 1000,
          unit: "kPa",
          digits: 2,
        },
        {
          label: "Flux density at the stator bore",
          value: s.boreField,
          unit: "T",
          digits: 3,
        },
        {
          label: "Current loading (fundamental, peak)",
          value: s.loading / 1000,
          unit: "kA/m",
          digits: 2,
        },
        {
          label: "Magnet flux linkage",
          value: s.linkage,
          unit: "Wb",
          digits: 4,
        },
        { label: "Winding factor", value: s.w.kw, unit: "", digits: 4 },
        { label: "Series turns per phase", value: s.w.turns, unit: "" },
        { label: "Stator slots", value: s.w.slots, unit: "" },
        { label: "q-axis current", value: s.iq, unit: "A" },
        { label: "d-axis current", value: s.id, unit: "A" },
        {
          label: "Torque per bore volume",
          value: volume > 0 ? s.shear.torque_Nm / volume / 1000 : 0,
          unit: "kN·m/m³",
          digits: 2,
        },
      ],
      warning:
        p.amps === 0
          ? "No current, so no shear stress."
          : Math.abs(s.iq) < 1e-9 * p.amps
            ? "All the current is on the d-axis. The shear cancels around the gap."
            : undefined,
    };
  },
  plots(p) {
    const s = state(p);
    const peakB = Math.abs(s.boreField) || 1,
      peakK = Math.max(...s.around.map((v) => Math.abs(v.K))) || 1;
    const angles = Array.from({ length: 73 }, (_, i) => -180 + 5 * i);
    return [
      {
        title: "Field and current sheet over one pole pair",
        axis: "Bore angle (°)",
        unit: "% peak",
        lines: [
          {
            label: "Flux density",
            points: s.around.map((v) => ({ x: v.x, y: (100 * v.B) / peakB })),
          },
          {
            label: "Current sheet",
            points: s.around.map((v) => ({ x: v.x, y: (100 * v.K) / peakK })),
          },
        ],
      },
      {
        title: "Shear stress over one pole pair",
        axis: "Bore angle (°)",
        unit: "kPa",
        lines: [
          {
            label: "Local B·K",
            points: s.around.map((v) => ({ x: v.x, y: v.stress / 1000 })),
          },
          {
            label: "Mean",
            points: s.around.map((v) => ({
              x: v.x,
              y: s.shear.mean_Pa / 1000,
            })),
          },
        ],
      },
      {
        title: "Torque against current angle",
        axis: "Angle from q-axis (°)",
        unit: "N·m",
        lines: [
          {
            label: "Air-gap shear",
            points: angles.map((x) => {
              const a = (x * Math.PI) / 180;
              return {
                x,
                y: shearTorque(
                  s.m,
                  0,
                  -p.amps * Math.sin(a),
                  p.amps * Math.cos(a),
                ).torque_Nm,
              };
            }),
          },
          {
            label: "1.5·p·λ·iq",
            points: angles.map((x) => ({
              x,
              y: dqTorque(s.m, p.amps * Math.cos((x * Math.PI) / 180)),
            })),
          },
        ],
        marker: { x: p.angle, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const s = state(p),
      { m, w } = s;
    const hub: Vec = [-42, 0];
    // One pole-pair pitch per cycle, with the currents locked to the rotor.
    const rotorAngle = (2 * Math.PI * phase) / m.pairs;
    const currents = slotAmps(m, phaseAmps(m, rotorAngle, s.id, s.iq));
    const largest = Math.max(1e-9, ...currents.map(Math.abs));
    const pole = Math.PI / m.pairs;
    const shapes: Shape[] = [
      circle(hub, 55, { fill: "dark", stroke: "metal", width: 1 }),
      circle(hub, 43.5, { fill: "muted", opacity: 0.18 }),
      circle(hub, 32, { fill: "metal", stroke: "dark", width: 0.6 }),
    ];
    // Magnets: outward flux in green, inward flux in grey.
    for (let i = 0; i < 2 * m.pairs; i++) {
      const centre = rotorAngle + i * pole;
      shapes.push(
        sector(hub, 32, 36.5, centre - 0.44 * pole, centre + 0.44 * pole, {
          fill: i % 2 ? "muted" : "field",
        }),
      );
    }
    shapes.push(circle(hub, 6, { fill: "dark" }));
    // Slot conductors: red into the page, blue out of it.
    const size = Math.min(3, 0.36 * 48.5 * w.slot);
    currents.forEach((amps, i) => {
      shapes.push(
        circle(polar(48.5, (i + 0.5) * w.slot, hub), size, {
          fill: amps >= 0 ? "hot" : "cool",
          opacity: 0.2 + 0.8 * (Math.abs(amps) / largest),
        }),
      );
    });
    // Shear stress on the rotor surface, sampled around the gap.
    const peakStress =
      Math.max(1e-9, Math.abs(s.boreField)) * (largest / (s.bore * w.slot));
    for (let i = 0; i < 36; i++) {
      const theta = ((i + 0.5) * Math.PI) / 18;
      const stress =
        boreField(m, rotorAngle, theta) * sheet(m, currents, theta);
      const reach = (0.085 * stress) / peakStress;
      if (Math.abs(reach) < 0.012) continue;
      shapes.push(
        arrow(
          polar(40, theta - reach, hub),
          polar(40, theta + reach, hub),
          stress > 0 ? "force" : "gas",
        ),
      );
    }
    shapes.push(
      line([hub, polar(30, rotorAngle, hub)], { stroke: "field", dash: true }),
      text(polar(24, rotorAngle + 0.22, hub), "d", "field", 4.5),
    );

    // The two torque figures as bars.
    const scale = Math.max(
      1e-9,
      1.5 * m.pairs * Math.abs(s.linkage) * Math.max(p.amps, 1),
    );
    const bar = (
      y: number,
      value: number,
      label: string,
      tone: "force" | "accent",
    ) => {
      const length = (40 * value) / scale;
      shapes.push(
        line(
          [
            [58, y - 4],
            [58, y + 4],
          ],
          { stroke: "muted", width: 0.6 },
        ),
        rect(Math.min(58, 58 + length), y - 2.5, Math.abs(length), 5, {
          fill: tone,
        }),
        text([58, y + 7], label + " " + fixed(value, 2) + " N·m", tone, 4.6),
      );
    };
    bar(40, s.shear.torque_Nm, "air-gap shear", "force");
    bar(20, s.circuit, "1.5·p·λ·iq", "accent");
    shapes.push(
      text(
        [58, 2],
        "mean shear " + fixed(s.shear.mean_Pa / 1000, 2) + " kPa",
        "muted",
        4.5,
      ),
      text(
        [58, -7],
        "iq " + fixed(s.iq, 0) + " A · id " + fixed(s.id, 0) + " A",
        "muted",
        4.5,
      ),
      arrow([20.5, -36.5], [27, -36.5], "force"),
      text([29, -38], "shear stress on the rotor", "muted", 4, "start"),
      circle([24, -44], 1.8, { fill: "hot" }),
      text([29, -45.5], "current into the page", "muted", 4, "start"),
      circle([24, -51], 1.8, { fill: "cool" }),
      text([29, -52.5], "current out of the page", "muted", 4, "start"),
    );
    return shapes;
  },
  checks(p) {
    const s = state(p),
      { m } = s;
    const zero = shearTorque(m, 0, 0, 0).torque_Nm,
      reversed = shearTorque(m, 0, -s.id, -s.iq).torque_Nm;
    // No armature current is the probe's own case: its tangential field,
    // and so its Maxwell shear, vanishes on the stator bore.
    const probe = fieldVector(annulus(m, 0), s.bore, 0.3 / m.pairs).shearStress;
    const scale = 1.5 * m.pairs * Math.abs(s.linkage) * Math.max(p.amps, 1);
    const measured = measuredWindingFactor(m);
    const turning = [0, 0.11, 0.37, 0.61, 0.83].map(
      (f) => shearTorque(m, (f * 2 * Math.PI) / m.pairs, s.id, s.iq).torque_Nm,
    );
    const ripple = Math.max(...turning) - Math.min(...turning);
    const direct = shearTorque(m, 0, p.amps, 0),
      directCurrents = slotAmps(m, phaseAmps(m, 0, p.amps, 0));
    const directPeak = Math.max(
      ...Array.from({ length: 180 }, (_, i) => {
        const theta = ((i + 0.5) * 2 * Math.PI) / (180 * m.pairs);
        return Math.abs(
          boreField(m, 0, theta) * sheet(m, directCurrents, theta),
        );
      }),
    );
    presetRow ??= presetComparison();
    return [
      check(
        "Zero current gives zero torque and reversed current reverses it; the integrated shear matches the dq torque",
        zero === 0 &&
          Math.abs(probe) < 1e-9 &&
          near(reversed, -s.shear.torque_Nm, 1e-12, 1e-12) &&
          Math.abs(s.shear.torque_Nm - s.circuit) <= 1e-7 * scale,
        `Shear ${fixed(s.shear.torque_Nm, 4)} N·m against 1.5·p·λ·iq = ${fixed(s.circuit, 4)} N·m. Reversed ${fixed(reversed, 4)} N·m. No current ${fixed(zero, 4)} N·m, and the field probe’s own shear at the bore is ${fixed(probe, 6)} Pa.`,
      ),
      check(
        "The winding factor from a Fourier projection of the current sheet equals the closed form kd·kp·ks",
        near(measured, s.w.kw, 1e-8),
        `Projection ${fixed(measured, 6)} against ${fixed(s.w.kd, 4)} × ${fixed(s.w.kp, 4)} × ${fixed(s.w.ks, 4)} = ${fixed(s.w.kw, 6)}.`,
      ),
      check(
        "With a sinusoidal field the torque is the same at every rotor position",
        ripple <= 1e-7 * scale,
        `Five rotor positions across a pole pair give ${fixed(Math.min(...turning), 4)} to ${fixed(Math.max(...turning), 4)} N·m.`,
      ),
      check(
        "Current on the d-axis alone makes local shear that cancels around the gap",
        Math.abs(direct.torque_Nm) <= 1e-7 * scale &&
          (p.amps === 0 || directPeak > 0),
        `With ${fixed(p.amps, 0)} A on d: local shear up to ${fixed(directPeak / 1000, 2)} kPa, net torque ${fixed(direct.torque_Nm, 6)} N·m.`,
      ),
      check(
        "At the PM preset’s currents the integrated shear equals its electromagnetic torque before mechanical drag",
        near(presetRow.shear, presetRow.electromagnetic, 1e-7),
        `PM preset at 8,000 rpm with field weakening (id ${fixed(presetRow.drive.id_A, 1)} A, iq ${fixed(presetRow.drive.iq_A, 1)} A): shear ${fixed(presetRow.shear, 3)} N·m against ${fixed(presetRow.electromagnetic, 3)} N·m, with a ${fixed(presetRow.m.length_m * 1000, 1)} mm active length chosen to link its 0.072 Wb. Its shaft torque after drag is ${fixed(presetRow.shaft, 2)} N·m.`,
      ),
    ];
  },
};

export { state as shearState };
