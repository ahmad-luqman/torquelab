import {
  seriesState,
  slots,
} from "../../../sim/workshop/benches/universal-motor";
import { assembly, tau, polar, type Params } from "../assembly";
import { motorFrame, currentMark, poleCoil, torqueArc } from "../electric";
export default function build(p: Params) {
  const s = assembly(),
    { root, steel, brass, copper, cyl, ring, mark } = s;
  const { point, ac } = seriesState(p);
  const rotor = motorFrame(s, 1.571, 1.536);
  const field = s.arrow(s.guides, s.field, [0, 0, 0], [0, 0, 0], 0.041);
  const torque = torqueArc(s, 1.222, 1.829, 0.989);
  const poles = [0, Math.PI].map((a, i) => {
    const g = s.group(root, "Field pole");
    g.rotation.z = a;
    s.box(g, s.iron, 0.559, 0.735, 1.232, 1.327, 0, 0, 0.042);
    ring(
      g,
      steel,
      1.132,
      0.965,
      1.292,
      0,
      0,
      0,
      "z",
      1.052,
      Math.PI / 2 - 0.526,
    );
    poleCoil(s, g, 1.331, 0.481, 0.676, 6, 0.071);
    if (!i) mark("Series field", g, 1.34, 0.252, 0.704);
    return [-1, 1].map((side) =>
      currentMark(s, g, [1.341, side * 0.409, 0.749], 0.118, s.field),
    );
  });
  cyl(rotor, s.iron, 0.891, 1.263, 0, 0, 0, "z");
  ring(rotor, steel, 0.664, 0.234, 1.348, 0, 0, 0, "z");
  ring(rotor, s.navy, 0.609, 0.348, 1.367, 0, 0, 0, "z");
  ring(rotor, s.black, 0.403, 0.159, 0.609, 0, 0, 1.024, "z");
  const pitch = tau / slots;
  const armature = Array.from({ length: slots }, (_, i) => {
    const a = pitch * (i + 0.5);
    const g = s.group(rotor, "Armature slot");
    g.rotation.z = a;
    s.box(g, copper, 0.186, 0.172, 1.417, 0.79, 0, 0, 0.039);
    s.pipe(
      g,
      copper,
      0.032,
      [0.786, 0, 0.68],
      [0.655, 0, 0.813],
      [0.389, 0, 0.865],
    );
    ring(
      g,
      copper,
      0.426,
      0.371,
      0.526,
      0,
      0,
      1.052,
      "z",
      pitch * 0.889,
      Math.PI / 2 - pitch * 0.444,
    );
    return currentMark(s, g, [0.784, 0, 0.74], 0.085);
  });
  ring(rotor, brass, 0.37, 0.153, 0.064, 0, 0, 1.342, "z");
  for (const sign of [-1, 1]) {
    s.box(root, s.black, 0.202, 0.252, 0.317, 0, sign * 0.548, 1.064, 0.022);
    s.box(root, brass, 0.284, 0.15, 0.392, 0, sign * 0.741, 1.064, 0.033);
    s.pipe(
      root,
      copper,
      0.049,
      [0, sign * 0.812, 1.064],
      [0, sign * 1.012, 1.04],
      [0.651 * sign, sign * 0.94, 0.97],
      [1.36 * sign, sign * 0.466, 0.66],
    );
  }
  mark("Brush", root, 0, 0.58, 1.216);
  mark("Commutator", root, 0.388, 0, 1.244);
  mark("Armature", rotor, ...polar(0.741, 0.72, 0.646));
  const steps = Math.min(
    4 * slots,
    Math.round((slots * p.speed) / (60 * p.freq)),
  );
  return s.finish(
    {
      eye: [0.656, 0.33, 1],
      focus: [0, -0.013, 0.318],
      detail: [0, 0, 0.953],
      closeEye: [1, 0.263, 1],
    },
    (phase) => {
      const angle = (phase * tau * steps) / slots;
      rotor.rotation.z = angle;
      const level = ac ? Math.sin(tau * (phase + 0.2)) : 1;
      poles.forEach((set, i) =>
        set.forEach((f, j) => f((j === i ? -1 : 1) * level)),
      );
      armature.forEach((set, i) => {
        const x = Math.cos(angle + pitch * (i + 0.5));
        set(Math.abs(x) < 1.5 / 18 ? 0 : Math.sign(x) * level);
      });
      field.set([-0.905 * level, 0, 1.56], [0.905 * level, 0, 1.56]);
      torque(1.5 * level * level);
      const amps = level * point.amps * (ac ? Math.SQRT2 : 1);
      return (
        amps.toFixed(1) +
        " A · " +
        (point.peak_Nm * level * level).toFixed(2) +
        " N·m"
      );
    },
  );
}
