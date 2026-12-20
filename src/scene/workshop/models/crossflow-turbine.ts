import {
  crossflowSetup,
  crossflowPoint,
  crossflowLayout,
  bladeCount,
} from "../../../sim/workshop/benches/crossflow-turbine";
import { assembly, tau, type Params, type Point } from "../assembly";

export default function build(p: Params) {
  const s = assembly(),
    { root, guides, navy, steel, brass, al, cyl, ring, mark } = s;
  const point = crossflowPoint(crossflowSetup(p)),
    layout = crossflowLayout(p, point, [-40, 2], 30);
  const scale = 0.047,
    R = scale * 30,
    r = R * p.inner,
    m = layout.middle * scale,
    angle = layout.lean;
  const runner = s.joint();
  const profile = Array.from({ length: 13 }, (_, i): [number, number] => {
    const t = i / 12,
      f = 1 - t;
    return [
      f * f * r + 2 * f * t * m + t * t * R * Math.cos(angle),
      t * t * R * Math.sin(angle),
    ];
  });
  const face = profile.map(([x, y]): [number, number] => [x, y - 0.034]);
  const shape = s.plate(
    runner,
    s.orange,
    [...profile, ...face.reverse()],
    1.177,
    0,
    0.007,
  ).geometry;
  for (let i = 1; i < bladeCount; i++)
    s.mesh(runner, shape, s.orange).rotation.z = (i * tau) / bladeCount;
  cyl(runner, navy, R + 0.061, 0.112, 0, 0, -0.613, "z");
  cyl(runner, brass, 0.287, 0.107, 0, 0, -0.523, "z");
  cyl(runner, steel, 0.149, 0.94, 0, 0, -0.944, "z");
  ring(runner, steel, R + 0.035, R - 0.052, 0.109, 0, 0, 0.604, "z");
  ring(runner, brass, r + 0.012, r - 0.043, 0.09, 0, 0, 0.595, "z");
  s.bolts(runner, R - 0.01, bladeCount, 0.662, 0.033);
  const plate = s.joint();
  ring(plate, navy, R + 0.087, r - 0.061, 0.092, 0, 0, 0.702, "z");
  s.bolts(plate, R - 0.061, 10, 0.763, 0.049);
  for (const side of [-1, 1]) {
    s.rod(root, navy, 0.121, [0, 0, -0.937], [side * 0.854, -1.931, -0.937]);
    s.box(root, steel, 3.972, 0.264, 0.057, 0.167, -2.17, side * 0.886);
  }
  cyl(root, navy, 0.373, 0.413, 0, 0, -0.956, "z");
  s.box(root, navy, 4.076, 0.121, 2.13, 0.171, -2.355, 0, 0.04);
  s.box(root, s.light(0x28afee, 0.563), 3.953, 0.127, 1.723, 0.167, -2.224, 0);
  const water = layout.stream.map(([x, y]): Point => [
    (x + 40) * scale,
    (y - 2) * scale,
    0,
  ]);
  if (!point.crosses) water.splice(3);
  const height = 0.115 + 0.119 * Math.sqrt(p.flow / 500);
  const a = water[0],
    b = water[1];
  for (const sign of [-1, 1]) {
    s.box(
      root,
      navy,
      1.769,
      0.062,
      1.303,
      (a[0] + b[0]) / 2,
      1.605 + sign * height,
      0,
      0.022,
    );
    s.box(
      root,
      steel,
      1.769,
      height * 2,
      0.065,
      (a[0] + b[0]) / 2,
      1.605,
      sign * 0.629,
      0.014,
    );
  }
  s.box(root, al, 0.1, height * 2 + 0.26, 1.5, a[0], 1.605, 0);
  mark("Slot nozzle", root, b[0] - 0.54, 1.68, 0.64);
  s.box(root, navy, 0.218, 3.784, 0.205, -1.84, -0.365, -0.907, 0.045);
  s.box(root, steel, 0.89, 0.121, 0.988, -1.877, 1.38 - height, -0.526, 0.035);
  s.rod(root, navy, 0.071, [-1.84, -1.027, -0.907], [-0.07, -0.077, -0.907]);
  mark("Curved blades", root, -1.13, -0.36, 0.531);
  mark("First pass", root, ...water[2]);
  if (point.crosses) mark("Second pass", root, ...water[5]);
  for (const z of [-0.35, 0, 0.35]) {
    const path = water.map(([x, y]): Point => [x, y, z]);
    s.pipe(root, s.light(0x32c5ff, 0.26), height * 0.366, ...path);
    s.stream(root, s.water, path, 4, 18, 0.032, z * 0.031);
  }
  // Project one streamline in front of the rim for a continuous view
  // through both banks of moving blades.
  const trace = water.map(([x, y]): Point => [x, y, 0.83]);
  s.pipe(guides, s.light(0x69cbff, 0.41), 0.041, ...trace);
  s.stream(guides, s.force, trace, 4, 15, 0.029);
  const steps = Math.round(p.ratio * 2 * bladeCount);
  return s.finish(
    {
      eye: [0.481, 0.243, 1],
      focus: [-0.438, -0.143, 0],
      toggle: ["Fit rim", "Cutaway"],
    },
    (phase, closed) => {
      runner.rotation.z = (-tau * phase * steps) / bladeCount;
      plate.rotation.z = runner.rotation.z;
      plate.visible = closed;
      return point.crosses
        ? "Pass 1 " +
            (point.first_W / 1000).toFixed(1) +
            " kW · Pass 2 " +
            (point.second_W / 1000).toFixed(1) +
            " kW"
        : "Stream cannot reach the centre";
    },
  );
}
