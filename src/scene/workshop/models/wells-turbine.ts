import {
  wellsRotor,
  wellsSetup,
  axialAt,
  wellsBlade,
} from "../../../sim/workshop/benches/wells-turbine";
import { assembly, tau, T, type Params } from "../assembly";
import { foil, polarY } from "../hydro";
import { surface } from "../surface";
export default function build(p: Params) {
  const s = assembly(),
    { root, cover, guides, navy, steel, brass, ring, cyl, mark } = s;
  const setup = wellsSetup(p),
    R = wellsRotor.tip_m * 1.414,
    h = wellsRotor.hub_m * 1.414;
  const peak = axialAt(setup, 0);
  const rotor = s.joint(root, 0, 1.344, 0),
    count = 8;
  const section = foil(
    h * 0.96,
    R,
    (tau * (R + h) * 0.5 * p.solidity) / count,
    0,
  );
  const blades = new T.MeshStandardMaterial({
    color: 0xff6c23,
    metalness: 0.34,
    roughness: 0.23,
  });
  s.repeat(count, (a, i) => {
    const vane = s.mesh(rotor, section, blades);
    vane.rotation.y = a;
    if (!i) mark("Symmetric blade", vane, R * 0.871);
  });
  cyl(rotor, steel, h, 0.317);
  ring(rotor, brass, h * 0.849, 0.124, 0.048, 0, 0.17);
  cyl(rotor, navy, 0.163, 0.689, 0, 0.046);
  cyl(rotor, steel, 0.097, 0.814, 0, 0.079);
  s.box(rotor, s.orange, 0.244, 0.041, 0.048, 0, 0.209, 0.164);
  const chamber = 1.353 + Math.sqrt(p.ratio) * 0.055;
  for (const [g, start] of [
    [root, Math.PI / 2],
    [cover, -Math.PI / 2],
  ] as const) {
    ring(g, navy, R + 0.095, R + 0.02, 1.446, 0, 1.238, 0, "y", Math.PI, start);
    ring(
      g,
      steel,
      chamber + 0.057,
      R + 0.013,
      0.127,
      0,
      0.446,
      0,
      "y",
      Math.PI,
      start,
    );
    ring(
      g,
      navy,
      chamber + 0.055,
      chamber,
      2.447,
      0,
      -0.839,
      0,
      "y",
      Math.PI,
      start,
    );
  }
  for (const y of [1.98, 0.566])
    ring(root, brass, R + 0.165, R + 0.031, 0.096, 0, y);
  for (const y of [-2.069, 0.401])
    ring(root, steel, chamber + 0.084, chamber - 0.049, 0.099, 0, y);
  s.repeat(3, (a) =>
    s.rod(root, steel, 0.039, [0, 1.744, 0], polarY(R + 0.077, a, 1.979)),
  );
  cyl(root, navy, chamber + 0.046, 0.12, 0, -2.182);
  const water = s.movingPart(
    cyl(root, s.light(0x229ae7, 0.671), chamber - 0.008, 1),
  );
  const sea = surface(36, 3, true);
  const blue = s.paint(0x1481b5);
  blue.side = T.DoubleSide;
  s.movingPart(s.mesh(root, sea.geometry, blue));
  const end = surface(1, 1, true);
  s.movingPart(s.mesh(root, end.geometry, blue));
  s.box(root, navy, 1.964, 0.111, 2.286, -chamber - 0.307, -2.184, 0, 0.042);
  mark("Water column", root, 0, -1.141, chamber * 0.513);
  mark("Air chamber", root, -chamber * 0.871, 0.23, 0.127);
  mark("Duct", root, 0, 1.976, R);
  const arrows = [-1, 1].map((side) => {
    const arrow = s.arrow(guides, s.field, [0, 0, 0], [0, 0, 0], 0.039);
    const dots = s.stream(
      guides,
      s.field,
      [
        [side * 0.64, -0.144, 0.314],
        [side * 0.63, 0.674, 0.308],
        [side * 0.667, 1.35, 0.288],
        [side * 0.708, 2.21, 0.264],
      ],
      (phase) => Math.sin(phase * tau) * p.ratio * p.swing * 0.071,
      8,
      0.029,
    );
    dots.visible = p.swing > 0;
    return { arrow, side };
  });
  return s.finish(
    {
      eye: [0.462, 0.583, 1],
      focus: [-0.419, -0.037, 0.056],
      detail: [0, 1.23, 0.111],
      closeEye: [0.363, 0.892, 1],
      zoom: 0.493,
    },
    (phase) => {
      const angle = tau * phase,
        axial = axialAt(setup, phase),
        now = wellsBlade(setup, axial);
      const level = -0.931 + 0.326 * p.swing * Math.sin(angle);
      const height = level + 2.124;
      water.position.y = -2.124 + 0.5 * height;
      water.scale.y = height;
      const heightAt = (u: number) =>
        -0.941 + 0.179 * p.swing * Math.sin(angle + 4.4 * (1 - u) - 0.47);
      sea.set((u, _v, _i, j) => [
        -chamber - 1.185 + 1.722 * u,
        j === 0 || j === 3 ? -2.135 : heightAt(u),
        j < 2 ? -1.1 : 1.1,
      ]);
      end.set((u, v) => [
        -chamber - 1.185,
        v === 0 ? -2.135 : heightAt(0),
        2.2 * (u - 0.5),
      ]);
      rotor.rotation.y = (angle * Math.round(p.speed / 100)) / count;
      blades.color.setHex(now.stalled ? 0xee2c24 : 0xff6c23);
      const strength = peak > 0 ? axial / peak : 0;
      for (const { arrow, side } of arrows) {
        const z = R + 0.247,
          x = 0.399 * side;
        arrow.set(
          [x, 1.213 - 0.545 * strength, z],
          [x, 1.213 + 0.545 * strength, z],
        );
      }
      return (
        (Math.abs(axial) < 0.001
          ? "Still air"
          : axial > 0
            ? "Air out"
            : "Air in") +
        " · " +
        Math.abs(axial).toFixed(1) +
        " m/s" +
        (now.stalled ? " · Stalled" : "")
      );
    },
  );
}
