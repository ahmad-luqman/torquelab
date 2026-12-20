import {
  discState,
  discPoles,
  shearStress,
} from "../../../sim/workshop/benches/axial-flux-motor";
import { assembly, tau, type Params } from "../assembly";

export default function build(p: Params) {
  const { m, disc, drum_Nm } = discState(p);
  const s = assembly(),
    { root, navy, steel, copper, orange, ring, al, cyl, mark, repeat } = s;
  const r = 1.12 + (0.53 * (p.outer - 50)) / 250,
    inner = r * p.ratio;
  const length = 0.81 + (1.18 * (p.length - 20)) / 280;
  const twin = m.faces === 2;
  const disk = s.group(root, "Axial flux", -1.89);
  const carrier = s.joint(disk);
  const stator = s.joint(disk);
  const gap = 0.065,
    rotorWidth = (length - m.faces * gap) * (twin ? 0.26 : 0.42);
  const coreWidth = length - m.faces * (rotorWidth + gap);
  const pitch = tau / discPoles;
  const rotors = Array.from({ length: m.faces }, (_, i) => {
    const side = i === 0 ? -1 : 1;
    const g = s.joint(carrier);
    ring(g, navy, r, 0.13, rotorWidth * 0.56, 0, 0, 0, "z");
    ring(g, steel, r + 0.008, r - 0.036, rotorWidth * 0.56, 0, 0, 0, "z");
    const back = side * rotorWidth * 0.29;
    s.bolts(g, inner * 0.72, 8, back, 0.041);
    repeat(discPoles, (a, k) => {
      ring(
        g,
        k % 2 ? orange : s.teal,
        r,
        inner,
        rotorWidth * 0.44,
        0,
        0,
        -side * rotorWidth * 0.5,
        "z",
        pitch * 0.84,
        a + 0.08 * pitch,
      );
      if (!i && !k)
        mark("Magnet", g, 0.3 * r, -(inner + r) * 0.46, rotorWidth * 0.71);
    });
    return { g, side };
  });
  disk.rotation.y = Math.PI / 2;
  const span = 1.93;
  cyl(carrier, steel, 0.128, 2 * span, 0, 0, 0, "z");
  ring(stator, navy, r + 0.054, r - 0.01, coreWidth, 0, 0, 0, "z");
  ring(stator, s.dark, r, inner, coreWidth * 0.71, 0, 0, 0, "z");
  repeat(30, (t) => {
    const coil = s.group(stator, "");
    coil.rotation.z = t;
    s.box(
      coil,
      copper,
      (r - inner) * 1.04,
      0.09,
      coreWidth,
      0.5 * (inner + r),
      0,
      0,
      0.023,
    );
  });
  mark("Radial winding", stator, 0, (inner + r) / 2, 0);
  for (const f of [0.12, 0.5, 0.88]) {
    const radius = inner + f * (r - inner),
      metres = (radius * m.outer_m) / r;
    const size =
      (0.58 * shearStress(m, metres) * metres) /
      (shearStress(m, m.inner_m) * m.inner_m);
    s.arrow(
      s.guides,
      s.force,
      [-2.08, radius, -0.25],
      [-2.08, radius, -0.25 + Math.min(1.11, size)],
      0.015,
    );
  }
  const drum = s.group(root, "Radial flux", 1.93);
  drum.rotation.y = Math.PI / 2;
  const drumRotor = s.joint(drum);
  const gapR = p.split * r;
  cyl(drumRotor, steel, 0.124, length + 0.88, 0, 0, 0, "z");
  cyl(drumRotor, s.iron, gapR - 0.085, length, 0, 0, 0, "z");
  repeat(discPoles, (a, i) =>
    ring(
      drumRotor,
      i % 2 ? orange : s.teal,
      gapR,
      gapR - 0.095,
      length * 0.965,
      0,
      0,
      0,
      "z",
      pitch * 0.84,
      a + 0.08 * pitch,
    ),
  );
  const shield = s.joint(drum);
  for (const [part, start] of [
    [drum, 0],
    [shield, Math.PI],
  ] as const) {
    ring(part, navy, r, r * 0.87, length, 0, 0, 0, "z", Math.PI, start);
    for (const sign of [-1, 1])
      ring(
        part,
        al,
        r + 0.01,
        r * 0.87,
        0.055,
        0,
        0,
        (sign * length) / 2,
        "z",
        Math.PI,
        start,
      );
    repeat(12, (_, i) => {
      const a = start + (i * tau) / 24;
      ring(
        part,
        copper,
        r * 0.91,
        gapR + 0.054,
        length * 1.17,
        0,
        0,
        0,
        "z",
        0.145,
        a + 0.015,
      );
      ring(
        part,
        steel,
        r * 0.93,
        gapR + 0.025,
        length,
        0,
        0,
        0,
        "z",
        0.094,
        a + 0.16,
      );
    });
  }
  mark("Drum rotor", drumRotor, 0, gapR, 0);
  mark("Drum stator", drum, 0, r, 0);
  return s.finish(
    {
      eye: [0.69, 0.32, 1],
      detail: [-1.85, 0, 0],
      closeEye: [1, 0.28, 0.75],
      toggle: ["Assemble", "Separate discs"],
    },
    (phase, closed) => {
      const spin = Math.round(p.speed / 1000) * 2 * pitch * phase;
      carrier.rotation.z = drumRotor.rotation.z = spin;
      shield.visible = closed;
      stator.position.z = twin ? 0 : closed ? (length - coreWidth) / 2 : 0.84;
      for (const { g, side } of rotors)
        g.position.z = side * (closed ? length / 2 - rotorWidth * 0.28 : 1.23);
      return (
        "Disc " +
        disc.torque_Nm.toFixed(1) +
        " · Drum " +
        drum_Nm.toFixed(1) +
        " N·m"
      );
    },
  );
}
