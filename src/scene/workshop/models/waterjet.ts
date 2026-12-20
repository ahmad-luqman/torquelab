import { jetSetup, jetPoint } from "../../../sim/workshop/benches/waterjet";
import { blade } from "../../propeller";
import { assembly, tau, T, turns, type Params, type Point } from "../assembly";
import { surface } from "../surface";

export default function build(p: Params) {
  const s = assembly(),
    { root, cover, guides, navy, al, brass, steel, orange, cyl, ring, mark } =
      s;
  const setup = jetSetup(p),
    point = jetPoint(setup),
    f = setup.deflector,
    angle = setup.steer_rad;
  // Boat coordinates are X ahead and -Z to port. The two return ducts
  // stay aligned with the hull even when the nozzle is steered.
  const rate = point.flow_kg_s ? Math.max(1, Math.round(point.jet_m_s / 8)) : 0;
  const c = Math.cos(angle),
    d = Math.sin(angle),
    r = setup.nozzle_m * 1.62;
  const pivot = -0.68,
    exit: Point = [pivot - 0.81 * c, 0, 0.81 * d];
  const intake: Point[] = [
    [3.1, -0.99, 0],
    [2.56, -0.79, 0],
    [1.65, -0.19, 0],
    [1.15, 0, 0],
    [0.77, 0, 0],
  ];
  s.pipe(root, s.light(0x429fd8, 0.19), 0.46, ...intake);
  s.pipe(cover, navy, 0.479, ...intake);
  s.box(root, s.iron, 2.09, 0.09, 1.68, 0.35, -0.69, 0, 0.039);
  for (const z of [-0.545, 0.545]) {
    s.pipe(
      root,
      steel,
      0.039,
      ...intake.map(([x, y]): Point => [x, y, z * 0.841]),
    );
    s.box(root, navy, 1.6, 0.09, 0.316, 2.185, -0.69, z * 1.25, 0.039);
    s.rod(root, navy, 0.066, [2.67, -0.53, z], [2.67, 0, 0]);
  }
  cyl(root, navy, 0.216, 0.473, 2.662, 0, 0, "x");
  ring(root, brass, 0.227, 0.07, 0.059, 2.45, 0, 0, "x");
  for (const x of [1.24, 1.87, 2.4]) {
    const y = x < 1.5 ? 0 : x < 2 ? -0.335 : -0.7;
    const hoop = s.group(root, "Duct hoop", x, y);
    hoop.rotation.z = x < 1.5 ? -0.21 : -0.588;
    ring(hoop, steel, 0.512, 0.438, 0.062, 0, 0, 0, "x");
  }
  for (const z of [-0.727, 0.727])
    s.box(root, steel, 3.6, 0.163, 0.111, 1.15, -0.58, z, 0.038);
  for (const x of [-0.51, 0.792])
    s.box(root, navy, 0.16, 0.32, 1.24, x, -0.474, 0, 0.033);
  for (const [part, start] of [
    [root, Math.PI * 0.48],
    [cover, Math.PI * 1.42],
  ] as const) {
    ring(
      part,
      navy,
      0.526,
      0.467,
      1.49,
      0.06,
      0,
      0,
      "x",
      part === root ? Math.PI * 0.94 : Math.PI * 1.06,
      start,
    );
  }
  for (const x of [pivot, 0.817]) {
    ring(root, steel, 0.59, 0.46, 0.081, x, 0, 0, "x");
    s.repeat(12, (t) =>
      cyl(
        root,
        brass,
        0.033,
        0.112,
        x,
        0.535 * Math.cos(t),
        0.535 * Math.sin(t),
        "x",
        6,
      ),
    );
  }
  const wheel = s.joint(root, 0.3);
  cyl(wheel, steel, 0.069, 2.74, 1.07, 0, 0, "x");
  cyl(wheel, brass, 0.177, 0.6, 0, 0, 0, "x");
  const vanes = blade(0.132, 0.45, "fan");
  s.repeat(4, (t) => {
    const b = s.mesh(wheel, vanes, orange);
    b.rotation.x = t;
  });
  s.repeat(7, (t) => {
    s.mesh(root, blade(0.11, 0.457, "vane"), al, -0.258).rotation.x = t;
  });
  cyl(root, steel, 0.13, 0.54, -0.263, 0, 0, "x");
  const nozzle = s.group(root, "Steering nozzle", pivot);
  nozzle.rotation.y = angle;
  const cone = surface(40, 1);
  cone.set((u, v) => [
    -0.81 * v,
    (0.454 * (1 - v) + r * v) * Math.cos(tau * u),
    (0.454 * (1 - v) + r * v) * Math.sin(tau * u),
  ]);
  const mat = s.teal.clone();
  mat.side = T.DoubleSide;
  s.mesh(nozzle, cone.geometry, mat);
  ring(nozzle, steel, r + 0.046, r - 0.014, 0.095, -0.772, 0, 0, "x");
  cyl(nozzle, brass, 0.117, 0.116, 0, 0.56);
  mark("Intake", root, 2.61, -0.79, 0.28);
  mark("Impeller", wheel, 0, 0.386, 0);
  mark("Steering nozzle", nozzle, -0.545, 0.255, 0);
  for (const sign of [-1, 1]) {
    const centre =
      sign * (0.33 + 0.28 * (1 - f) + 0.5 * Math.max(0, 1 - 10 * f));
    const part = s.group(root, "Deflector", -1.693, 0, centre);
    ring(part, orange, 0.38, 0.302, 0.694, 0, 0, 0, "y", Math.PI, -Math.PI);
    for (const y of [-0.334, 0.334])
      ring(part, brass, 0.397, 0.017, 0.043, 0, y, 0, "y", Math.PI, -Math.PI);
    s.rod(
      root,
      steel,
      0.046,
      [pivot, -0.36, sign * 0.45],
      [-1.816, -0.344, centre],
    );
    if (sign === 1) mark("Reverse bucket", part, -0.2, 0.35, 0);
  }
  for (const sign of [-1, 1]) {
    const path: Point[] = [
      ...intake.map(([x, y]): Point => [x, y, 0.19 * sign]),
      [0.27, 0, 0.28 * sign],
      [pivot, 0, 0.23 * sign],
      exit,
    ];
    s.stream(guides, s.water, path, rate * 0.5, 16, 0.028, 0.013 * sign);
  }
  for (const stream of point.streams.slice(1)) {
    const [vx, vy] = stream.velocity,
      frac = stream.flow_kg_s / point.flow_kg_s;
    if (!stream.flow_kg_s) continue;
    const dir = Math.sign(-vy),
      straight = vx < 0;
    const from: Point = straight
      ? exit
      : [-1.54, 0, dir * (0.67 + 0.28 * (1 - f))];
    const end: Point = [from[0] + vx * 0.094, 0, from[2] - vy * 0.094];
    const path: Point[] = straight
      ? [from, end]
      : [exit, [-1.946, 0, dir * 0.39], from, end];
    const width = 0.146 * Math.sqrt(frac);
    s.pipe(guides, s.light(0x3fc7ff, 0.26), width, ...path);
    s.stream(guides, s.water, path, rate, 8, width * 0.39);
    s.arrow(guides, s.water, from, end, 0.039 * Math.sqrt(frac));
  }
  const scale =
    1.53 / Math.max(9000, Math.abs(point.axial_N), Math.abs(point.side_N));
  s.arrow(
    guides,
    s.force,
    [-0.1, 0.846, 0],
    [-0.1 + scale * point.axial_N, 0.846, -scale * point.side_N],
    0.041,
  );
  mark("Hull force", root, -0.1, 0.846, 0);
  return s.finish(
    { eye: [-0.48, 0.89, 1], focus: [-0.21, -0.149, 0], detail: [-0.64, 0, 0] },
    (phase) => {
      wheel.rotation.x = tau * phase * turns(p.rpm, 400);
      return (
        "Ahead " +
        (Math.round(point.axial_N / 10) / 100).toFixed(2) +
        " kN · Side " +
        (Math.round(point.side_N / 10) / 100).toFixed(2) +
        " kN"
      );
    },
  );
}
