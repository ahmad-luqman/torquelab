import {
  peltonSetup,
  peltonPoint,
  bucketCount,
} from "../../../sim/workshop/benches/pelton-wheel";
import { assembly, tau, T, type Params, type Point } from "../assembly";
import { surface } from "../surface";

export default function build(p: Params) {
  const s = assembly(),
    { root, guides, al, brass, navy, steel, orange, cyl, ring, mark } = s;
  const point = peltonPoint(peltonSetup(p)),
    radius = 1.57;
  const wheel = s.joint();
  cyl(wheel, steel, 0.163, 2.11, 0, 0, -0.28, "z");
  cyl(wheel, navy, 0.43, 0.487, 0, 0, 0, "z");
  cyl(wheel, al, 0.363, 0.118, 0, 0, 0.269, "z");
  ring(wheel, brass, 0.252, 0.157, 0.118, 0, 0, 0.369, "z");
  s.bolts(wheel, 0.308, 8, 0.338, 0.034);
  ring(wheel, navy, 1.381, 1.114, 0.21, 0, 0, 0, "z");
  ring(wheel, steel, 1.333, 1.214, 0.248, 0, 0, 0, "z");
  s.repeat(8, (t) => {
    const arm = s.group(wheel, "Spoke");
    arm.rotation.z = t;
    s.plate(
      arm,
      navy,
      [
        [0.27, -0.134],
        [1.22, -0.074],
        [1.22, 0.074],
        [0.27, 0.134],
      ],
      0.156,
    );
    s.rod(arm, al, 0.021, [0.44, 0, 0.078], [1.11, 0, 0.078]);
  });
  // A pair of dished shells opens towards the incoming jet. The ridge
  // lies on the plane of the wheel, between the two lips.
  const bowl = surface(20, 8);
  bowl.set((u, v) => [
    -0.096 + 0.312 * Math.cos((v * Math.PI) / 2),
    0.236 * Math.sin((v * Math.PI) / 2) * Math.cos(u * tau),
    0.235 * Math.sin((v * Math.PI) / 2) * Math.sin(u * tau),
  ]);
  const lining = al.clone();
  lining.side = T.DoubleSide;
  s.repeat(bucketCount, (t, i) => {
    const g = s.group(wheel, "Bucket");
    g.rotation.z = t;
    s.box(g, navy, 0.174, 0.261, 0.287, 0.102, -1.382, 0, 0.045);
    cyl(g, brass, 0.041, 0.282, 0, -1.268, 0, "z", 6);
    for (const side of [-1, 1]) {
      s.mesh(g, bowl.geometry, lining, 0, -radius, side * 0.237);
      ring(
        g,
        i === 0 ? orange : brass,
        0.244,
        0.219,
        0.038,
        -0.097,
        -radius,
        side * 0.237,
        "x",
      );
    }
    s.box(g, orange, 0.13, 0.377, 0.054, -0.058, -radius, 0, 0.022);
    if (i === 0) mark("Splitter", g, -0.08, -radius, 0);
  });
  mark("Runner", root, 0.81, 0.84, 0.103);
  const jet = 0.031 + p.jet * 0.000714;
  cyl(root, navy, 0.316, 0.951, -2.993, -radius, 0, "x");
  for (const x of [-3.394, -2.715])
    ring(root, steel, 0.395, 0.278, 0.089, x, -radius, 0, "x");
  const cone = s.mesh(
    root,
    new T.CylinderGeometry(jet + 0.05, 0.307, 0.82, 48),
    steel,
    -2.144,
    -radius,
  );
  cone.rotation.z = -Math.PI / 2;
  ring(root, brass, jet + 0.078, jet, 0.11, -1.762, -radius, 0, "x");
  mark("Nozzle", root, -1.93, -radius, 0);
  const out = point.relativeIn > 0;
  s.box(root, navy, 0.29, 0.481, 0.69, -2.654, -2.093, 0, 0.029);
  s.box(root, steel, 0.456, 0.084, 0.992, -2.654, -2.349, 0, 0.018);
  ring(root, brass, 0.292, 0.2, 0.071, -3.46, -radius, 0, "x");
  cyl(root, s.iron, 0.196, 0.05, -3.482, -radius, 0, "x");
  const path: [Point, Point] = [
    [-1.724, -radius, 0],
    [out ? 0.042 : 1.895, -radius, 0],
  ];
  s.rod(root, s.light(0x4dceff, 0.64), jet, ...path);
  s.stream(root, s.water, path, Math.ceil(point.jet / 17), 11, jet * 0.55);
  if (out) {
    for (const side of [-1, 1]) {
      const start: Point = [0.02, -radius, side * 0.456];
      const scale = 2.43 / point.jet,
        dx = point.whirlOut * scale,
        dz = side * point.sideOut * scale;
      s.arrow(
        guides,
        s.force,
        start,
        [dx + 0.02, -radius, dz + start[2]],
        0.027,
      );
      const end: Point = [0.08 + dx * 0.76, -2.165, start[2] + dz * 0.76];
      s.stream(
        root,
        s.water,
        [
          [0, -radius, 0],
          [0.147, -radius, side * 0.233],
          start,
          [0.02 + dx * 0.36, -radius - 0.093, start[2] + dz * 0.36],
          end,
        ],
        3,
        9,
        jet * 0.422,
      );
    }
  }
  const water = s.light(0x2baeea, 0.47);
  s.box(root, navy, 4.591, 0.125, 2.4, -0.391, -2.342, 0, 0.04);
  s.box(root, water, 4.45, 0.136, 2.28, -0.391, -2.206, 0);
  for (const z of [-1.17, 1.17])
    s.box(root, steel, 4.571, 0.31, 0.069, -0.391, -2.217, z, 0.02);
  for (const x of [-2.637, 1.86])
    s.box(root, steel, 0.077, 0.31, 2.364, x, -2.217, 0);
  for (const x of [-1, 1])
    s.rod(root, navy, 0.12, [0, 0, -0.967], [x * 1.191, -2.284, -0.967]);
  cyl(root, navy, 0.352, 0.368, 0, 0, -0.972, "z");
  mark("Tailrace", root, 0.873, -2.16, 0.756);
  const steps = Math.round(p.ratio * 2 * bucketCount);
  return s.finish(
    {
      eye: [-0.72, 0.39, 1],
      focus: [-0.61, -0.31, 0],
      detail: [-0.419, -1.562, 0],
      closeEye: [-0.84, 0.6, 1],
      zoom: 0.388,
    },
    (phase) => {
      wheel.rotation.z = (phase * tau * steps) / bucketCount;
      return (
        point.rpm.toFixed(0) +
        " rpm · " +
        (out
          ? "Exit " + point.leaving.toFixed(1) + " m/s"
          : "Jet misses buckets")
      );
    },
  );
}
