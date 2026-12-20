import { assembly, type Params, type Point } from "../assembly";
import {
  diagram,
  cylinderSetup,
  cylinderSample,
} from "../../../sim/workshop/benches/clearance-volume";
import { cycleTrace } from "../scene";

export default function build(p: Params) {
  const setup = cylinderSetup(p),
    d = diagram(setup);
  const s = assembly(),
    { root, mark, cyl, ring, steel, al, brass, navy, iron } = s;
  const stroke = 2.537,
    gap = stroke * setup.clearance,
    tdc = -1.731,
    head = tdc - gap,
    end = tdc + stroke + 0.579;
  const R = 0.878 * Math.sqrt(p.swept / 28);
  for (const [part, start] of [
    [root, Math.PI / 2],
    [s.cover, -Math.PI / 2],
  ] as const) {
    ring(
      part,
      steel,
      R + 0.121,
      R,
      end - head,
      (end + head) / 2,
      0,
      0,
      "x",
      Math.PI,
      start,
    );
    ring(
      part,
      navy,
      R + 0.197,
      R + 0.107,
      end - head - 0.167,
      (end + head) / 2,
      0,
      0,
      "x",
      Math.PI,
      start,
    );
    for (const x of [tdc, tdc + stroke])
      ring(part, brass, R + 0.207, R, 0.029, x, 0, 0, "x", Math.PI, start);
  }
  for (const x of [head - 0.097, end + 0.097]) {
    cyl(root, navy, R + 0.287, 0.194, x, 0, 0, "x");
    cyl(root, al, R + 0.243, 0.062, x, 0, 0, "x");
    s.repeat(12, (a) =>
      cyl(
        root,
        steel,
        0.041,
        0.266,
        x,
        (R + 0.178) * Math.sin(a),
        (R + 0.178) * Math.cos(a),
        "x",
        6,
      ),
    );
  }
  cyl(root, brass, 0.247, 0.433, end + 0.271, 0, 0, "x");
  const slug = s.joint();
  cyl(slug, al, R * 0.977, 0.349, 0.175, 0, 0, "x");
  cyl(slug, steel, 0.115, 3.677, 2.011, 0, 0, "x");
  cyl(slug, iron, 0.169, 0.292, 3.777, 0, 0, "x");
  for (const x of [0.057, 0.108, 0.248, 0.304])
    ring(slug, iron, R, R * 0.929, 0.033, x, 0, 0, "x");
  const cushion = s.light(0xffac31, 0.789);
  if (gap > 0) {
    cyl(
      root,
      cushion,
      R * 0.995,
      gap * 0.998,
      head + gap / 2,
      0,
      0,
      "x",
      56,
      0,
    );
    mark("Clearance", root, head + gap / 2, 0.145, R);
  }
  const steam = s.light(0x63ceff, 0.352);
  const space = s.movingPart(
    cyl(root, steam, R * 0.996, 1, 0, 0, 0, "x", 48, 0),
  );
  const valves = [-1, 1].map((sign) => {
    const x = head - 0.374,
      dy = sign * (R + 0.662);
    const path: Point[] = [
      [head + 0.031, sign * R * 0.438, 0],
      [x, sign * R * 0.438, 0],
      [x, dy, 0],
      [x - 0.313, dy, 0],
      [x - 1.055, dy, 0],
    ];
    s.pipe(root, sign === 1 ? s.copper : steel, 0.143, ...path);
    ring(root, brass, 0.207, 0.134, 0.092, x - 0.893, dy, 0, "x");
    const route = path.map(([x, y]): Point => [x, y, 0.17]);
    const ink = sign === 1 ? s.force : s.water;
    const flow = s.stream(s.guides, ink, route, sign === 1 ? -6 : 6, 7, 0.032);
    const returned =
      sign === 1 ? s.stream(s.guides, s.hot, route, 6, 7, 0.032) : null;
    const poppet = s.joint(root, x, sign * R * 0.832, 0);
    cyl(poppet, brass, 0.189, 0.112);
    cyl(poppet, steel, 0.055, 0.448);
    mark(sign === 1 ? "Admission valve" : "Exhaust valve", poppet, 0, 0, 0.203);
    return (event: string) => {
      flow.visible = event === (sign === 1 ? "admission" : "exhaust");
      if (returned) returned.visible = event === "back to the chest";
      poppet.position.y =
        sign * (R * 0.832 + (flow.visible || returned?.visible ? 0.17 : 0));
    };
  });
  mark("Piston", slug, 0.183, 0.161, R * 0.934);
  mark("Piston rod", slug, 3.221, 0.112, 0);
  mark("Cylinder head", root, head - 0.14, 0.032, R + 0.157);
  const sample = (phase: number) => cylinderSample(setup, d, phase);
  const points = Array.from({ length: 361 }, (_, i): [number, number] => [
    i / 360,
    sample(i / 360).pressure,
  ]);
  return s.finish(
    {
      eye: [0.311, 0.233, 1],
      focus: [0.501, 0, 0],
      detail: [tdc, 0.152, 0],
      trace: cycleTrace("Pressure", points, (t) => sample(t).pressure),
    },
    (phase) => {
      const { pressure, event, travel } = sample(phase);
      const dx = travel * stroke;
      slug.position.x = tdc + dx;
      space.visible = dx > 0.0001;
      space.position.x = tdc + dx / 2;
      space.scale.y = Math.max(0.0001, dx);
      const trapped = event === "compression" || event === "back to the chest";
      steam.color.setHex(trapped ? 0xff7436 : 0x48b6f8);
      steam.opacity = 0.216 + (0.56 * pressure) / setup.supply_Pa;
      cushion.color.setHex(trapped ? 0xff8937 : 0xffc142);
      valves.forEach((set) => set(event));
      return (
        event +
        " · " +
        (pressure / 1e5).toFixed(2) +
        " bar · " +
        (d.clear * 1e3).toFixed(2) +
        " L gap"
      );
    },
  );
}
