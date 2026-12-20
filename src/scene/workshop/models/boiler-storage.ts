import {
  assembly,
  T,
  wrap,
  radians,
  type Point,
  type Params,
} from "../assembly";
import {
  boilerState,
  drumLevel,
} from "../../../sim/workshop/benches/boiler-storage";
import { cycleTrace } from "../scene";
import { surface } from "../surface";
import { history } from "../history";

export default function build(p: Params) {
  const { s: setup, run } = boilerState(p);
  const { samples } = run;
  const at = (phase: number) =>
    samples[Math.min(samples.length - 1, Math.floor(phase * samples.length))];
  const s = assembly(),
    { root, steel, navy, brass, al, cyl, ring, box, mark } = s;
  const r = 1.116,
    w = 1.782 * Math.pow(p.volume / 6, 0.392);
  for (const [part, start] of [
    [root, Math.PI / 2],
    [s.cover, -Math.PI / 2],
  ] as const) {
    ring(part, navy, r + 0.134, r, w * 2, 0, 0, 0, "x", Math.PI, start);
    for (const x of [-w * 0.649, 0, w * 0.649])
      ring(
        part,
        steel,
        r + 0.177,
        r + 0.116,
        0.068,
        x,
        0,
        0,
        "x",
        Math.PI,
        start,
      );
  }
  for (const sign of [-1, 1]) {
    const x = sign * (w + 0.085);
    cyl(root, navy, r + 0.184, 0.154, x, 0, 0, "x");
    ring(root, al, r + 0.233, r + 0.091, 0.109, x, 0, 0, "x");
    cyl(root, steel, r * 0.883, 0.189, x, 0, 0, "x");
    s.repeat(18, (a) =>
      cyl(
        root,
        brass,
        0.047,
        0.257,
        x,
        (r + 0.103) * Math.cos(a),
        (r + 0.103) * Math.sin(a),
        "x",
        6,
      ),
    );
    box(root, s.iron, 0.292, 0.847, 1.32, sign * (w - 0.124), -1.45, 0, 0.04);
  }
  // The level is a volume fraction, so the chord height is nonlinear.
  // Sweep the wet and dry arcs independently and join them at the meniscus.
  const liquid = surface(1, 48, true),
    steam = surface(1, 42, true),
    top = surface(1, 1, true);
  s.mesh(root, liquid.geometry, s.light(0x138bd4, 0.774));
  s.mesh(root, steam.geometry, s.light(0xd5f2ff, 0.198));
  s.mesh(root, top.geometry, s.light(0x58deff, 0.884));
  const gauge = s.group(root, "Pressure gauge", 0.476 * w, 0.427, 1.239);
  cyl(gauge, brass, 0.409, 0.184, 0, 0, 0, "z");
  cyl(gauge, s.cream, 0.356, 0.02, 0, 0, 0.096, "z");
  for (let j = 0; j < 21; j++) {
    const tick = s.group(gauge, "");
    tick.rotation.z = (225 - j * 13.5) * radians;
    box(
      tick,
      j === 16 ? s.red : navy,
      j % 4 === 0 ? 0.081 : 0.036,
      0.013,
      0.016,
      0.293,
      0,
      0.113,
    );
  }
  const hand = s.joint(gauge, 0, 0, 0.129);
  box(hand, s.red, 0.298, 0.031, 0.019, 0.094);
  cyl(hand, steel, 0.042, 0.042, 0, 0, 0, "z");
  box(root, s.iron, 2 * w + 0.29, 0.167, 1.583, 0, -1.915, 0, 0.035);
  s.pipe(
    root,
    brass,
    0.039,
    [0.476 * w, 0.428, 1.208],
    [0.476 * w, 1.079, 0.984],
    [0.445 * w, 1.253, 0.508],
    [0.415 * w, 1.26, 0],
  );
  cyl(root, s.copper, 0.08, w * 1.737, 0, -1.789, 0.207, "x");
  const flame = new T.LatheGeometry(
    [
      [0.047, 0],
      [0.104, 0.081],
      [0.111, 0.161],
      [0.093, 0.275],
      [0.044, 0.414],
      [0.008, 0.58],
      [0, 0.652],
    ].map(([x, y]) => new T.Vector2(x, y)),
    16,
  );
  const jets = Array.from({ length: 9 }, (_, i) => {
    const x = ((i - 4) * w) / 5.37;
    cyl(root, steel, 0.114, 0.127, x, -1.709, 0.207);
    cyl(root, s.iron, 0.133, 0.065, x, -1.666, 0.207);
    const burner = s.joint(root, x, -1.635, 0.207);
    s.mesh(burner, flame, s.hot);
    s.mesh(burner, flame, s.force, 0, 0, 0.058).scale.set(0.69, 0.655, 0.698);
    return burner;
  });
  const feed: Point[] = [
    [-w - 1.218, 0.214, 0],
    [-w - 0.484, 0.214, 0],
    [-w - 0.307, -0.297, 0],
    [-w + 0.13, -0.41, 0],
  ];
  const outlet: Point[] = [
    [0.316 * w, 0.989, 0],
    [0.316 * w, 1.547, 0],
    [0.616 * w, 1.75, 0],
    [w + 1.141, 1.75, 0],
  ];
  for (const [route, cold] of [
    [feed, true],
    [outlet, false],
  ] as const) {
    s.pipe(root, cold ? steel : s.copper, 0.101, ...route);
    const rate = history(
      samples.map((v) => (cold ? v.feed : v.steam)),
      1,
    );
    s.stream(
      s.guides,
      cold ? s.water : s.force,
      route.map(([x, y]): Point => [x, y, 0.138]),
      (phase) => rate(phase).integral * 9,
      7,
      0.027,
    );
  }
  const level = s.joint();
  mark("Water level", level);
  mark("Steam outlet", root, 0.457 * w, 1.734, 0.071);
  mark("Feedwater", root, -w - 0.541, 0.224, 0.067);
  mark("Pressure gauge", gauge, 0, 0.315, 0.116);
  mark("Furnace", root, 0, -1.584, 0.528);
  const bubbles = Array.from({ length: 24 }, (_, i) =>
    s.movingPart(
      s.ball(
        root,
        s.light(0x96e8ff, 0.78),
        0.029,
        (wrap(0.618 * i) * 2 - 1) * w,
        0,
        0.71,
      ),
    ),
  );
  return s.finish(
    {
      eye: [0.427, 0.242, 1],
      focus: [0, -0.058, 0],
      detail: [0, 0.248, 0.518],
      trace: cycleTrace(
        "Pressure",
        samples.map((v, i) => [i / (samples.length - 1), v.p]),
        (phase) => at(phase).p,
      ),
    },
    (phase) => {
      const now = at(phase),
        { surface: h, reach } = drumLevel(now.level, r * 0.984);
      const point = (u: number, t: number): Point => [
        (2 * u - 1) * w,
        -r * 0.984 * Math.cos(t),
        r * 0.984 * Math.sin(t),
      ];
      liquid.set((u, v) => point(u, (2 * v - 1) * reach), false);
      steam.set(
        (u, v) => point(u, Math.PI + (2 * v - 1) * (Math.PI - reach)),
        false,
      );
      const depth = r * 0.984 * Math.sin(reach);
      top.set((u, v) => [(2 * u - 1) * w, h, (2 * v - 1) * depth], false);
      level.position.set(-w * 0.455, h, depth);
      hand.rotation.z =
        (225 - 270 * Math.min(1, now.p / (1.25 * setup.set_Pa))) * radians;
      const firing = Math.min(1, now.firing / (2 * run.base));
      jets.forEach(
        (burner, i) =>
          (burner.scale.y =
            firing * (0.855 + 0.16 * Math.sin(phase * 38 + i * 4))),
      );
      bubbles.forEach((bubble, i) => {
        const rise = wrap(6 * phase + i * 0.236);
        const y = -0.938 + (h + 0.938) * rise;
        bubble.visible = i < 24 * firing;
        bubble.position.y = y;
        bubble.position.z = Math.sqrt(Math.max(0, r * r - y * y)) + 0.019;
      });
      return (
        now.time.toFixed(0) +
        " s · " +
        (now.p / 1e5).toFixed(2) +
        " bar · " +
        (now.level * 100).toFixed(1) +
        "% water"
      );
    },
  );
}
