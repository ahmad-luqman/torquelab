import { assembly, tau, type Point, type Params } from "../assembly";
import { turboCore } from "../turbo";
import { microturbineState } from "../../../sim/workshop/benches/recuperated-microturbine";
export default function build(p: Params) {
  const { setup, now } = microturbineState(p);
  const s = assembly(),
    { root, navy, al, orange, mark, steel, cyl, ring, box } = s;
  const y = -1.097,
    x = 1.586,
    rotor = turboCore(s, y, x);
  const running = now.shaft_W > 0,
    rate = Math.max(1, Math.round(p.flow / 0.15)),
    b = setup.bypass;
  // The bypass diverts exhaust only. Compressed air still crosses the
  // other set of passages, including its one-pass pressure loss.
  const intake: Point[] = [
    [-3.187, y, 0],
    [-x - 0.611, y, 0],
    [-x - 0.061, y, 0],
  ];
  const cold: Point[] = [
    [-x, y + 0.47, 0],
    [-x, 0.86, 0],
    [-1.322, 1.072, 0],
    [0, 1.072, 0],
  ];
  const warm: Point[] = [
    [0, 1.072, 0],
    [1.286, 1.072, 0],
    [x, 0.842, 0],
    [x, 0.566, 0],
  ];
  const hot: Point[] = [
    [x, 0.567, 0],
    [x, 0.177, 0],
    [x, y + 0.41, 0],
  ];
  const outlet: Point[] = [
    [x + 0.166, y, 0],
    [2.437, y, 0],
    [2.685, -0.737, 0],
    [2.685, 1.261, 0],
    [2.433, 1.541, 0],
    [1.177, 1.541, 0],
  ];
  const pass: Point[] = [
    [1.177, 1.541, 0],
    [0.745, 1.527, 0],
    [0, 1.527, 0],
    [-0.749, 1.527, 0],
    [-1.177, 1.541, 0],
  ];
  const around: Point[] = [
    [1.177, 1.541, 0],
    [1.123, 2.009, 0],
    [0.782, 2.146, 0],
    [-0.804, 2.146, 0],
    [-1.126, 2.042, 0],
    [-1.177, 1.541, 0],
  ];
  const stack: Point[] = [
    [-1.177, 1.541, 0],
    [-2.126, 1.541, 0],
    [-2.427, 1.723, 0],
    [-2.427, 2.218, 0],
  ];
  const heat = now.preheat_W > 0;
  for (const [path, ink, live, count] of [
    [intake, s.water, true, 5],
    [cold, s.water, true, 10],
    [warm, heat ? s.force : s.water, true, 7],
    [hot, s.hot, true, 5],
    [outlet, s.hot, true, 14],
    [pass, s.hot, !b, 8],
    [around, s.hot, b, 11],
    [stack, heat ? s.force : s.hot, true, 6],
  ] as const) {
    const r = path === intake ? 0.213 : 0.141;
    s.pipe(root, s.light(ink.color.getHex(), live ? 0.251 : 0.052), r, ...path);
    if (live) {
      s.stream(s.guides, ink, path, rate, count, 0.037);
      s.pipe(s.cover, ink === s.hot ? s.copper : steel, r, ...path);
    }
  }
  for (let j = -5; j <= 5; j++) {
    const side = j * 0.164;
    box(
      root,
      heat ? s.brass : steel,
      0.038,
      0.858,
      0.38,
      side,
      1.301,
      -0.195,
      0.009,
    );
    if (heat && j % 2 === 0)
      s.arrow(
        s.guides,
        s.force,
        [side, 1.417, 0.142],
        [side, 1.178, 0.142],
        0.016,
      );
  }
  for (const a of [-1, 1])
    box(root, steel, 1.86, 0.069, 0.602, 0, 1.301 + a * 0.427);
  box(s.cover, navy, 1.877, 0.821, 0.116, 0, 1.301, 0.259, 0.021);
  for (const [part, start] of [
    [root, Math.PI / 2],
    [s.cover, -Math.PI / 2],
  ] as const) {
    ring(part, orange, 0.338, 0.283, 0.818, x, 0.369, 0, "y", Math.PI, start);
    ring(part, navy, 0.557, 0.458, 1.277, 0, y, 0, "x", Math.PI, start);
    for (let i = -4; i <= 4; i++)
      ring(
        part,
        s.copper,
        0.475,
        0.356,
        0.109,
        i * 0.127,
        y,
        0,
        "x",
        Math.PI,
        start,
      );
  }
  for (const sign of [-1, 1]) {
    ring(root, al, 0.366, 0.153, 0.081, x, 0.369 + sign * 0.408);
    ring(root, steel, 0.568, 0.142, 0.087, sign * 0.633, y, 0, "x");
  }
  cyl(rotor, s.iron, 0.295, 1.194, 0, 0, 0, "x");
  s.repeat(8, (a) => {
    const g = s.group(rotor, "Rotor pole");
    g.rotation.x = a;
    box(g, al, 1.119, 0.069, 0.111, 0, 0.294);
  });
  const fire = s.joint(root, x, 0.315, 0);
  s.ball(fire, s.light(0xffab27, 0.758), 0.197).scale.y = 1.527;
  fire.visible = now.fuel_W > 0;
  const valve = box(root, s.brass, 0.286, 0.064, 0.366, 1.177, 1.565, 0);
  valve.rotation.z = b ? Math.PI * 0.5 : 0;
  mark("Recuperator", root, 0, 1.325, 0.226);
  mark("Exhaust bypass", root, 0.626, 2.165, 0);
  mark("Burner", root, x, 0.341, 0.312);
  mark("Generator", root, 0, y - 0.348, 0.35);
  mark("Heat recovery", root, -2.423, 1.961, 0.024);
  return s.finish(
    { eye: [0.294, 0.141, 1], focus: [0, 0.196, 0], detail: [0, 1.034, 0] },
    (phase) => {
      rotor.rotation.x = running ? -3 * tau * phase : 0;
      fire.scale.y = 1 + 0.128 * Math.sin(6 * phase * tau);
      return (
        (b ? "Bypass" : "Recovery") +
        " · " +
        (now.preheat_W / 1000).toFixed(1) +
        " kW preheat · " +
        (now.electric_W / 1000).toFixed(1) +
        " kWe"
      );
    },
  );
}
