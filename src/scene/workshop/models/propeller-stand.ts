import { standPoint } from "../../../sim/workshop/benches/propeller-stand";
import { propeller } from "../../propeller";
import { assembly, tau, type Params } from "../assembly";

export default function build(p: Params) {
  const s = assembly(),
    {
      root,
      guides,
      navy,
      dark,
      steel,
      brass,
      orange,
      al,
      black,
      cyl,
      ring,
      box,
      mark,
      repeat,
    } = s;
  const point = standPoint(p.speed, p.air, p.rho);
  const x = -1.05;
  const shaft = s.joint(root, x);
  // The spinner faces upstream. Use the same illustrative propeller as
  // the aircraft, with two blades and the measured stand's operating point.
  shaft.rotation.y = Math.PI;
  const hub = s.movingPart(propeller(shaft, 0, 2.24, 2));
  mark("Propeller", hub, 0, 1.56, 0);
  cyl(root, steel, 0.135, 1.25, x + 0.73, 0, 0, "x");
  cyl(root, navy, 0.39, 1.63, 0.36, 0, 0, "x");
  for (const u of [-0.45, 1.17]) {
    cyl(root, al, 0.405, 0.12, u, 0, 0, "x");
    cyl(root, black, 0.286, 0.18, u, 0, 0, "x");
    ring(root, brass, 0.34, 0.17, 0.08, u - 0.068, 0, 0, "x");
  }
  for (let i = 0; i < 9; i++)
    ring(root, dark, 0.425, 0.36, 0.044, -0.25 + i * 0.104, 0, 0, "x");
  ring(root, orange, 0.398, 0.38, 0.19, 0.86, 0, 0, "x");
  mark("Shaft", root, -0.6, 0.11, 0);
  cyl(root, steel, 0.14, 1.05, 1.72, 0, 0, "x");
  cyl(root, navy, 0.245, 0.66, 1.99, 0, 0, "x");
  box(root, al, 0.38, 2.12, 0.18, 2, -1.23, 0, 0.044);
  box(root, navy, 0.22, 1.8, 0.21, 2, -1.18, 0, 0.03);
  for (const z of [-1, 1]) {
    s.rod(root, steel, 0.045, [2, -1.24, 0], [2, -2.34, z * 0.49]);
    s.pipe(
      root,
      z > 0 ? orange : black,
      0.025,
      [1.18, -0.15, z * 0.18],
      [1.78, -0.39, z * 0.18],
      [1.91, -0.8, z * 0.13],
      [1.95, -2.34, z * 0.22],
    );
  }
  box(root, navy, 2.25, 0.13, 1.66, 2, -2.77, 0, 0.05);
  box(root, steel, 1.55, 0.39, 1.06, 2, -2.5, 0, 0.055);
  box(root, dark, 1.25, 0.25, 0.065, 2, -2.49, 0.54, 0.02);
  for (let i = 0; i < 12; i++)
    box(
      root,
      i < point.thrust_N * 5 ? s.field : s.iron,
      0.05,
      0.13,
      0.02,
      1.51 + 0.089 * i,
      -2.49,
      0.58,
    );
  mark("Load cell", root, 2, -2.47, 0.6);
  for (const u of [-1, 1])
    for (const v of [-1, 1])
      cyl(root, steel, 0.075, 0.09, 2 + u * 0.95, -2.68, v * 0.65, "y", 6);
  const wake = p.air + 2 * point.induced_m_s;
  const thrust = s.arrow(
    guides,
    s.force,
    [-2.01, 0, 0],
    [-2.01 - 1.22 * point.thrust_N, 0, 0],
    0.046,
  );
  mark("Thrust", thrust.root, 0, 0.58 * point.thrust_N);
  repeat(10, (a, i) => {
    const y = Math.cos(a),
      z = Math.sin(a);
    s.stream(
      guides,
      s.water,
      [
        [-3.9, y * 1.88, z * 1.88],
        [x, y * 1.63, z * 1.63],
      ],
      Math.round(p.air * 1.5) / 6,
      6,
      0.026,
      i * 0.049,
    );
    s.stream(
      guides,
      s.field,
      [
        [x, y * 1.63, z * 1.63],
        [0.1, y * 1.46, z * 1.46],
        [3.75, y * 1.37, z * 1.37],
      ],
      Math.round(wake * 1.5) / 10,
      10,
      0.03,
      i * 0.082,
    );
  });
  mark("Slipstream", root, 2.37, 1.37, 0);
  return s.finish(
    {
      eye: [-0.78, 0.28, 1],
      focus: [-0.04, -0.26, 0],
      detail: [x, 0, 0],
      closeEye: [-1, 0.14, 0.56],
    },
    (phase) => {
      hub.rotation.x = -tau * phase * Math.round(p.speed / 1000);
      return (
        "Thrust " +
        point.thrust_N.toFixed(2) +
        " N  ·  Wake ≈ " +
        wake.toFixed(1) +
        " m/s"
      );
    },
  );
}
