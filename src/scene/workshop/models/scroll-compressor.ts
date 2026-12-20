import {
  scrollState,
  scrollGamma,
  orbitCentre,
  orbitRadius,
  wallPoint,
  sealedTravel,
  pocketOutline,
  pocketVolume,
} from "../../../sim/workshop/benches/scroll-compressor";
import { assembly, tau, turns, wrap, type Params } from "../assembly";
import { surface } from "../surface";

export default function build(p: Params) {
  const a = assembly(),
    { root, cyl, ring, mark, steel, navy, brass, orange } = a;
  const { s, d, wall, out } = scrollState(p);
  const u = 2.01 / (Math.hypot(...wallPoint(s, s.end, 1)) + orbitRadius(s));
  const h = u * s.height_m,
    front = h / 2;
  const travel = sealedTravel(s),
    life = Math.floor(travel / tau + 1e-9) + 1;
  const orbit = a.joint();
  cyl(root, navy, 2.37, 0.35, 0, 0, -front - 0.43, "z");
  ring(root, steel, 2.38, 2.16, 0.12, 0, 0, -front - 0.24, "z");
  cyl(orbit, a.iron, 2.055, 0.21, 0, 0, -front - 0.115, "z");
  ring(root, navy, 2.33, 2.195, h + 0.26, 0, 0, -0.12, "z");
  ring(root, steel, 2.34, 2.147, 0.067, 0, 0, front, "z");
  a.bolts(root, 2.24, 18, front + 0.041, 0.053);
  const path = wall.map(([x, y]): [number, number] => [x * u, y * u]);
  a.plate(root, steel, path, h, 0, 0.001);
  const moving = a.plate(orbit, orange, path, h, 0, 0.001);
  moving.rotation.z = Math.PI;
  const pos = wallPoint(s, s.end - 0.19, 1);
  mark("Fixed scroll", root, u * pos[0], u * pos[1], front);
  mark("Orbiting scroll", orbit, -u * pos[0], -u * pos[1], front);
  const port = ring(root, brass, 0.146, 0.092, 0.14, 0, 0, front + 0.07, "z");
  mark("Outlet", port);
  cyl(a.cover, navy, 2.139, 0.145, 0, 0, front + 0.082, "z");
  ring(a.cover, brass, 0.31, 0.186, 0.66, 0, 0, front + 0.47, "z");
  for (let i = 1; i < 6; i++)
    ring(
      a.cover,
      steel,
      i * 0.31 + 0.32,
      i * 0.31 + 0.28,
      0.047,
      0,
      0,
      front + 0.17,
      "z",
    );
  const tag = a.joint();
  mark("Air pocket", tag);
  const segments = 96;
  const chambers = Array.from({ length: 2 * life }, (_, i) => {
    const grid = surface(segments, 4, true);
    const mat = a.light(0x39c2ff, 0.4);
    const mesh = a.mesh(root, grid.geometry, mat);
    return { grid, mat, mesh, twin: i % 2 === 1, turn: Math.floor(i / 2) };
  });
  const cool = a.light(0x2aaeff).color;
  return a.finish(
    { eye: [0.26, 0.27, 1], detail: [0, 0, front], closeEye: [0.05, 0.05, 1] },
    (phase) => {
      const theta = wrap(phase * turns(p.speed, 2000)) * life * tau;
      const local = theta % tau;
      const [ox, oy] = orbitCentre(s, theta);
      orbit.position.set(ox * u, oy * u, 0);
      tag.position.set(0, 0, front);
      for (const { grid, mat, mesh, twin, turn } of chambers) {
        const age = local + turn * tau;
        mesh.visible = age <= travel;
        if (!mesh.visible) continue;
        const traced = !twin && Math.abs(age - theta) < 1e-8;
        const ratio = out.sealed_m3 / pocketVolume(s, age);
        mat.color.copy(cool).lerp(a.force.color, (ratio - 1) / (out.ratio - 1));
        if (traced) mat.color.setHex(0xffc52c);
        mat.opacity = traced ? 0.89 : 0.31;
        const outline = pocketOutline(s, local, s.end - age, twin, segments);
        // Connect the two contact arcs in opposite directions, then take
        // this ribbon around the four walls of the sealed volume.
        grid.set((_, __, i, j) => {
          const [x, y] =
            outline[j === 1 || j === 2 ? outline.length - 1 - i : i];
          return [
            x * u,
            y * u,
            j === 0 || j === 1 || j === 4 ? front - 0.002 : -front + 0.002,
          ];
        }, false);
        if (traced) {
          const [x, y] = outline[segments / 2],
            [xx, yy] = outline[outline.length - 1 - segments / 2];
          tag.position.set(((x + xx) * u) / 2, ((y + yy) * u) / 2, front);
        }
      }
      if (theta > travel)
        return "Discharging · " + p.line.toFixed(1) + " bar abs";
      const volume = pocketVolume(s, theta);
      return (
        (volume * 1e6).toFixed(1) +
        " cm³ · " +
        ((d.inlet_Pa * (out.sealed_m3 / volume) ** scrollGamma) / 1e5).toFixed(
          2,
        ) +
        " bar abs"
      );
    },
  );
}
