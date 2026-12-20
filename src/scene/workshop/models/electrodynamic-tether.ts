import {
  tetherSetup,
  tetherPoint,
} from "../../../sim/workshop/benches/electrodynamic-tether";
import { assembly, type Params, type Point } from "../assembly";
import { planet, satellite } from "../orbit";
export default function build(p: Params) {
  const s = assembly(),
    { root, guides, steel, brass, cyl, mark } = s;
  const point = tetherPoint(tetherSetup(p));
  const length = 1.38 + 0.115 * p.length,
    top = length * 0.5 + 0.491,
    bottom = top - length;
  const bus = s.group(root, "Spacecraft", 0, top, 0);
  satellite(s, bus);
  mark("Spacecraft", bus, 0, 0, 0.31);
  mark("Solar cells", bus, 1.079, 0.039, 0);
  cyl(root, steel, 0.028, length, 0, top - length * 0.5);
  cyl(root, brass, 0.123, 0.174, 0, top - 0.301);
  cyl(root, steel, 0.099, 0.198, 0, bottom + 0.103);
  s.ball(root, s.orange, 0.148, 0, bottom - 0.047);
  mark("Contactor", root, 0, bottom - 0.014);
  mark(p.length + " km tether", root, 0, (top + bottom) / 2, 0.012);
  // In the orbital frame, +X is east, +Y up and -Z magnetic north.
  const velocity = point.speed / 3800;
  s.arrow(
    guides,
    s.water,
    [0.23, top + 0.53, 0],
    [0.23 + velocity, top + 0.53, 0],
    0.034,
  );
  mark("Velocity", root, velocity, top + 0.53, 0);
  const force = Math.max(-2.1, Math.min(2.1, point.track_N * 1.22));
  s.arrow(guides, s.force, [0, 0.28, 0.143], [force, 0.28, 0.143], 0.044);
  if (force !== 0) mark("Magnetic force", root, force, 0.28, 0.143);
  const yField = bottom + 0.426;
  for (const x of [-1.487, 1.487]) {
    const d = p.field * 0.041;
    s.arrow(guides, s.field, [x, yField, d], [x, yField, -d], 0.031);
    if (x > 0) mark("Earth field", root, x, yField, -d);
  }
  const rate =
    Math.sign(point.current_A) *
    Math.max(1, Math.round(Math.abs(point.current_A) * 0.811));
  s.stream(
    guides,
    s.hot,
    [
      [0.001, bottom, 0.049],
      [0.001, top - 0.313, 0.049],
    ],
    rate,
    11,
    0.034,
  );
  const route: Point[] = [
    [0, top, -0.351],
    [1.851, top - 0.153, -0.451],
    [2.11, 0.334, -0.429],
    [1.711, bottom, -0.392],
    [0, bottom, -0.039],
  ];
  s.pipe(guides, s.light(0x7cd6c3, 0.358), 0.016, ...route);
  s.stream(guides, s.field, route, rate, 15, 0.023);
  const limb = s.group(root, "Earth", 0, bottom - 0.521 - 0.00066 * p.alt, 0);
  planet(s, limb, 8.297, true);
  for (const z of [-0.723, 0.183, 0.949]) {
    const line = Array.from({ length: 21 }, (_, i): Point => {
      const x = 3.614 - i * 0.3614;
      return [x, Math.sqrt(8.297 ** 2 - x * x - z * z) - 8.276, z];
    });
    s.stream(limb, s.water, line, 1, 11, 0.026, z * 0.166);
  }
  return s.finish(
    {
      eye: [0.43, 0.44, 1],
      focus: [0, -0.194, 0],
      detail: [0, top - 0.56, 0.039],
    },
    () =>
      p.length + " km · Wire thickened · " + point.track_N.toFixed(2) + " N",
  );
}
