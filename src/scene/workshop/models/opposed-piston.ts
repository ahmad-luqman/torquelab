import { position } from "../../../sim/thermal";
import {
  opposedState,
  gasColumn,
} from "../../../sim/workshop/benches/opposed-piston";
import { assembly, radians, wrap, type Params } from "../assembly";
import { charge, crankWeb, linkRod, piston } from "../pistons";

export default function build(p: Params) {
  const s = assembly(),
    {
      root,
      cover,
      guides,
      navy,
      al,
      brass,
      steel,
      orange,
      teal,
      cyl,
      ring,
      mark,
    } = s;
  const state = opposedState(p),
    gap = 1 / (p.ratio - 1),
    bore = 0.88,
    r = bore / 2,
    offset = 0.3 * bore,
    centre = gap + offset + p.rod + 0.5;
  const chamber = s.group(root, "Gas column");
  chamber.rotation.z = -Math.PI / 2;
  const burnt = charge(s, chamber, r * 0.976),
    fresh = charge(s, chamber, r * 0.976);
  s.box(root, navy, 2 * centre, 0.27, 0.8, 0, -0.72, -0.42, 0.045);
  for (const side of [-1, 1]) {
    s.box(root, steel, 1.05, 0.09, 1.15, side * centre, -0.87, -0.38, 0.03);
    s.rod(
      root,
      s.iron,
      0.102,
      [side * 1.3, -0.38, -0.4],
      [side * 2, -0.72, -0.4],
    );
  }
  const sides = [-1, 1].map((side) => {
    const exhaust = side < 0,
      ink = exhaust ? orange : teal,
      height = (exhaust ? p.exhaust : p.intake) / 100,
      port = side * (gap + 1 - height / 2),
      x = side * centre;
    const web = crankWeb(s, root, x, 0, 0.5);
    const body = piston(s, root, bore);
    body.rotation.z = (side * Math.PI) / 2;
    const rod = linkRod(s, root, 0.176);
    for (const [g, start] of [
      [root, Math.PI / 2],
      [cover, -Math.PI / 2],
    ] as const) {
      const wall = (a: number, b: number) =>
        ring(
          g,
          navy,
          r + 0.08,
          r,
          b - a,
          (side * (a + b)) / 2,
          0,
          0,
          "x",
          Math.PI,
          start,
        );
      wall(0, gap + 1 - height);
      wall(gap + 1, gap + 1.49);
      for (const at of [gap + 1 - height - 0.035, gap + 1.035, gap + 1.48])
        ring(
          g,
          steel,
          r + 0.154,
          r,
          0.065,
          side * at,
          0,
          0,
          "x",
          Math.PI,
          start,
        );
      for (let i = 0; i < 6; i++)
        ring(
          g,
          al,
          r + 0.143,
          r + 0.074,
          0.037,
          side * (0.09 + i * 0.113),
          0,
          0,
          "x",
          Math.PI,
          start,
        );
      for (let i = 0; i < 6; i++)
        ring(
          g,
          ink,
          r + 0.094,
          r,
          height,
          port,
          0,
          0,
          "x",
          0.205,
          start + 0.15 + (i * Math.PI) / 6,
        );
      ring(
        g,
        ink,
        r + 0.21,
        r + 0.15,
        height + 0.16,
        port,
        0,
        0,
        "x",
        Math.PI,
        start,
      );
    }
    ring(
      root,
      ink,
      0.159,
      0.096,
      0.45,
      port,
      0.775,
      0,
      "y",
      Math.PI,
      Math.PI / 2,
    );
    ring(
      cover,
      ink,
      0.159,
      0.096,
      0.45,
      port,
      0.775,
      0,
      "y",
      Math.PI,
      -Math.PI / 2,
    );
    ring(root, al, 0.207, 0.096, 0.063, port, 1, 0);
    const flow = s.joint(guides);
    s.stream(
      flow,
      exhaust ? s.hot : s.water,
      [
        [port, 1.37, 0],
        [port, 0.34, 0],
        [port * 0.59, 0.03, 0.08],
      ],
      exhaust ? -3 : 3,
      9,
      0.034,
    );
    mark(exhaust ? "Exhaust ports" : "Intake ports", root, port, 0.65, 0);
    mark(exhaust ? "Exhaust crank" : "Intake crank", root, x, 0, 0.1);
    mark(exhaust ? "Exhaust piston" : "Intake piston", body, 0, 0.025, r);
    cyl(cover, navy, 0.76, 0.18, x, 0, 0.27, "z");
    cyl(cover, steel, 0.18, 0.48, x, 0, 0.48, "z");
    return (angle: number) => {
      const a = angle + (exhaust ? p.lead : 0),
        t = a * radians + (exhaust ? 0 : Math.PI);
      web.rotation.z = t;
      const travel = position(a, 1, p.rod),
        crown = side * (travel + gap);
      body.position.x = crown + side * offset;
      rod.set(
        [x + 0.5 * Math.cos(t), 0.5 * Math.sin(t), 0],
        [body.position.x, 0, 0],
      );
      const open = travel > 1 - height;
      flow.visible = open;
      return { crown, open };
    };
  });
  cyl(root, brass, 0.109, 0.375, 0, 0.674, 0, "y", 6);
  cyl(root, steel, 0.063, 0.12, 0, 0.917);
  mark("Injector", root, 0, 0.914);
  return s.finish(
    {
      eye: [0.21, 0.36, 1],
      focus: [0, 0.09, -0.06],
      detail: [0, 0.14, 0.08],
      zoom: 0.46,
    },
    (phase) => {
      const angle = 360 * wrap(phase + 0.47),
        left = sides[0](angle),
        right = sides[1](angle);
      const gas = gasColumn(state.s, state.t, angle),
        front = right.crown - (right.crown - left.crown) * gas.fresh;
      burnt(left.crown, front, gas.at < 12 ? 0xffcb44 : 0xff6724, gas.dense);
      fresh(front, right.crown, 0x37c5ff, gas.dense);
      return (
        angle.toFixed(0) +
        "° · " +
        (left.open
          ? right.open
            ? "Both ports open"
            : "Exhaust open"
          : right.open
            ? "Intake open"
            : "Both ports closed")
      );
    },
  );
}
