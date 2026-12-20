import { T, type Assembly, type Point } from "./assembly";
import type { Parent } from "../parts";
import { surface } from "./surface";

// Ship axes in this viewer are +X ahead, -Z port, +Y up. Loft each
// transverse section from the keel to the gunwale on both sides.
export function hull(s: Assembly, g: Parent) {
  const width = (u: number) =>
    0.834 * Math.sqrt(Math.max(0, 1 - (Math.abs(u - 0.442) / 0.558) ** 6));
  const height = (u: number) => 0.151 * Math.max(0, (u - 0.676) / 0.324) ** 2;
  for (const side of [-1, 1]) {
    for (const [from, to, m] of [
      [0, 0.368, s.red],
      [0.368, 0.91, s.navy],
      [0.91, 1, s.cream],
    ] as const) {
      const sidewall = surface(54, 6);
      const skin = m.clone();
      skin.side = T.DoubleSide;
      sidewall.set((u, v) => {
        const h = from + (to - from) * v;
        return [
          (u - 0.5) * 7.6,
          -0.626 + h * (0.626 + height(u)),
          side * width(u) * Math.sqrt(1 - (1 - h) ** 2),
        ];
      });
      s.mesh(g, sidewall.geometry, skin);
    }
    const rails: Point[] = [];
    for (let i = 0; i <= 22; i++) {
      const u = i / 22,
        x = (u - 0.5) * 7.6,
        z = side * width(u) * 0.94,
        y = height(u);
      s.cyl(g, s.steel, 0.013, 0.142, x, y + 0.066, z, "y", 8, 0);
      rails.push([x, y + 0.139, z]);
    }
    s.pipe(g, s.cream, 0.014, ...rails);
  }
  const deck = surface(54, 1);
  deck.set((u, v) => [(u - 0.5) * 7.6, height(u), (1 - 2 * v) * width(u)]);
  const paint = s.paint(0x407680);
  paint.side = T.DoubleSide;
  s.mesh(g, deck.geometry, paint);
  const stern = surface(1, 12);
  stern.set((u, v) => [
    -3.8,
    -0.626 * (1 - v),
    (2 * u - 1) * width(0) * Math.sqrt(1 - (1 - v) ** 2),
  ]);
  s.mesh(g, stern.geometry, paint);
}

export function bridge(s: Assembly, g: Parent) {
  s.box(g, s.cream, 0.971, 0.581, 1.033, -2.464, 0.29, 0, 0.042);
  s.box(g, s.navy, 0.95, 0.117, 1.343, -2.388, 0.628, 0, 0.026);
  s.box(g, s.cream, 1.012, 0.093, 1.39, -2.388, 0.727, 0, 0.027);
  for (const z of [-0.566, -0.279, 0, 0.279, 0.566])
    s.box(g, s.cream, 0.958, 0.197, 0.025, -2.386, 0.628, z, 0.01);
  s.box(g, s.navy, 0.342, 0.813, 0.371, -3.221, 0.401, 0, 0.064);
  s.box(g, s.orange, 0.354, 0.234, 0.396, -3.221, 0.747, 0, 0.045);
  s.cyl(g, s.steel, 0.026, 0.622, -2.544, 1.038);
  s.cyl(g, s.cream, 0.032, 0.619, -2.544, 1.205, 0, "z");
  s.ball(g, s.force, 0.039, -2.544, 1.351, 0);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++)
      s.cyl(
        g,
        s.navy,
        0.063,
        0.031,
        -2.813 + i * 0.222,
        0.387,
        0.517 * side,
        "z",
        16,
        0,
      );
    s.box(g, s.cream, 0.171, 0.123, 0.133, 2.997, 0.164, 0.339 * side, 0.021);
  }
}
