import {
  bladeForce,
  rotorMean,
  cycloidalSetup,
} from "../../../sim/workshop/benches/cycloidal-propeller";
import { assembly, tau, radians, type Params, type Point } from "../assembly";

export default function build(p: Params) {
  const s = assembly(),
    { root, steel, navy, orange, brass, al, ring, cyl, joint, mark } = s;
  const setup = cycloidalSetup(p),
    mean = rotorMean(setup);
  const r = 1.65;
  const rotor = joint(root, 0, 0.76);
  ring(rotor, navy, 2.02, 1.39, 0.31);
  ring(rotor, al, 2.036, 1.94, 0.062, 0, 0.106);
  ring(rotor, steel, 2.04, 1.96, 0.074, 0, -0.136);
  ring(rotor, orange, 2.028, 2.01, 0.041, 0, -0.034);
  cyl(rotor, navy, 0.41, 0.62);
  ring(rotor, brass, 0.45, 0.36, 0.082, 0, 0.193);
  cyl(rotor, steel, 0.19, 0.71);
  mark("Rotor", rotor, -1.93, 0.17);
  const nx = p.pitch * r * Math.cos(setup.steer_rad),
    nz = -p.pitch * r * Math.sin(setup.steer_rad);
  const centre = s.ball(root, orange, 0.139, nx, 1.24, nz);
  mark("Steering centre", centre);
  s.rod(root, brass, 0.06, [0, 1.11, 0], [nx, 1.24, nz]);
  const scale =
    1 / (0.5 * 1025 * Math.max(1, (tau * 1.5 * p.rpm) / 60, p.ship) ** 2 * 1.2);
  const arrowScale = mean.thrust_N
    ? Math.min(scale * 0.55, 2.66 / mean.thrust_N)
    : 0;
  const thrust = s.arrow(
    s.guides,
    s.force,
    [0, 1.69, 0],
    [mean.thrust[0] * arrowScale, 1.69, -mean.thrust[1] * arrowScale],
    0.048,
  );
  if (mean.thrust_N > 1e-6)
    mark("Mean thrust", thrust.root, 0, mean.thrust_N * arrowScale * 0.82);
  const blades = Array.from({ length: p.blades }, (_, index) => {
    const offset = (tau * index) / p.blades;
    const spoke = s.group(rotor, "");
    spoke.rotation.y = offset;
    s.box(spoke, navy, r, 0.169, 0.229, r / 2, 0, 0, 0.05);
    cyl(spoke, steel, 0.26, 0.38, r);
    const pivot = joint(root);
    cyl(pivot, brass, 0.19, 0.49);
    cyl(pivot, steel, 0.107, 0.86, 0, 0.044);
    cyl(pivot, orange, 0.113, 0.046, 0, 0.484);
    const foil = s.plate(
      pivot,
      index ? al : orange,
      [
        [0.273, 0],
        [0.25, 0.041],
        [0.16, 0.06],
        [0.04, 0.055],
        [-0.29, 0],
        [0.04, -0.055],
        [0.16, -0.06],
        [0.25, -0.041],
      ],
      2.16,
      0,
      0.015,
    );
    foil.rotation.x = Math.PI / 2;
    foil.position.y = -1.33;
    const rod = s.movingPart(s.cyl(root, brass, 0.028, 1));
    const force = s.arrow(s.guides, s.water, [0, 0, 0], [1, 0, 0], 0.023);
    if (!index) {
      mark("Pitching blade", pivot, 0, -1.49);
      mark("Blade normal", rod);
    }
    return { pivot, offset, rod, force };
  });
  for (const z of [-2.3, 2.3])
    if (p.ship)
      s.stream(
        s.guides,
        s.water,
        [
          [2.4, -0.47, z],
          [-2.4, -0.47, z],
        ],
        Math.max(1, Math.round(p.ship / 2)),
        11,
      );
  return s.finish(
    {
      eye: [0.62, 0.79, 1],
      focus: [0, 0.13, 0],
      closeEye: [0, 1, 0.025],
      detail: [0, 1.03, 0],
      zoom: 0.78,
      envelope: [
        [2, 1.5, 2],
        [-2, -1.73, 2],
      ],
    },
    (phase) => {
      const spin = tau * phase * Math.round(p.rpm / 30);
      rotor.rotation.y = spin;
      for (const { pivot, offset, rod, force } of blades) {
        const theta = spin + offset,
          b = bladeForce(setup, theta);
        const x = r * Math.cos(theta),
          z = -r * Math.sin(theta);
        pivot.position.set(x, 0.76, z);
        pivot.rotation.y = theta + Math.PI / 2 + b.beta;
        s.span(rod, [x, 1.22, z], [nx, 1.24, nz]);
        const base: Point = [x, -1.53, z];
        force.set(base, [
          x + b.force[0] * scale,
          -1.53,
          z - b.force[1] * scale,
        ]);
      }
      return mean.thrust_N < 1e-6
        ? "No net thrust"
        : "Thrust " +
            (mean.thrust_N / 1000).toFixed(1) +
            " kN · " +
            Math.round(mean.bearing_rad / radians) +
            "°";
    },
  );
}
