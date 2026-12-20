import { assembly, tau, polar, type Params } from "../assembly";
import { motorFrame, slotConductors, vector } from "../electric";
import {
  boreField,
  sheet,
  phaseAmps,
  slotAmps,
  shearState,
} from "../../../sim/workshop/benches/airgap-shear";

export default function build(p: Params) {
  const data = shearState(p),
    { m, w } = data;
  const s = assembly(),
    { root, al, steel, mark } = s;
  const rotor = motorFrame(s),
    slots = slotConductors(s, w.slots),
    pole = Math.PI / m.pairs;
  // Compress the range of stack aspect ratios so even the longest stack
  // can be inspected end-on. The displayed gap is enlarged for the arrows.
  root.scale.z = Math.pow((p.length * 50) / (110 * p.radius), 0.33);
  s.cyl(rotor, steel, 0.828, 1.374, 0, 0, 0, "z");
  s.cyl(rotor, s.iron, 0.615, 1.394, 0, 0, 0, "z");
  s.cyl(rotor, s.brass, 0.318, 1.425, 0, 0, 0, "z");
  s.bolts(rotor, 0.484, 8, 0.722, 0.043, al);
  s.repeat(m.pairs * 2, (a, i) => {
    s.ring(
      rotor,
      i % 2 ? s.dark : s.green,
      0.939,
      0.826,
      1.422,
      0,
      0,
      0,
      "z",
      0.88 * pole,
      a + Math.PI / 2 - 0.44 * pole,
    );
  });
  mark("Rotor magnet", rotor, 0.883, 0, 0.711);
  mark("Air gap (enlarged)", root, -0.653, 0.817, 0.716);
  const d = vector(s, s.field, 0.817, 0.81, "d-axis");
  const forces = Array.from({ length: 36 }, (_, i) => {
    const ink = s.light(0xffcc4a);
    const arrow = s.arrow(s.guides, ink, [0, 0, 0], [0, 0, 0], 0.016);
    const theta = ((i + 0.5) * tau) / 36;
    return (angle: number, currents: number[], limit: number) => {
      const stress = boreField(m, angle, theta) * sheet(m, currents, theta);
      const reach = (0.085 * stress) / limit;
      ink.color.setHex(stress < 0 ? 0xff5f2b : 0xffcf4d);
      arrow.set(
        polar(1.041, theta - reach, 0.822),
        polar(1.041, theta + reach, 0.822),
      );
      if (Math.abs(reach) < 0.012) arrow.root.visible = false;
    };
  });
  return s.finish(
    {
      eye: [0.278, 0.237, 1],
      detail: [0, 0.874, 0.743 * root.scale.z],
      closeEye: [0.089, 0.087, 1],
      zoom: 0.471,
    },
    (phase) => {
      const angle = (phase * tau) / m.pairs;
      const currents = slotAmps(m, phaseAmps(m, angle, data.id, data.iq));
      const peak = Math.max(1e-9, ...currents.map(Math.abs));
      const limit =
        (Math.max(1e-9, Math.abs(data.boreField)) * peak) /
        (data.bore * w.slot);
      slots.forEach((slot, i) => slot.set(currents[i] / peak));
      rotor.rotation.z = angle;
      d(angle);
      forces.forEach((set) => set(angle, currents, limit));
      return (
        w.slots +
        " slots · " +
        (data.shear.mean_Pa / 1000).toFixed(2) +
        " kPa · " +
        data.shear.torque_Nm.toFixed(2) +
        " N·m"
      );
    },
  );
}
