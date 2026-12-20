import {
  twoStrokeState,
  mixingTrace,
  scavengingAt,
} from "../../../sim/workshop/benches/two-stroke";
import { position } from "../../../sim/thermal";
import {
  assembly,
  T,
  radians,
  wrap,
  type Point,
  type Params,
} from "../assembly";
import { crankWeb, linkRod } from "../pistons";
import { surface } from "../surface";

export default function build(p: Params) {
  const s = assembly(),
    { root, steel, navy, brass, al, ring, cyl, mark } = s;
  const state = twoStrokeState(p),
    mix = mixingTrace(p);
  const unit = 1.173,
    r = Math.min(0.902, Math.max(0.422, (0.5 * unit * p.bore) / p.stroke)),
    top = (1 + p.rod) * unit,
    bottom = top - unit,
    roof = top + unit / (p.ratio - 1);
  const crank = crankWeb(s, root, 0, 0, unit / 2);
  const rod = linkRod(s, root, 0.181);
  const slug = s.joint();
  // The full-length skirt blocks both port windows at inner dead centre.
  cyl(slug, al, r * 0.971, unit * 1.017, 0, -0.011);
  for (const y of [0.28, 0.368, 0.441])
    ring(slug, s.black, r * 0.992, r * 0.91, 0.035, 0, y * unit);
  cyl(slug, steel, r * 0.96, 0.047, 0, unit * 0.486);
  cyl(slug, brass, 0.135, r * 2, 0, 0, 0, "z");
  cyl(slug, s.iron, 0.079, r * 2 + 0.034, 0, 0, 0, "z");
  mark("Long skirt", slug, 0, -0.194, r);
  mark("Crank", root, 0, 0, 0.028);
  const heights = [p.transfer, p.exhaust].map((f) => (unit * f) / 100);
  const start = bottom - 0.804;
  for (const side of [-1, 1]) {
    s.rod(
      root,
      navy,
      0.119,
      [side * 0.615, 0.425, -0.405],
      [side * r * 0.82, start + 0.127, -r * 0.736],
    );
    s.rod(
      root,
      steel,
      0.047,
      [side * 0.594, 0.429, -0.263],
      [side * r * 0.83, start + 0.111, -r * 0.531],
    );
  }
  cyl(s.cover, navy, 0.864, 0.136, 0, 0, 0.249, "z");
  cyl(s.cover, steel, 0.191, 0.424, 0, 0, 0.432, "z");
  for (const [part, a] of [
    [root, Math.PI / 2],
    [s.cover, -Math.PI / 2],
  ] as const) {
    for (const [lo, hi] of [
      [start, bottom],
      [bottom + Math.max(...heights), roof],
    ]) {
      ring(
        part,
        navy,
        r + 0.107,
        r,
        hi - lo,
        0,
        (lo + hi) / 2,
        0,
        "y",
        Math.PI,
        a,
      );
      for (let y = lo + 0.076; y < hi; y += 0.126)
        ring(
          part,
          steel,
          r + 0.199,
          r + 0.076,
          0.042,
          0,
          y,
          0,
          "y",
          Math.PI,
          a,
        );
    }
    for (const side of [-1, 1]) {
      const h = heights[side < 0 ? 0 : 1],
        high = Math.max(...heights);
      const angle =
        part === root
          ? side > 0
            ? Math.PI / 2
            : Math.PI
          : side > 0
            ? 0
            : -Math.PI / 2;
      ring(
        part,
        navy,
        r + 0.107,
        r,
        high,
        0,
        bottom + high / 2,
        0,
        "y",
        Math.PI / 2 - 0.319,
        angle + (angle === Math.PI / 2 || angle === -Math.PI / 2 ? 0.319 : 0),
      );
      if (h < high)
        ring(
          part,
          navy,
          r + 0.107,
          r,
          high - h,
          0,
          bottom + (high + h) / 2,
          0,
          "y",
          Math.PI / 2,
          angle,
        );
    }
  }
  cyl(root, navy, r + 0.136, 0.146, 0, roof + 0.068);
  cyl(root, al, r + 0.085, 0.078, 0, roof + 0.169);
  cyl(root, brass, 0.147, 0.167, 0, roof + 0.256, 0, "y", 6);
  cyl(root, s.cream, 0.084, 0.264, 0, roof + 0.372);
  mark("Spark plug", root, 0, roof + 0.401);
  const spark = s.movingPart(s.ball(root, s.force, 0.091, 0, roof - 0.075));
  const inlet = bottom + heights[0] * 0.5,
    outlet = bottom + heights[1] * 0.5;
  const path: Point[] = [
    [-0.671, -0.37, 0],
    [-r - 0.446, 0.053, 0],
    [-r - 0.458, inlet - 0.238, 0],
    [-r - 0.336, inlet, 0],
    [-r + 0.052, inlet, 0],
  ];
  const duct: Point[] = [
    [r - 0.034, outlet, 0],
    [r + 0.316, outlet, 0],
    [r + 0.778, outlet - 0.104, 0],
    [r + 1.147, outlet - 0.405, 0],
  ];
  const int = s.joint(s.guides),
    out = s.joint(s.guides);
  for (const [route, ink, h] of [
    [path, s.teal, heights[0]],
    [duct, s.orange, heights[1]],
  ] as const) {
    const size = Math.max(0.063, Math.min(0.207, h * 0.55));
    s.pipe(
      root,
      s.light(ink === s.teal ? 0x2bc5fd : 0xfa7749, 0.246),
      size,
      ...route,
    );
    s.pipe(s.cover, ink, size + 0.035, ...route);
    ring(
      root,
      ink,
      size + 0.06,
      size * 0.83,
      0.077,
      route[1][0],
      route[1][1],
      0,
      ink === s.teal ? "y" : "x",
    );
  }
  mark("Transfer port", root, -r, inlet, 0);
  mark("Exhaust port", root, r, outlet, 0);
  s.stream(int, s.water, [...path, [0, inlet + 0.253, 0]], 4, 13, 0.037);
  const exhaust = s.light(0xfe6633);
  s.stream(out, exhaust, duct, 4, 9, 0.049);
  const cool = new T.Color(0x32c5ff),
    hot = new T.Color(0xf65521);
  const gases = [false, true].map((fresh) => {
    const mat = s.light(fresh ? 0x32c5ff : 0xf65521, 0.53);
    const sheet = surface(48, 1, true);
    const wall = s.movingPart(s.mesh(root, sheet.geometry, mat));
    return { fresh, mat, sheet, wall };
  });
  return s.finish(
    {
      focus: [0.178, roof * 0.441, 0],
      eye: [0.316, 0.249, 1],
      detail: [0, bottom + 0.372, 0],
    },
    (phase) => {
      const angle = 360 * wrap(phase + 0.45),
        t = Math.PI / 2 - angle * radians;
      const crown = top - position(angle, unit, unit * p.rod);
      crank.rotation.z = t;
      slug.position.y = crown - unit / 2;
      rod.set(
        [unit * 0.5 * Math.cos(t), unit * 0.5 * Math.sin(t), 0],
        [0, slug.position.y, 0],
      );
      int.visible = crown < bottom + heights[0];
      out.visible = crown < bottom + heights[1];
      spark.visible = angle > 352 || angle < 14;
      const { fresh, density } = scavengingAt(p, state, mix, angle);
      const displaced = p.model === 1;
      exhaust.color
        .copy(hot)
        .lerp(cool, displaced ? Number(fresh >= 1) : fresh);
      // A circular segment of half-angle a has area r²(a − sin a cos a).
      let lo = 0,
        hi = Math.PI;
      if (displaced)
        for (let j = 0; j < 16; j++) {
          const a = (lo + hi) / 2;
          if (a - Math.sin(a) * Math.cos(a) < fresh * Math.PI) lo = a;
          else hi = a;
        }
      for (const gas of gases) {
        gas.wall.visible = gas.fresh
          ? displaced && fresh > 0
          : !displaced || fresh < 1;
        if (!gas.wall.visible) continue;
        gas.mat.opacity = density;
        if (!displaced) gas.mat.color.copy(hot).lerp(cool, fresh);
        const spread = gas.fresh ? lo : Math.PI - lo;
        gas.sheet.set((u, v) => {
          const a = (gas.fresh ? Math.PI : 0) + (2 * u - 1) * spread;
          return [
            0.988 * r * Math.cos(a),
            crown + (roof - crown) * v,
            0.988 * r * Math.sin(a),
          ];
        }, false);
      }
      return angle.toFixed(0) + "° · " + (fresh * 100).toFixed(1) + "% fresh";
    },
  );
}
