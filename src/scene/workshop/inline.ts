import { type Assembly, radians } from "./assembly";
import type { Parent } from "../parts";
import { piston } from "./pistons";

// Keep the crank along X, with a removable front wall facing the viewer.
// All four throws rotate in the same frame as the suspended block.
export function inlineFour(
  s: Assembly,
  parent: Parent,
  offsets = [0, 180, 180, 0],
) {
  const { joint, navy, al, iron, brass, steel, orange, box, cyl } = s;
  const body = joint(parent),
    lid = joint(body);
  const shaft = joint(body, 0, -0.606);
  box(body, navy, 3.54, 1.93, 0.143, 0, -0.05, -0.471, 0.063);
  box(body, iron, 3.328, 0.224, 1.01, 0, -1.04, 0, 0.088);
  box(body, steel, 3.574, 0.082, 1.083, 0, -0.939);
  box(body, al, 3.582, 0.15, 1.046, 0, 0.907);
  box(body, navy, 3.53, 0.297, 1.018, 0, 1.123, 0, 0.077);
  box(body, orange, 3.355, 0.062, 0.823, 0, 1.269, 0, 0.027);
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.858;
    box(body, steel, 0.071, 1.073, 0.933, x, 0.35, 0);
    box(body, navy, 0.086, 0.733, 0.151, x, -0.578, -0.378);
    cyl(body, steel, 0.044, 0.161, x, 1.236, 0.39, "y", 6);
    cyl(shaft, steel, 0.082, 0.415, x, 0, 0, "x");
  }
  const cranks = offsets.map((deg, i) => {
    const x = (i - 1.5) * 0.858;
    const bore = s.group(body, "Cylinder", x);
    s.ring(
      bore,
      iron,
      0.402,
      0.357,
      1.037,
      0,
      0.32,
      0,
      "y",
      Math.PI,
      Math.PI / 2,
    );
    const head = piston(s, bore, 0.694);
    head.rotation.y = Math.PI / 2;
    const throwArm = s.group(shaft, "Throw", x);
    throwArm.rotation.x = -deg * radians;
    for (const k of [-1, 1]) {
      box(throwArm, steel, 0.142, 0.604, 0.249, k * 0.16, 0.037, 0, 0.043);
      cyl(throwArm, brass, 0.144, 0.152, k * 0.16, -0.146, 0, "x");
    }
    cyl(throwArm, orange, 0.092, 0.211, 0, 0.266, 0, "x");
    const rod = joint(bore);
    box(rod, al, 0.15, 0.92, 0.091);
    box(rod, brass, 0.09, 0.841, 0.108);
    cyl(rod, brass, 0.12, 0.168, 0, -0.46, 0, "x");
    cyl(body, steel, 0.065, 0.079, x, 1.325);
    return (angle: number) => {
      const t = angle - deg * radians,
        z = 0.266 * Math.sin(t),
        y = -0.606 + 0.266 * Math.cos(t),
        rise = Math.sqrt(0.92 ** 2 - z ** 2);
      head.position.y = y + rise;
      rod.position.set(0, y + rise / 2, z / 2);
      rod.rotation.x = -Math.atan2(z, rise);
    };
  });
  cyl(shaft, steel, 0.133, 0.55, 1.971, 0, 0, "x");
  cyl(shaft, iron, 0.661, 0.136, 1.966, 0, 0, "x");
  s.ring(shaft, al, 0.704, 0.533, 0.176, 1.966, 0, 0, "x");
  cyl(shaft, orange, 0.203, 0.218, 2.038, 0, 0, "x");
  box(shaft, orange, 0.027, 0.291, 0.071, 2.061, 0.458);
  s.repeat(6, (a) =>
    cyl(
      shaft,
      steel,
      0.048,
      0.049,
      2.047,
      0.408 * Math.cos(a),
      0.408 * Math.sin(a),
      "x",
      6,
    ),
  );
  box(lid, navy, 3.551, 1.784, 0.146, 0, -0.047, 0.479, 0.049);
  for (let i = -4; i <= 4; i++)
    box(lid, steel, 0.041, 1.5, 0.054, i * 0.39, -0.067, 0.556);
  return {
    body,
    shaft,
    update(angle: number, closed: boolean) {
      lid.visible = closed;
      shaft.rotation.x = angle;
      cranks.forEach((turn) => turn(angle));
    },
  };
}
