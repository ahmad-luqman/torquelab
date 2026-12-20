import {
  compressionState,
  pose,
  bore_m,
} from "../../../sim/workshop/benches/variable-compression";
import { assembly, tau, turns, type Params, type Point } from "../assembly";
import { charge, crankWeb, liner, linkRod, piston, rocker } from "../pistons";

export default function build(p: Params) {
  const s = assembly(),
    { root, steel, brass, cyl, ring, mark } = s;
  const { l, alpha, now, ends } = compressionState(p);
  const u = 16,
    bore = bore_m * u,
    crown = bore * 0.3,
    head = l.head_m * u + crown,
    offset = l.offset_m * u;
  const g = s.group(root, "Engine");
  g.rotation.z = -Math.PI / 2;
  const to = ([x, y]: readonly number[], z = 0): Point => [x * u, y * u, z];
  const cylinder = s.group(g, "Cylinder", offset);
  const shell = liner(
    s,
    cylinder,
    bore,
    now.bottom.height_m * u - 0.3 * bore,
    head,
    10,
  );
  const slug = piston(s, cylinder, bore);
  const gas = charge(s, cylinder, bore * 0.485);
  const web = crankWeb(s, g, 0, 0, l.crank_m * u, -0.09);
  const [sx, sy] = to(l.shaft_m),
    base = pose(l, alpha, 0);
  const pivot = s.group(g, "Control shaft", sx, sy);
  cyl(pivot, s.navy, 0.463, 0.38, 0, 0, -0.325, "z");
  ring(pivot, steel, 0.447, 0.309, 0.166, 0, 0, -0.082, "z");
  s.bolts(pivot, 0.387, 8, 0.006, 0.035);
  cyl(pivot, brass, 0.296, 0.166, 0, 0, 0.006, "z");
  const foot = to(base.foot);
  cyl(g, steel, 0.144, 0.235, foot[0], foot[1], 0.099, "z");
  const lower = rocker(s, g, to(base.pin), to(base.hang), to(base.joint));
  const upper = linkRod(s, g, 0.189),
    control = linkRod(s, g, 0.164, s.teal);
  mark("Control shaft", pivot, 0, 0, 0.16);
  mark("Lower link", lower.part, 0, 0, 0.1);
  mark("Upper link", upper.body, 0, 1, 0.083);
  mark("Control link", control.body, 0, 0.8, 0.07);
  mark("Piston", slug, 0, 0, 0.64);
  for (const key of ["top", "bottom"] as const) {
    const a = ends[0][key].height_m * u + crown,
      b = ends[1][key].height_m * u + crown;
    s.box(
      cylinder,
      s.light(0x5ee8b3, 0.49),
      bore * 0.94,
      Math.max(0.004, Math.abs(b - a)),
      0.012,
      0,
      (a + b) / 2,
      0.664,
      0,
    );
    for (const y of [a, b])
      s.box(cylinder, s.field, bore, 0.011, 0.012, 0, y, 0.673, 0);
    s.box(
      cylinder,
      s.force,
      bore * 0.98,
      0.017,
      0.018,
      0,
      now[key].height_m * u + crown,
      0.692,
      0,
    );
    mark(
      key === "top" ? "Top travel" : "Bottom travel",
      cylinder,
      -bore * 0.47,
      (a + b) / 2,
      0.67,
    );
  }
  s.box(
    g,
    s.navy,
    0.21,
    sy * -1 + 3.14,
    0.3,
    0.078,
    (sy + 2.68) / 2,
    -0.768,
    0.058,
  );
  for (const y of [sy, 0, 2.55]) {
    s.box(g, steel, 2.34, 0.2, 0.33, -0.013, y, -0.76, 0.033);
    for (const x of [-1.1, 1.1])
      cyl(g, s.iron, 0.081, 0.19, x, y, -0.576, "z", 6);
  }
  return s.finish(
    {
      focus: [1.06, 0.215, 0],
      eye: [0.29, 0.38, 1],
      detail: [0.03, 0.1, 0.08],
      toggle: ["Assemble", "Cutaway"],
    },
    (phase, closed) => {
      shell.visible = closed;
      const theta = tau * phase * turns(p.speed, 1500),
        j = pose(l, alpha, theta);
      web.rotation.z = theta + Math.PI / 2;
      lower.set(to(j.pin), to(j.hang));
      upper.set(to(j.joint, 0.165), to(j.piston, 0.165));
      control.set(to(j.hang, 0.165), to(j.foot, 0.165));
      slug.position.y = j.height_m * u;
      gas(
        slug.position.y + crown,
        head,
        Math.cos(theta - now.top.angle) > 0.94 ? 0xff9726 : 0x44baf6,
      );
      return (
        now.ratio.toFixed(2) +
        ":1 · TDC shift " +
        ((now.top.height_m - ends[0].top.height_m) * 1000).toFixed(2) +
        " mm"
      );
    },
  );
}
