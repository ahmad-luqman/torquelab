import {
  expansionState,
  fitted,
  pose,
} from "../../../sim/workshop/benches/exlink";
import {
  assembly,
  tau,
  wrap,
  turns,
  type Params,
  type Point,
} from "../assembly";
import { piston, charge, liner, crankWeb, rocker, linkRod } from "../pistons";

export default function build(p: Params) {
  const s = assembly(),
    { root, steel, navy, brass, orange, cyl, ring, mark } = s;
  const { l, s: cycle, clearance_m, strike } = expansionState(p);
  const u = 23,
    bore = fitted.bore_m * u,
    offset = l.offset_m * u;
  const head = (cycle.firingTop.height_m + clearance_m) * u + 0.3 * bore;
  const g = s.group(root, "Engine");
  g.rotation.z = -Math.PI / 2;
  const to = ([x, y]: readonly number[], z = 0): Point => [x * u, y * u, z];
  const barrel = s.group(g, "Cylinder", offset);
  const cap = liner(
    s,
    barrel,
    bore,
    cycle.expansionBottom.height_m * u - 0.24 * bore,
    head,
    12,
  );
  const slug = piston(s, barrel, bore),
    gas = charge(s, barrel, 0.491 * bore);
  const web = crankWeb(s, g, 0, 0, l.crank_m * u, -0.06),
    [x, y] = to(l.pivot_m);
  const secondary = s.joint(g, x, y);
  cyl(g, navy, 0.756, 0.278, x, y, -0.316, "z");
  ring(g, steel, 0.727, 0.606, 0.162, x, y, -0.144, "z");
  s.bolts(s.group(g, "Pedestal", x, y), 0.669, 12, -0.061, 0.036);
  cyl(secondary, brass, 0.572, 0.192, 0, 0, -0.095, "z");
  cyl(secondary, s.iron, 0.447, 0.065, 0, 0, 0.013, "z");
  cyl(secondary, steel, 0.119, 0.271, u * l.throw_m, 0, 0.077, "z");
  s.box(secondary, orange, 0.159, 0.053, 0.043, 0.461, 0, 0.061);
  // Equal belt speeds, with a pulley twice as large on the eccentric.
  for (const [o, r] of [
    [web, 0.335],
    [secondary, 0.67],
  ] as const) {
    const z = -0.843 - o.position.z;
    cyl(o, steel, r * 0.287, 0.573, 0, 0, z + 0.234, "z");
    cyl(o, navy, r, 0.143, 0, 0, z, "z");
    ring(o, brass, r + 0.064, r - 0.062, 0.032, 0, 0, z - 0.077, "z");
    s.box(o, orange, r * 0.91, 0.057, 0.04, r * 0.489, 0, z - 0.111);
  }
  for (const side of [-1, 1]) {
    const t = Math.atan2(y, x) + side * Math.acos(-0.335 / Math.hypot(x, y));
    const a = 0.335 * Math.cos(t),
      b = 0.335 * Math.sin(t);
    s.rod(g, s.black, 0.047, [a, b, -0.843], [x + 2 * a, y + 2 * b, -0.843]);
  }
  s.rod(g, navy, 0.265, [x, y, -0.534], [0, 0, -0.534]);
  s.rod(g, navy, 0.167, [0, 0, -0.634], [offset, head - 0.386, -0.854]);
  const base = pose(l, 0);
  const arm = rocker(s, g, to(base.pin), to(base.swing), to(base.joint));
  const rod = linkRod(s, g, 0.181),
    swing = linkRod(s, g, 0.191, s.teal);
  mark("Piston", slug, 0, 0, bore * 0.53);
  mark("Crank pin", arm.part, 0, 0, 0.102);
  mark("Swing rod", swing.body, 0, 0.793, 0.124);
  mark("Half-speed eccentric", secondary, 0.423, 0, 0.047);
  mark("Connecting rod", rod.body, 0, 1.031, 0.097);
  for (const [event, ink, label] of [
    [cycle.expansionBottom, s.force, "Expansion end"],
    [cycle.intakeBottom, s.water, "Intake end"],
  ] as const) {
    const y = event.height_m * u + 0.3 * bore;
    s.box(barrel, ink, bore * 0.924, 0.018, 0.022, 0, y, bore * 0.518, 0);
    mark(label, barrel, -bore * 0.451, y, 0.518 * bore);
  }
  const past = (theta: number) =>
    wrap((theta - cycle.exchangeTop.angle) / (2 * tau));
  const events = [
    cycle.intakeBottom,
    cycle.firingTop,
    cycle.expansionBottom,
  ].map((e) => past(e.angle));
  return s.finish(
    {
      focus: [0.692, -0.293, 0],
      eye: [0.286, 0.45, 1],
      detail: [-0.717, -0.39, 0],
      toggle: ["Assemble", "Cutaway"],
    },
    (phase, closed) => {
      cap.visible = closed;
      const theta = phase * 2 * tau * turns(p.speed, 2500),
        j = pose(l, theta);
      const stroke = events.filter((at) => past(theta) >= at).length;
      web.rotation.z = theta + Math.PI / 2;
      secondary.rotation.z = l.phase + theta / 2;
      arm.set(to(j.pin), to(j.swing));
      swing.set(to(j.swing, 0.151), to(j.eccentric, 0.151));
      rod.set(to(j.joint, 0.151), to(j.piston, 0.151));
      slug.position.y = j.height_m * u;
      gas(
        slug.position.y + 0.3 * bore,
        head,
        [0x4ac8ff, 0x6cdcb4, 0xff692b, 0xf59c49][stroke],
      );
      return strike
        ? "Piston reaches the head"
        : (Math.round((theta * 360) / tau) % 720) +
            "° · " +
            ["Intake", "Compression", "Expansion", "Exhaust"][stroke];
    },
  );
}
