import { assembly, tau, type Point, type Params } from "../assembly";
import { inlineFour } from "../inline";
import { turboCore } from "../turbo";
import {
  turboState,
  turboFrame,
  turboProgress,
} from "../../../sim/workshop/benches/boost-response";
export default function build(p: Params) {
  const s = assembly(),
    { root, mark, steel, al, brass, navy, orange, box } = s;
  const run = turboState(p);
  const engine = inlineFour(s, root);
  engine.body.position.y = -1.026;
  engine.body.scale.setScalar(0.852);
  const y = 1.054,
    x = 1.147;
  const turbo = turboCore(s, y, x);
  const spinTurns = Math.max(2, Math.round(run.final.omega / 1500));
  const progress = (phase: number) => turboProgress(run.flow, phase);
  const charge = s.light(0x60ccff, 0.197);
  const cold: Point[] = [
    [-x, y + 0.46, 0],
    [-x - 0.257, 1.84, 0],
    [-2.242, 1.84, 0],
    [-2.591, 1.477, 0],
    [-2.591, 0.402, 0],
    [-2.514, -0.119, 0],
    [-1.346, -0.119, 0],
  ];
  const hot: Point[] = [
    [1.4, -0.119, 0],
    [2.263, -0.119, 0],
    [2.612, 0.189, 0],
    [2.612, 1.685, 0],
    [2.293, 1.854, 0],
    [1.38, 1.854, 0],
    [x, y + 0.427, 0],
  ];
  const bypass: Point[] = [
    [2.103, -0.119, 0],
    [2.111, 0.392, 0.528],
    [2.192, 0.803, 0.56],
    [2.246, y, 0],
  ];
  const air: Point[] = [
    [-3.466, y, 0],
    [-x - 0.72, y, 0],
    [-x - 0.131, y, 0],
  ];
  const gas: Point[] = [
    [x + 0.131, y, 0],
    [x + 0.72, y, 0],
    [3.466, y, 0],
  ];
  for (const [route, cool] of [
    [cold, true],
    [hot, false],
    [bypass, false],
    [air, true],
    [gas, false],
  ] as const) {
    const radius =
      route === bypass
        ? 0.095
        : route === cold || route === hot
          ? 0.152
          : 0.201;
    s.pipe(
      root,
      route === cold ? charge : s.light(cool ? 0x4eafff : 0xff642e, 0.202),
      radius,
      ...route,
    );
    s.pipe(s.cover, cool ? al : s.copper, radius, ...route);
  }
  const flow = (route: Point[], cool: boolean, n: number) =>
    s.stream(s.guides, cool ? s.water : s.hot, route, progress, n, 0.037);
  flow(air, true, 6);
  flow(gas, false, 6);
  flow(cold, true, 16);
  flow(hot, false, 16);
  const leak = flow(bypass, false, 7);
  for (const sign of [-1, 1]) {
    const z = sign * 0.569;
    s.pipe(
      root,
      sign === 1 ? s.copper : navy,
      0.097,
      [sign * 1.521, -0.119, 0],
      [sign * 1.294, -0.119, z],
      [0, -0.119, z],
      [-sign * 0.964, -0.119, z],
    );
    for (let i = 0; i < 4; i++)
      s.rod(
        root,
        steel,
        0.062,
        [(i - 1.5) * 0.653, -0.119, z],
        [(i - 1.5) * 0.653, -0.119, 0],
      );
  }
  for (let i = 0; i < 11; i++)
    box(
      root,
      i % 2 ? steel : al,
      0.792,
      0.033,
      0.438,
      -2.591,
      0.337 + i * 0.061,
      0,
      0.01,
    );
  for (const a of [0.256, 1.032])
    box(root, navy, 0.823, 0.119, 0.474, -2.591, a, 0, 0.025);
  const throttle = s.joint(root, -1.98, -0.119);
  s.cyl(throttle, brass, 0.157, 0.038, 0, 0, 0, "x");
  s.cyl(throttle, steel, 0.035, 0.456, 0, 0, 0, "z");
  box(throttle, orange, 0.041, 0.309, 0.049, 0, 0.093, 0.238);
  const gate = s.joint(root, 2.116, 0.451, 0.568);
  box(gate, brass, 0.241, 0.056, 0.119);
  s.cyl(gate, steel, 0.033, 0.307, 0, 0, 0, "z");
  mark("Intercooler", root, -2.615, 0.797, 0.26);
  mark("Throttle", throttle, 0, 0.081, 0.236);
  mark("Wastegate", gate, 0, 0.056, 0.161);
  mark("Crankshaft", engine.body, -0.83, -0.61, 0.126);
  return s.finish(
    { eye: [0.512, 0.238, 1], detail: [0.019, 1.073, 0] },
    (phase, closed) => {
      const now = turboFrame(run, phase);
      const command = now.opened ? p.to : p.from;
      throttle.rotation.z = (command * 0.45 * Math.PI) / 100;
      gate.rotation.z =
        now.gate === "closed"
          ? 0
          : now.gate === "open"
            ? Math.PI / 2
            : Math.PI * 0.29;
      leak.visible = now.gate !== "closed";
      charge.opacity =
        0.16 +
        0.375 * Math.min(1, now.boost_Pa / Math.max(1000, p.boost * 1e5));
      turbo.rotation.x = -tau * spinTurns * turboProgress(run.spin, phase);
      engine.update(tau * 12 * phase, closed);
      return (
        command +
        "% · " +
        ((now.omega * 60) / tau / 1000).toFixed(1) +
        " krpm · " +
        (now.boost_Pa / 1e5).toFixed(2) +
        " bar boost"
      );
    },
  );
}
