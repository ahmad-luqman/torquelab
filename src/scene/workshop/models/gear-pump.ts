import {
  gearRadii,
  gearSetup,
  gearPumpPoint,
} from "../../../sim/workshop/benches/gear-pump";
import {
  assembly,
  polar,
  tau,
  turns,
  wrap,
  radians,
  type Params,
  type Point,
} from "../assembly";

export default function build(p: Params) {
  const s = assembly(),
    { root, navy, al, steel, brass, mark, ring, cyl, black } = s;
  const setup = gearSetup(p),
    q = gearPumpPoint(setup);
  const n = p.teeth,
    step = tau / n;
  const R = gearRadii(n, setup.module_m);
  const unit = (0.77 + 0.26 * Math.sqrt(R.pitch / 0.06)) / R.pitch;
  const pitch = unit * R.pitch,
    tip = unit * R.tip,
    base = unit * R.base;
  const foot = pitch - 1.25 * unit * setup.module_m;
  const depth = 0.22 + 0.023 * p.face,
    z = depth / 2;
  // Mirror the involute about each tooth's centre. A little display
  // clearance prevents coincident flanks at the shared pitch point.
  const involute = (a: number) => Math.tan(a) - a;
  const half = (r: number) =>
    step * 0.239 +
    involute(20 * radians) -
    involute(Math.acos(Math.min(1, base / r)));
  const outline: [number, number][] = [];
  s.repeat(n, (t) => {
    const point = (r: number, a: number) =>
      outline.push([r * Math.cos(a + t), r * Math.sin(a + t)]);
    point(foot, -step / 2);
    point(foot, -half(foot));
    for (let j = 0; j <= 10; j++) {
      const r = base + ((tip - base) * j) / 10;
      point(r, -half(r));
    }
    point(tip, 0);
    for (let j = 10; j >= 0; j--) {
      const r = base + ((tip - base) * j) / 10;
      point(r, half(r));
    }
    point(foot, half(foot));
  });
  const gears = [1, -1].map((sign) => {
    const g = s.joint(root, 0, sign * pitch);
    s.plate(g, sign > 0 ? brass : al, outline, depth, 0, 0.002);
    ring(g, black, foot * 0.81, foot * 0.76, 0.01, 0, 0, z + 0.002, "z");
    cyl(g, steel, 0.26, depth + 0.21, 0, 0, 0, "z");
    ring(g, navy, 0.33, 0.242, 0.069, 0, 0, z + 0.039, "z");
    cyl(g, black, 0.116, 0.024, 0, 0, z + 0.11, "z", 6);
    s.bolts(g, foot * 0.6, 6, z + 0.008, 0.044);
    mark(sign > 0 ? "Driver" : "Idler", g, 0, 0, z + 0.1);
    const a = Math.acos((pitch - 0.22) / (tip + 0.021));
    const start = sign > 0 ? a : Math.PI + a;
    ring(
      root,
      navy,
      tip + 0.27,
      tip + 0.021,
      depth + 0.16,
      0,
      sign * pitch,
      0,
      "z",
      tau - 2 * a,
      start,
    );
    ring(
      root,
      steel,
      tip + 0.27,
      tip + 0.04,
      0.044,
      0,
      sign * pitch,
      z + 0.088,
      "z",
      tau - 2 * a,
      start,
    );
    cyl(root, navy, tip + 0.27, 0.11, 0, sign * pitch, -z - 0.13, "z");
    cyl(s.cover, navy, tip + 0.26, 0.14, 0, sign * pitch, z + 0.19, "z");
    cyl(s.cover, al, 0.39, 0.16, 0, sign * pitch, z + 0.269, "z");
    for (let i = 0; i < 8; i++) {
      const [x, y] = polar(
        tip + 0.151,
        start + ((i + 0.5) / 8) * (tau - 2 * a) - Math.PI / 2,
      );
      cyl(root, steel, 0.069, 0.085, x, y + sign * pitch, z + 0.143, "z", 6);
    }
    return g;
  });
  const tag = s.joint(s.guides);
  const inner = foot + 0.02;
  ring(
    tag,
    s.force,
    tip - 0.012,
    inner,
    depth + 0.016,
    0,
    0,
    0,
    "z",
    step * 0.33,
    Math.PI / 2 - step * 0.165,
  );
  mark("Oil pocket", tag, pitch, 0, z);
  for (const sign of [-1, 1]) {
    const port = sign * 1.33;
    s.box(root, navy, 0.58, 0.88, depth + 0.19, sign * 1.05, 0, -0.023, 0.08);
    s.box(s.cover, navy, 0.61, 0.91, 0.18, sign * 1.05, 0, z + 0.17, 0.03);
    ring(root, navy, 0.37, 0.229, 1.34, port, 0, 0, "x");
    ring(
      root,
      sign > 0 ? s.orange : s.blue,
      0.409,
      0.226,
      0.16,
      sign * 1.984,
      0,
      0,
      "x",
    );
    ring(root, steel, 0.374, 0.223, 0.074, sign * 2.091, 0, 0, "x");
    mark(sign > 0 ? "Outlet" : "Inlet", root, sign * 1.98, 0, 0.28);
    s.stream(
      s.guides,
      s.water,
      [
        [sign * 2.09, 0, 0],
        [sign * 3.46, 0, 0],
      ],
      sign * turns(q.flow * 60000, 12),
      5,
      0.035,
    );
  }
  if (q.slip > 0) {
    const path = Array.from({ length: 21 }, (_, i): Point => {
      const [x, y] = polar(tip + 0.103, -0.38 - ((Math.PI - 0.76) * i) / 20);
      return [x, y - pitch, z + 0.21];
    });
    s.stream(s.guides, s.hot, path, turns(q.slip * 60000, 2), 10, 0.026);
  }
  return s.finish(
    { eye: [0.39, 0.18, 1], closeEye: [0.04, 0.02, 1], detail: [0, 0, z] },
    (phase) => {
      const a = 0.75 * Math.PI - step / 2 - tau * phase * turns(p.speed, 750);
      gears[0].rotation.z = a;
      gears[1].rotation.z = -a + step / 2;
      const centre = a + step / 2;
      tag.position.y = pitch;
      tag.rotation.z = centre;
      tag.visible = wrap(-centre / tau) >= 0.5;
      return (
        "Delivery " +
        (q.flow * 60000).toFixed(1) +
        " · Slip " +
        (q.slip * 60000).toFixed(1) +
        " L/min"
      );
    },
  );
}
