import {
  count,
  pose,
  radialState,
  firingAngle,
} from "../../../sim/workshop/benches/radial-engine";
import { assembly, tau, polar, turns, wrap, type Params } from "../assembly";
import { charge, liner, piston, linkRod } from "../pistons";

export default function build(p: Params) {
  const s = assembly(),
    { root, steel, black, brass, orange, navy, al, cyl, ring, mark } = s;
  const { e, head_m } = radialState(p),
    u = 2.36 / head_m;
  const bore = p.bore * 0.001 * u,
    crown = bore * 0.3;
  const head = head_m * u + crown,
    foot = Math.max(
      (e.rod_m - e.throw_m) * u - 0.25 * bore,
      (bore / 2 + 0.04) / Math.tan(Math.PI / count),
    );
  const web = e.throw_m * u,
    k = e.knuckle_m * u;
  cyl(root, navy, foot + 0.11, 0.31, 0, 0, -0.35, "z");
  ring(root, steel, foot + 0.08, foot - 0.045, 0.36, 0, 0, -0.14, "z");
  s.bolts(root, foot + 0.012, 15, 0.066, 0.036);
  cyl(root, steel, 0.18, 1.4, 0, 0, -0.78, "z");
  const crank = s.joint(root, 0, 0, -0.11);
  s.box(crank, s.iron, 0.32, web * 2, 0.18, 0, 0, 0, 0.07);
  ring(crank, brass, web + 0.19, web * 0.35, 0.14, 0, 0, 0, "z", 1.82, -0.91);
  const hub = s.joint();
  cyl(hub, orange, k + 0.119, 0.14, 0, 0, 0.08, "z");
  ring(hub, brass, k + 0.125, k + 0.07, 0.167, 0, 0, 0.08, "z");
  cyl(hub, steel, 0.116, 0.38, 0, 0, 0.13, "z");
  mark("Crank pin", hub, 0, 0, 0.32);
  const cylinders = Array.from({ length: count }, (_, i) => {
    const axis = (i * tau) / count;
    const g = s.group(root, "Cylinder " + (i + 1));
    g.rotation.z = axis;
    const shell = liner(s, g, bore, foot, head, 11);
    const body = piston(s, g, bore);
    const gas = charge(s, g, bore * 0.486);
    const rod = linkRod(s, root, i === 0 ? 0.16 : 0.115, i === 0 ? orange : al);
    if (i === 0) {
      mark("Master rod", rod.body, 0, 0.64, 0.06);
      mark("Master piston", body, 0, 0, bore * 0.52);
    }
    if (i === 1) mark("Knuckle pin", rod.eyes[0], 0, 0, 0.07);
    if (i === 4) mark("Link rod", rod.body, 0, 0.62, 0.07);
    const r = bore / 2;
    for (const sign of [-1, 1]) {
      s.box(
        g,
        black,
        0.69 * r,
        0.24 * r,
        0.88 * r,
        sign * 0.58 * r,
        head + 0.45 * r,
        0,
        0.045,
      );
      s.pipe(
        g,
        s.copper,
        0.04,
        [sign * r * 0.79, head + 0.17 * r, -0.18],
        [sign * r * 1.39, head, -0.23],
        [sign * r * 1.42, head - 0.35, -0.32],
        [sign * r * 0.84, foot * 1.15, -0.58],
      );
    }
    cyl(g, brass, 0.095, 0.13, 0, head + r * 0.47, 0, "y", 6);
    cyl(g, s.cream, 0.052, 0.24, 0, head + r * 0.53);
    return { axis, body, shell, gas, rod };
  });
  cyl(s.cover, navy, foot + 0.06, 0.25, 0, 0, 0.48, "z");
  cyl(s.cover, al, foot * 0.68, 0.28, 0, 0, 0.65, "z");
  s.bolts(s.cover, foot * 0.81, 10, 0.608);
  ring(s.cover, brass, 0.38, 0.21, 0.13, 0, 0, 0.83, "z");
  cyl(s.cover, steel, 0.21, 0.6, 0, 0, 0.97, "z");
  return s.finish(
    {
      eye: [0.245, 0.21, 1],
      focus: [0, 0.15, 0],
      closeEye: [0.05, 0.04, 1],
      detail: [0, 0.26, 0.09],
    },
    (phase, closed) => {
      const theta = 2 * tau * turns(p.speed, 1500) * phase;
      const state = pose(e, theta);
      crank.rotation.z = theta;
      hub.position.set(state.pin[0] * u, state.pin[1] * u, 0);
      let recent = 0,
        minimum = 1;
      cylinders.forEach(({ axis, body, shell, gas, rod }, i) => {
        const radius = u * state.radius_m[i];
        const cycle = wrap((theta - firingAngle(i)) / (2 * tau));
        if (cycle < minimum) {
          recent = i;
          minimum = cycle;
        }
        const stage = Math.floor(4 * cycle);
        shell.visible = closed;
        body.position.y = radius;
        gas(
          radius + crown,
          head,
          [0xff6d27, 0x9198a4, 0x30b6ff, 0xffbf67][stage],
          stage === 0 ? 0.76 : 0.34,
        );
        const [x, y] = state.knuckles[i];
        rod.set(
          [x * u, y * u, 0.196],
          polar(radius, axis + Math.PI / 2, 0.196),
        );
      });
      return "Cylinder " + (recent + 1) + " fired · Order 1–3–5–2–4";
    },
  );
}
