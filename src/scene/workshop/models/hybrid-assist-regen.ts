import { assembly, type Params, type Point } from "../assembly";
import { chassis } from "../vehicle";
import { cycleTrace } from "../scene";
import { integrateRate } from "../history";
import {
  car,
  hybridState,
  hybridSample,
} from "../../../sim/workshop/benches/hybrid-assist-regen";

export default function build(p: Params) {
  const s = assembly(),
    { root, steel, brass, cyl, navy, box, mark } = s;
  const { regen } = hybridState(p);
  const rig = chassis(s, car.wheel_m);
  const distance = integrateRate(regen.trace, (row) => row.v);
  const sample = (phase: number) =>
    hybridSample(regen, phase * regen.duration_s);
  const motor = s.joint(root, rig.drive, 0.067);
  cyl(motor, steel, 0.357, 0.811, 0, 0, 0, "z");
  s.repeat(8, (a, i) => {
    const pole = s.group(motor, "Magnet");
    pole.rotation.z = a;
    box(
      pole,
      i % 2 ? s.orange : s.blue,
      0.092,
      0.184,
      0.738,
      0.359,
      0,
      0,
      0.014,
    );
  });
  for (const end of [-1, 1]) {
    cyl(root, navy, 0.491, 0.097, rig.drive, 0.067, end * 0.471, "z");
    s.ring(
      root,
      brass,
      0.455,
      0.421,
      0.121,
      rig.drive,
      0.067,
      end * 0.348,
      "z",
    );
    s.ring(
      root,
      steel,
      0.306,
      0.126,
      0.163,
      rig.drive,
      0.067,
      end * 0.571,
      "z",
    );
  }
  s.ring(
    root,
    s.copper,
    0.522,
    0.423,
    0.83,
    rig.drive,
    0.067,
    0,
    "z",
    Math.PI,
    -Math.PI / 2,
  );
  const pack = s.group(root, "Battery", -0.757, 0.109);
  box(pack, navy, 2.45, 0.331, 1.525, 0, 0, 0, 0.048);
  const cells = Array.from({ length: 12 }, (_, i) => {
    const x = (i - 5.5) * 0.193;
    for (const sign of [-1, 1]) {
      box(pack, steel, 0.183, 0.311, 0.687, x, 0.181, sign * 0.366, 0.023);
      cyl(pack, brass, 0.037, 0.037, x, 0.353, sign * 0.604);
    }
    const ink = s.light(0x32e1af);
    box(pack, ink, 0.157, 0.032, 0.976, x, 0.348, 0, 0.008);
    return ink;
  });
  for (const z of [-0.602, 0.602])
    box(pack, s.copper, 2.21, 0.017, 0.059, 0, 0.373, z);
  const inverter = s.group(root, "Inverter", 1.05, 0.189);
  box(inverter, s.teal, 0.689, 0.473, 0.937, 0, 0, 0, 0.067);
  for (let i = -3; i <= 3; i++)
    box(inverter, steel, 0.059, 0.109, 0.921, i * 0.081, 0.243, 0, 0.021);
  for (const sign of [-1, 1]) {
    s.pipe(
      root,
      sign === 1 ? s.orange : s.copper,
      0.043,
      [0.311, 0.47, sign * 0.602],
      [0.576, 0.412, sign * 0.576],
      [0.762, 0.239, sign * 0.361],
      [1.395, 0.229, sign * 0.364],
      [1.826, 0.142, sign * 0.461],
    );
  }
  mark("Battery", pack, -0.821, 0.344, 0.477);
  mark("Inverter", inverter, 0, 0.329, 0);
  mark("PM motor", root, rig.drive, 0.431, 0.114);
  const ink = s.light(0xffc039);
  const arrows = [-0.237, 0.883, 1.883].map((x) => {
    const v = s.arrow(s.guides, ink, [0, 0, 0], [0, 0, 0], 0.048);
    return (value: number) => {
      const h = 0.828;
      const half = value
        ? Math.sign(value) * (0.201 + 0.255 * Math.abs(value))
        : 0;
      const end: Point = [x + half, h, 0];
      v.set([x - half, h, 0], end);
    };
  });
  const brakes = [-1, 1].map(() =>
    s.arrow(s.guides, s.hot, [0, 0, 0], [0, 0, 0], 0.036),
  );
  return s.finish(
    {
      eye: [0.482, 0.585, 1],
      focus: [0, 0.322, 0],
      detail: [0.921, 0.161, 0],
      toggle: ["Show body", "Cutaway"],
      trace: cycleTrace(
        "Power",
        regen.trace.map((v) => [v.t / regen.duration_s, v.battery_W]),
        (phase) => sample(phase).battery_W,
      ),
    },
    (phase) => {
      const now = sample(phase);
      const angle = distance(phase * regen.duration_s) / car.wheel_m / 24;
      rig.update(angle, angle, now.friction_W);
      motor.rotation.z = -angle * car.gear;
      const power = now.battery_W;
      ink.color.setHex(power < 0 ? 0x50ffbf : 0xffc74c);
      arrows.forEach((set) => set(power / Math.max(1, regen.peak_W)));
      brakes.forEach((arrow, i) => {
        const x = (i ? 1 : -1) * rig.half;
        arrow.set(
          [x, 0.093, 1.384],
          [x - Math.min(1.04, now.friction_W / 46000), 0.093, 1.384],
        );
      });
      cells.forEach((light, i) => {
        const q = Math.max(0, Math.min(1, now.charge * 12 - i));
        light.color.setRGB(0.008, 0.041 + 0.719 * q, 0.066 + 0.396 * q);
      });
      const mode =
        power < 0
          ? "Regen"
          : power > 0
            ? "Drive"
            : now.friction_W > 0
              ? "Friction"
              : "Idle";
      return (
        mode +
        " · " +
        (power / 1000).toFixed(1) +
        " kW · " +
        (now.charge * 100).toFixed(1) +
        "% · " +
        (3.6 * now.v).toFixed(0) +
        " km/h"
      );
    },
  );
}
