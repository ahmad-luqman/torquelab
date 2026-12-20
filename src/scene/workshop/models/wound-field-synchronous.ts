import { woundState } from "../../../sim/workshop/benches/wound-field-synchronous";
import { assembly, tau, polar, type Params } from "../assembly";
import {
  motorFrame,
  poleCoil,
  currentMark,
  statorBelts,
  vector,
} from "../electric";

export default function build(p: Params) {
  const s = assembly(),
    { root, steel, brass, copper, ring, mark } = s;
  const { point, magnet } = woundState(p),
    scale = Math.max(point.amps, magnet.amps) || 1;
  const rotor = motorFrame(s, 1.51, 1.311);
  const phases = statorBelts(s);
  s.box(rotor, s.iron, 1.511, 0.496, 1.164, 0, 0, 0, 0.051);
  for (const side of [-1, 1]) {
    ring(
      rotor,
      steel,
      1.029,
      0.711,
      1.214,
      0,
      0,
      0,
      "z",
      1.293,
      (side * Math.PI) / 2 - 0.6465,
    );
    ring(
      rotor,
      side === 1 ? s.orange : s.teal,
      1.032,
      0.969,
      0.045,
      0,
      0,
      0.616,
      "z",
      1.191,
      (side * Math.PI) / 2 - 0.5955,
    );
    for (const x of [-0.433, 0, 0.433]) {
      currentMark(
        s,
        rotor,
        [x, side * 0.429, 0.759],
        0.107,
        s.field,
      )((side * p.field) / 10);
    }
  }
  poleCoil(s, rotor, 0, 0.398, 0.666, 15, 0.082);
  for (let i = 0; i < 2; i++) {
    const z = 0.903 + i * 0.205;
    ring(rotor, s.black, 0.246, 0.15, 0.202, 0, 0, z, "z");
    ring(rotor, copper, 0.284, 0.225, 0.143, 0, 0, z, "z");
    s.box(root, s.iron, 0.093, 0.178, 0.12, 0.321, -0.013, z, 0.018);
    s.pipe(
      root,
      brass,
      0.029,
      [0.358, 0, z],
      [0.524, -0.036, z],
      [0.814, -0.344, z],
      [1.214, -0.815, 0.767],
    );
  }
  mark("Slip rings", root, -0.237, 0, 1.095);
  mark("Rotor field winding", rotor, 0.414, 0.418, 0.718);
  mark("Pole shoe", rotor, -0.991, 0, 0.619);
  const flux = s.arrow(s.guides, s.field, [0, 0, 0], [0, 0, 0], 0.038);
  const current = vector(s, s.force, 1.269, 1.094);
  const spin = Math.min(3, Math.ceil(p.speed / 4500));
  return s.finish(
    {
      eye: [0.471, 0.309, 1],
      focus: [0, -0.031, 0.159],
      detail: [0, 0, 0.741],
      closeEye: [0.111, 0.119, 1],
    },
    (phase) => {
      const theta = tau * spin * phase + 0.5;
      rotor.rotation.z = theta;
      phases.forEach((set, k) => {
        const a = theta - (k * tau) / 3;
        set((point.id * Math.cos(a) - point.iq * Math.sin(a)) / scale);
      });
      flux.set(
        polar(-0.056 * p.field, theta, 1.258),
        polar(0.111 * p.field, theta, 1.258),
      );
      current(theta + Math.atan2(point.iq, point.id), point.amps / scale);
      return (
        "Field " +
        p.field.toFixed(1) +
        " A · " +
        point.torque_Nm.toFixed(1) +
        " N·m" +
        (point.short ? " · Limited" : "")
      );
    },
  );
}
