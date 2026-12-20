import { windState } from "../../../sim/workshop/benches/wind-turbine";
import { assembly, tau, T, type Params } from "../assembly";
import { surface } from "../surface";

export default function build(p: Params) {
  const s = assembly(),
    { root, cream, steel, orange, navy, al, cyl, box, ring, mark, guides } = s;
  const { rotor, disk, induction, byRotor } = windState(p);
  const r = 1.1 + (1.04 * (p.diameter - 20)) / 140,
    height = 2.65;
  const base = 0.51;
  s.mesh(
    root,
    new T.CylinderGeometry(0.093, 0.176, height, 36),
    cream,
    base,
    -height / 2,
  );
  cyl(root, navy, 0.39, 0.14, base, -height);
  ring(root, steel, 0.37, 0.19, 0.065, base, -height + 0.09);
  for (const y of [-2.38, -1.45, -0.57, -0.163])
    cyl(root, y === -2.38 ? orange : al, 0.18 + y * -0.003, 0.055, base, y);
  box(root, cream, 1.16, 0.37, 0.39, 0.56, 0, 0, 0.088);
  box(root, navy, 0.5, 0.2, 0.41, 0.8, 0.019, 0, 0.052);
  for (let i = 0; i < 7; i++)
    box(root, steel, 0.017, 0.136, 0.422, 0.649 + i * 0.048, 0.02, 0, 0.006);
  cyl(root, s.black, 0.012, 0.14, 0.91, 0.235);
  s.ball(root, orange, 0.044, 0.91, 0.324);
  mark("Nacelle", root, 0.8, 0.128, 0.172);
  const hub = s.joint(root, -0.27);
  cyl(hub, steel, 0.14, 0.45, 0.122, 0, 0, "x");
  s.ball(hub, cream, 0.209, -0.08).scale.x = 1.3;
  ring(hub, orange, 0.213, 0.186, 0.048, -0.08, 0, 0, "x");
  mark("Hub", hub, -0.29, 0, 0);
  const rotorEdge = 0.19;
  const makeBlade = (start: number, end: number, tip = false) => {
    const shape = surface(28, 16);
    shape.set((u, v) => {
      const f = start + (end - start) * u,
        t = tau * v;
      const chord =
        (0.081 + 0.084 * Math.sin(f * Math.PI * 0.96)) * (1 - 0.81 * f ** 3);
      const twist = 0.63 * (1 - f) ** 3 + 0.065;
      const z = chord * Math.cos(t),
        x = chord * Math.sin(t) * (0.135 + 0.63 * (1 - f) ** 9);
      return [
        x * Math.cos(twist) - z * Math.sin(twist),
        rotorEdge + f * (r - rotorEdge),
        z * Math.cos(twist) + x * Math.sin(twist) - 0.079 * f ** 3,
      ];
    });
    const mat = (tip ? orange : cream).clone();
    mat.side = T.DoubleSide;
    return { geo: shape.geometry, mat };
  };
  const blade = [
    makeBlade(0, 0.875),
    makeBlade(0.875, 0.947, true),
    makeBlade(0.947, 1),
  ];
  s.repeat(3, (t, i) => {
    const arm = s.group(hub, "");
    arm.rotation.x = t - Math.PI / 2;
    cyl(arm, steel, 0.085, 0.17, 0, 0.205);
    ring(arm, navy, 0.09, 0.061, 0.043, 0, 0.205);
    for (const { geo, mat } of blade) s.mesh(arm, geo, mat);
    if (i === 1) mark("Blade", arm, 0, r * 0.7, 0);
  });
  hub.userData.sweptRadius = r;
  if (!byRotor) {
    cyl(guides, s.light(0x8ddbff, 0.11), r, 0.009, -0.26, 0, 0, "x");
    ring(
      guides,
      s.light(0x72d4f5, 0.62),
      r,
      r - 0.013,
      0.019,
      -0.26,
      0,
      0,
      "x",
    );
  }
  const inlet = Math.sqrt(1 - induction),
    outlet = Math.sqrt((1 - induction) / (1 - 2 * induction));
  const speed = (value: number) => Math.max(1, Math.round(value * 1.6)) / 8;
  s.repeat(9, (a, i) => {
    const y = Math.cos(a) * r * 0.67,
      z = Math.sin(a) * r * 0.67;
    s.stream(
      guides,
      s.water,
      [
        [-3.54, y * inlet, z * inlet],
        [-1.73, y * inlet, z * inlet],
        [-0.28, y, z],
      ],
      speed(p.wind),
      8,
      0.019,
      i * 0.141,
    );
    s.stream(
      guides,
      s.field,
      [
        [-0.28, y, z],
        [1.39, (y * (1 + outlet)) / 2, (z * (1 + outlet)) / 2],
        [3.6, y * outlet, z * outlet],
      ],
      speed(disk.wake),
      8,
      0.021,
      i * 0.143,
    );
  });
  mark("Wake", root, 2.2, r * 0.65, 0);
  s.arrow(guides, s.force, [1.21, 0, 0], [1.21 + 1.55 * disk.ct, 0, 0], 0.032);
  const thirds = Math.round((rotor.rpm * 4 * 3) / 60);
  return s.finish(
    {
      eye: [-0.97, 0.13, 1],
      focus: [0, -0.41, 0],
      detail: [0, 0.03, 0],
      closeEye: [-1, 0.22, 0.56],
    },
    (phase) => {
      hub.rotation.x = (tau * phase * thirds) / 3;
      return (
        (byRotor ? rotor.rpm.toFixed(1) + " rpm" : "Ideal disk") +
        " · Wake " +
        disk.wake.toFixed(1) +
        " m/s"
      );
    },
  );
}
