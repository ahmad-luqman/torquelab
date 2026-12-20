import { T, type Assembly, type Point } from "./assembly";
import { surface } from "./surface";

// A pair of radial wheels on a common X axis. The cold wheel draws air
// axially and discharges at its rim. The hot side works in reverse.
export function turboCore(s: Assembly, y: number, spread: number) {
  const { root, steel, brass, cyl, ring, al, navy, orange, cover, mark } = s;
  const rotor = s.joint(root, 0, y);
  cyl(rotor, steel, 0.086, 2 * spread + 0.824, 0, 0, 0, "x");
  cyl(rotor, brass, 0.124, 2 * spread - 0.426, 0, 0, 0, "x");
  for (const sign of [-1, 1]) {
    const x = sign * spread;
    const mat = sign < 0 ? navy : orange;
    const wheel = s.group(rotor, "", x);
    wheel.rotation.y = (sign * Math.PI) / 2;
    cyl(wheel, steel, 0.519, 0.052, 0, 0, -0.161, "z");
    cyl(wheel, brass, 0.115, 0.437, 0, 0, 0.054, "z");
    cyl(wheel, al, 0.08, 0.092, 0, 0, 0.308, "z", 6);
    const skin = surface(16, 4);
    skin.set((u, v): Point => {
      const r = 0.091 + 0.421 * u,
        a = sign * (0.741 * u + 0.202 * v);
      return [
        r * Math.cos(a),
        r * Math.sin(a),
        -0.147 + v * (0.166 + 0.25 * (1 - u) ** 2),
      ];
    });
    const blade = (sign < 0 ? al : brass).clone();
    blade.side = T.DoubleSide;
    s.repeat(12, (a) => {
      s.mesh(wheel, skin.geometry, blade).rotation.z = a;
    });
    for (const [part, start] of [
      [root, Math.PI / 2],
      [cover, -Math.PI / 2],
    ] as const) {
      ring(part, mat, 0.686, 0.567, 0.55, x, y, 0, "x", Math.PI, start);
      ring(
        part,
        al,
        0.692,
        0.562,
        0.051,
        x + sign * 0.263,
        y,
        0,
        "x",
        Math.PI,
        start,
      );
      ring(
        part,
        steel,
        0.653,
        0.308,
        0.084,
        x + sign * 0.286,
        y,
        0,
        "x",
        Math.PI,
        start,
      );
      ring(
        part,
        mat,
        0.344,
        0.272,
        0.273,
        x + sign * 0.441,
        y,
        0,
        "x",
        Math.PI,
        start,
      );
      ring(
        part,
        al,
        0.388,
        0.278,
        0.058,
        x + sign * 0.594,
        y,
        0,
        "x",
        Math.PI,
        start,
      );
    }
    ring(root, mat, 0.671, 0.197, 0.083, x - sign * 0.238, y, 0, "x");
    cyl(root, steel, 0.17, 0.25, x - sign * 0.382, y, 0, "x");
    mark(sign < 0 ? "Compressor" : "Turbine", root, x, y + 0.28, 0.339);
  }
  mark("Common shaft", root, 0, y, 0.115);
  return rotor;
}
