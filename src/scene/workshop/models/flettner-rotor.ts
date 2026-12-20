import {
  rotorSail,
  sailSetup,
} from "../../../sim/workshop/benches/flettner-rotor";
import { assembly, tau, turns, type Point, type Params } from "../assembly";
import { hull, bridge } from "../hull";
export default function build(p: Params) {
  const s = assembly(),
    { root, guides, navy, steel, al, cyl, ring, mark } = s;
  const state = rotorSail(sailSetup(p));
  hull(s, root);
  bridge(s, root);
  mark("Bridge", root, -2.221, 0.672, 0.551);
  for (const x of [-1.18, 1.201, 2.114]) {
    s.box(root, navy, 0.832, 0.151, 1.125, x, 0.107, 0, 0.034);
    for (let i = 0; i < 5; i++)
      s.box(
        root,
        al,
        0.132,
        0.059,
        1.104,
        x - 0.322 + i * 0.16,
        0.193,
        0,
        0.019,
      );
  }
  const rotor = s.joint(root, 0, 0.27, 0);
  const height = p.height * 0.105,
    r = p.dia * 0.0525;
  cyl(root, navy, 0.486, 0.197, 0, 0.103);
  cyl(root, steel, 0.416, 0.092, 0, 0.216);
  ring(root, s.brass, 0.354, 0.183, 0.111, 0, 0.253);
  cyl(rotor, s.cream, r, height, 0, height / 2);
  for (const y of [0.13, height - 0.149])
    ring(rotor, s.orange, r + 0.008, r - 0.012, 0.14, 0, y);
  cyl(rotor, navy, r * 1.482, 0.078, 0, height);
  cyl(rotor, steel, r * 0.561, 0.053, 0, height + 0.043);
  s.box(rotor, s.orange, 0.091, 0.035, r * 1.22, 0, height + 0.046, r * 0.62);
  for (const a of [0, Math.PI]) {
    ring(
      rotor,
      navy,
      r + 0.007,
      r - 0.017,
      height - 0.47,
      0,
      height / 2,
      0,
      "y",
      0.354,
      a,
    );
  }
  mark("Motor", root, 0, 0.124, 0.413);
  mark("Rotor sail", rotor, 0, height * 0.58, r);
  for (const side of [-1, 1])
    for (const j of [0, 1]) {
      const path: Point[] = [
        [3.677, -0.353, side * 0.247],
        [2.33, -0.35, side * (0.849 + j * 0.15)],
        [-1.624, -0.357, side * (0.928 + j * 0.35)],
        [-4.048, -0.36, side * (1.203 + j * 0.424)],
      ];
      s.stream(
        root,
        s.light(0x409dbd, 0.677),
        path,
        turns(p.ship, 8),
        16,
        0.028,
        0.021 * j,
      );
    }
  if (p.wind > 0) {
    const [x, y] = state.along;
    const top = height * 0.712 + 0.251;
    for (let i = -1; i <= 1; i++) {
      const a: Point = [-x * 2.639, top + i * 0.353, y * 2.639];
      const b: Point = [-x * 0.427, top + i * 0.353, y * 0.427];
      s.stream(guides, s.water, [a, b], turns(p.wind, 6), 8, 0.033);
      if (!i) s.arrow(guides, s.water, a, b, 0.023);
    }
    mark("Apparent wind", root, -1.836 * x, top, 1.836 * y);
    const factor =
      2.59 / Math.max(15000, Math.abs(state.forward_N), Math.abs(state.side_N));
    const h = 0.27 + height * 0.425;
    const ax = state.forward_N * factor,
      port = -state.side_N * factor;
    s.arrow(guides, s.force, [0, h, 0], [ax, h, 0], 0.043);
    // Place the components head to tail so the cylinder cannot hide the
    // short lateral arrow when the wind is abeam.
    s.arrow(guides, s.field, [ax, h, 0], [ax, h, port], 0.043);
    mark("Forward force", root, ax, h, 0);
    mark("Side force", root, ax, h, port);
  }
  return s.finish(
    {
      eye: [0.463, 0.582, 1],
      focus: [0, height * 0.449, 0],
      detail: [0, height * 0.479, 0.113],
      closeEye: [0.341, 1.486, 1],
    },
    (phase) => {
      rotor.rotation.y = phase * tau * turns(p.spin, 50);
      return (
        "Ahead " +
        (state.forward_N / 1000).toFixed(1) +
        " kN · Side " +
        (state.side_N / 1000).toFixed(1) +
        " kN"
      );
    },
  );
}
