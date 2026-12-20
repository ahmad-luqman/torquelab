import { assembly, tau, T, type Params, type Point } from "../assembly";
import { surface } from "../surface";
import { steamPlant } from "../steamPlant";
import { marineLoad } from "../../../sim/workshop/benches/marine-propeller-load";

export default function build(p: Params) {
  const { now, s: setup, steamNow } = marineLoad(p);
  const s = assembly(),
    { root, mark, brass, steel, cyl } = s;
  const plant = steamPlant(s, "marine", { cutoff: p.cutoff }, [
    "HP cylinder",
    "IP cylinder",
    "LP cylinder",
    "Crankshaft",
  ]);
  plant.frame.r = steamNow;
  const scale = 0.598,
    x = -3.759,
    y = -1.196 * scale;
  plant.rig.root.scale.setScalar(scale);
  const shaft = s.joint(root, x, y),
    r = 0.459 * setup.diameter;
  cyl(shaft, steel, 0.076, 2.35, 1.124, 0, 0, "x");
  cyl(shaft, brass, 0.192, 0.532, 0, 0, 0, "x");
  s.ball(shaft, brass, 0.183, -0.252);
  for (const u of [0.879, 1.569])
    cyl(root, s.iron, 0.154, 0.201, x + u, y, 0, "x");
  const blade = surface(28, 14);
  blade.set((u, v): Point => {
    const chord = r * (0.185 + 0.486 * Math.sin(Math.PI * u) ** 0.68);
    const edge = (v - 0.5) * chord,
      angle = 0.814 - 0.492 * u;
    return [
      edge * Math.sin(angle) + 0.064 * Math.sin(Math.PI * v),
      0.122 + u * (r - 0.122),
      edge * Math.cos(angle) + r * 0.34 * u * u,
    ];
  });
  const bronze = brass.clone();
  bronze.side = T.DoubleSide;
  s.repeat(3, (a) => {
    s.mesh(shaft, blade.geometry, bronze).rotation.x = a;
  });
  // Open the near side of the hull to expose the entire shaft line.
  const breadth = (u: number) =>
    0.964 * Math.sqrt(Math.max(0, 1 - Math.abs((u - 0.411) / 0.589) ** 4));
  const point = (u: number, h: number, side: number): Point => [
    -3.027 + 7.238 * u,
    -1.324 + h * 2.311 + 0.55 * u ** 9,
    side * breadth(u) * Math.sqrt(1 - (1 - h) ** 2),
  ];
  for (const sign of [-1, 1]) {
    const panel = sign < 0 ? root : s.cover;
    for (const [a, b, ink] of [
      [0, 0.46, s.red],
      [0.46, 0.939, s.navy],
      [0.939, 1, s.cream],
    ] as const) {
      const mat = ink.clone();
      mat.side = T.DoubleSide;
      const section = surface(48, 10);
      section.set((u, v) => point(u, a + (b - a) * v, sign));
      s.mesh(panel, section.geometry, mat);
    }
    for (const h of [0.09, 1])
      s.pipe(
        panel,
        steel,
        0.037,
        ...Array.from({ length: 26 }, (_, i) => point(i / 25, h, sign)),
      );
  }
  s.box(root, s.iron, 5.962, 0.155, 1.131, 0.052, -1.208);
  for (const u of [0.082, 0.765, 0.864]) {
    const rib = Array.from({ length: 17 }, (_, i) =>
      point(u, (i / 16) ** 2, -1),
    );
    s.pipe(root, steel, 0.047, ...rib);
  }
  mark("Propeller", shaft, 0, 0.649 * r, 0);
  mark("Line shaft", root, -2.412, y, 0.112);
  const gain = 1.879 / Math.max(now.thrust, now.resistance_N, 1);
  const force = (
    name: string,
    u: number,
    h: number,
    value: number,
    mat: typeof s.water,
  ) => {
    if (!value) return;
    s.arrow(s.guides, mat, [u, h, 1], [u + value * gain, h, 1], 0.043);
    mark(name, root, u + value * gain * 0.47, h, 1);
  };
  force("Thrust", -2.815, -1.251, now.thrust, s.force);
  force("Hull drag", 3.768, -0.347, -now.hull_N, s.hot);
  force("Tow", 3.768, 0.273, -setup.tow_N, s.water);
  const speed = Math.max(1, Math.round(now.rpm / 30));
  for (const sign of [-1, 1])
    s.stream(
      s.guides,
      s.water,
      [
        [-2.91, y + sign * 0.325, 0],
        [x, y + sign * 0.401, 0],
        [-4.866, y + sign * 0.489, 0],
      ],
      speed,
      7,
      0.021,
    );
  return s.finish(
    {
      eye: [-0.547, 0.217, 1],
      focus: [-0.214, -0.131, 0],
      detail: [-1.543, -0.419, 0],
      closeEye: [-0.231, 0.131, 1],
    },
    (phase) => {
      const a = phase * speed;
      plant.turn(360 * a, a);
      shaft.rotation.x = tau * a + 0.267;
      return (
        now.rpm.toFixed(1) +
        " rpm · " +
        (now.thrust / 1000).toFixed(1) +
        " kN thrust · " +
        (now.hull_N / 1000).toFixed(1) +
        " kN drag"
      );
    },
  );
}
