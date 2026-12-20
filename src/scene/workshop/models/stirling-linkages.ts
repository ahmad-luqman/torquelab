import {
  linkageState,
  rhombic,
  rhombicTop,
  rhombicStroke,
  rhombicReach,
  clearanceShare,
  steps,
  spaces,
} from "../../../sim/workshop/benches/stirling-linkages";
import {
  assembly,
  wrap,
  radians,
  type Params,
  type Point,
  type Assembly,
} from "../assembly";
import { charge, liner, linkRod, piston, crankWeb } from "../pistons";

function exchanger(s: Assembly, path: Point[], at: Point) {
  // Keep the pipe tangent to the matrix through its full length.
  path.splice(path.length - 2, 0, [at[0] - 0.41, at[1], 0], at, [
    at[0] + 0.41,
    at[1],
    0,
  ]);
  s.pipe(s.root, s.copper, 0.064, ...path);
  const g = s.group(s.root, "Regenerator", ...at);
  g.rotation.z = Math.PI / 2;
  s.cyl(g, s.navy, 0.136, 0.684);
  for (let i = -4; i <= 4; i++)
    s.ring(g, i === 0 ? s.brass : s.al, 0.176, 0.121, 0.037, 0, i * 0.071);
  s.mark("Regenerator", g, 0, 0, 0.15);
  const direction = s.arrow(s.guides, s.water, [0, 0, 0], [0, 0, 0], 0.023);
  return (toHot: boolean) => {
    const d = (toHot ? 1 : -1) * 0.306;
    direction.set([at[0] + d, at[1], 0.234], [at[0] - d, at[1], 0.234]);
  };
}

// Alpha has two pistons. Gamma adds the cold volume behind the displacer
// to that above the upright power piston.
function pair(s: Assembly, p: Params) {
  const gamma = p.layout === 2,
    rod = p.rod,
    bore = 0.816,
    top = rod + 0.5,
    crown = 0.3 * bore;
  const { root, cyl, steel, brass, mark } = s;
  const web = crankWeb(s, root, 0, 0, 0.5);
  const coldHead = top + crown + clearanceShare;
  const coldShell = liner(s, root, bore, rod - 0.757, coldHead);
  const cold = piston(s, root, bore);
  const coldGas = charge(s, root, 0.488 * bore);
  const vertical = linkRod(s, root, 0.149, s.teal);
  const hotCylinder = s.group(root, "Expansion cylinder");
  hotCylinder.rotation.z = Math.PI / 2;
  const stem = 0.9,
    body = 1.5,
    reach = gamma ? stem + body : crown;
  const hotHead = top + reach + clearanceShare,
    foot = gamma ? top - 1 + stem - clearanceShare : rod - 0.757;
  const shell = liner(s, hotCylinder, bore, foot, hotHead, 13);
  const hot = gamma ? s.joint(hotCylinder) : piston(s, hotCylinder, bore);
  if (gamma) {
    cyl(hot, s.copper, bore * 0.471, body, 0, stem + body / 2);
    cyl(hot, steel, 0.057, stem + 0.035, 0, stem / 2);
    for (const h of [stem + 0.05, stem + body - 0.05])
      s.ring(hot, brass, bore * 0.484, bore * 0.426, 0.066, 0, h);
  }
  const horizontal = linkRod(s, root, 0.148, s.orange);
  const hotGas = charge(s, hotCylinder, 0.488 * bore);
  const lower = gamma ? charge(s, hotCylinder, 0.488 * bore) : null;
  for (const [g, y, m] of [
    [root, coldHead, s.teal],
    [hotCylinder, hotHead, s.orange],
  ] as const) {
    s.ring(g, m, 0.534, 0.433, 0.241, 0, y - 0.133);
    s.rod(g, s.navy, 0.117, [0, 0.378, -0.418], [0, y - 0.106, -0.515]);
  }
  const topY = coldHead + 0.462;
  const route: Point[] = gamma
    ? [
        [-hotHead + 0.094, 0.374, 0],
        [-hotHead + 0.046, 0.864, 0],
        [-foot + 0.061, 0.864, 0],
        [-foot, 0.438, 0],
      ]
    : [
        [-hotHead - 0.11, 0.058, 0],
        [-hotHead - 0.166, topY - 0.178, 0],
        [-hotHead + 0.064, topY, 0],
        [-0.104, topY, 0],
        [0, coldHead + 0.035, 0],
      ];
  if (gamma)
    s.pipe(
      root,
      s.copper,
      0.064,
      [-foot + 0.061, 0.864, 0],
      [-foot, topY - 0.195, 0],
      [-foot + 0.23, topY, 0],
      [-0.088, topY, 0],
      [0, coldHead + 0.069, 0],
    );
  const flow = exchanger(
    s,
    route,
    gamma ? [-(hotHead + foot) / 2, 0.864, 0] : [-hotHead * 0.505, topY, 0],
  );
  mark("Power piston", cold, 0, 0, bore / 2);
  mark(gamma ? "Displacer" : "Hot piston", hot, 0, gamma ? 1.491 : 0, 0.4);
  mark("Shared crank", root, 0, 0, 0.14);
  const mid: Point = [-0.5 * (hotHead - 0.329), 0.5 * (topY - 0.673), 0];
  return {
    focus: mid,
    detail: [-0.91, 0.65, 0.07] as Point,
    animate: (angle: number, glow: number, toHot: boolean, closed: boolean) => {
      coldShell.visible = shell.visible = closed;
      const theta = Math.PI - angle * radians;
      const sp = spaces(p.layout, angle, { rod, offset: p.offset });
      const x = top - sp.hot,
        y = top - (gamma ? sp.cold - 1 + sp.hot : sp.cold);
      web.rotation.z = theta;
      cold.position.y = y;
      hot.position.y = x;
      horizontal.set(
        [0.5 * Math.cos(theta), 0.5 * Math.sin(theta), 0.017],
        [-x, 0, 0.017],
      );
      vertical.set(
        [0.5 * Math.cos(theta), 0.5 * Math.sin(theta), 0.164],
        [0, y, 0.164],
      );
      hotGas(x + reach, hotHead, 0xff6924, glow);
      coldGas(y + crown, coldHead, 0x3fc6ff, glow);
      lower?.(foot, x + stem, 0x3fc6ff, glow);
      flow(toHot);
    },
  };
}

function beta(s: Assembly, p: Params) {
  const { root, cyl, mark, steel, navy, brass } = s;
  // Use the same yoke lengths, connecting rods and minimum gap as the
  // section drawing. Local Y points towards the heated end, to the left.
  const link = p.rod * 2,
    offset = p.offset,
    stroke = rhombicStroke(link, offset),
    near = rhombicReach(link, offset, -1),
    far = rhombicReach(link, offset, 1);
  const widest =
    offset <= 1 ? link : Math.sqrt(link * link - (offset - 1) ** 2);
  const u = 6.64 / (far - near + 2 * stroke + 2 * widest + 1.96 * stroke),
    gap = clearanceShare * stroke * u;
  const length = 1.8 * stroke * u,
    skirt = 0.8 * stroke * u,
    stem = 2 * stroke * u,
    extension = stem + 2 * widest * u + gap;
  const head = -near * u + extension + length + gap,
    foot = near * u + stem - skirt - 0.05 * stroke * u;
  const g = s.group(root, "Rhombic drive", 0, 0, 0);
  g.rotation.z = Math.PI / 2;
  const bore = 2.3 * u,
    apart = (0.8 + offset) * u,
    half = 0.8 * u;
  const shell = liner(s, g, bore, foot, head, 14);
  const hot = charge(s, g, bore * 0.486),
    cold = charge(s, g, bore * 0.486);
  const a = s.joint(g),
    b = s.joint(g);
  for (const [group, len, body, mat] of [
    [a, stem, skirt, steel],
    [b, extension, length, s.copper],
  ] as const) {
    s.box(group, mat, half * 2 + 0.166, 0.118, 0.126, 0, 0, 0.041, 0.025);
    cyl(group, mat, group === a ? 0.099 : 0.044, len, 0, len * 0.5);
    const mid = group === a ? len - body * 0.5 : len + body * 0.5;
    cyl(group, mat, bore * 0.482, body, 0, mid);
    for (const y of [mid - body * 0.406, mid + body * 0.406])
      s.ring(group, brass, bore * 0.491, bore * 0.44, 0.042, 0, y);
    mark(group === a ? "Power piston" : "Displacer", group, 0, mid, bore * 0.5);
  }
  const cranks = [1, -1].map((side) => {
    const drive = s.joint(g, side * apart);
    const gear = s.gear(drive, apart * 0.967, 0.122, 0, 0, -0.237, 28, navy);
    gear.rotation.y = -Math.PI / 2;
    if (side < 0) gear.rotateX(Math.PI / 28);
    s.box(drive, s.orange, u + 0.166, 0.143, 0.147, 0.5 * u, 0, -0.077, 0.032);
    cyl(drive, brass, 0.093, 0.312, u, 0, 0.003, "z");
    cyl(drive, steel, 0.104, 0.543, 0, 0, -0.162, "z");
    if (side === 1) mark("Geared cranks", drive, 0, 0, 0);
    return {
      side,
      drive,
      high: linkRod(s, g, 0.107),
      low: linkRod(s, g, 0.11, s.teal),
    };
  });
  const h = bore * 0.5 + 0.36;
  const flow = exchanger(
    s,
    [
      [-head + 0.126, bore / 2, 0],
      [-head + 0.26, h, 0],
      [-foot - 0.258, h, 0],
      [-foot - 0.154, bore / 2, 0],
    ],
    [-(head + foot) / 2, h, 0],
  );
  s.rod(g, navy, 0.097, [0, -far * u, -0.443], [0, head - 0.05, -0.473]);
  mark("Displacer yoke", b, 0, 0, 0.121);
  return {
    focus: [(far * u - head) / 2, 0, 0] as Point,
    detail: [0, 0, 0.029] as Point,
    animate: (angle: number, glow: number, toHot: boolean, closed: boolean) => {
      shell.visible = closed;
      const t = angle + rhombicTop(link, offset),
        now = rhombic(t, link, offset);
      a.position.y = now.piston * u;
      b.position.y = now.displacer * u;
      for (const { side, drive, high, low } of cranks) {
        drive.rotation.z = side > 0 ? t * radians : Math.PI - t * radians;
        const x = side * (apart + u * Math.cos(t * radians)),
          y = u * Math.sin(t * radians);
        high.set([x, y, 0.061], [side * half, a.position.y, 0.061]);
        low.set([x, y, 0.156], [side * half, b.position.y, 0.156]);
      }
      cold(a.position.y + stem, b.position.y + extension, 0x37bafe, glow);
      hot(b.position.y + extension + length, head, 0xff6129, glow);
      flow(toHot);
    },
  };
}

export default function build(p: Params) {
  const s = assembly(),
    layout = p.layout,
    cycle = linkageState(p).cycles[layout];
  const machine = layout === 1 ? beta(s, p) : pair(s, p);
  return s.finish(
    {
      eye: [0.286, 0.339, 1],
      focus: machine.focus,
      detail: machine.detail,
      toggle: ["Assemble", "Cutaway"],
    },
    (phase, closed) => {
      const angle = wrap(phase + 0.67) * 360,
        i = Math.round((angle * steps) / 360) % steps;
      const pressure = cycle.pressure[i],
        glow =
          0.25 +
          (0.5 * (pressure - cycle.low)) /
            Math.max(1e-9, cycle.high - cycle.low);
      machine.animate(
        angle,
        glow,
        cycle.hotMass[(i + 1) % steps] > cycle.hotMass[i],
        closed,
      );
      return (
        ["Alpha", "Beta", "Gamma"][layout] +
        " · " +
        (pressure / 1e5).toFixed(2) +
        " bar"
      );
    },
  );
}
