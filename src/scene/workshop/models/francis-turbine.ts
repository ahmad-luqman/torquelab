import {
  francisSetup,
  francisPoint,
  francisRunner,
  bladeCount,
  vaneCount,
} from "../../../sim/workshop/benches/francis-turbine";
import {
  assembly,
  T,
  tau,
  radians,
  type Params,
  type Point,
} from "../assembly";
import { draftTube, gates, polarY, shaft, volute, whirlArrow } from "../hydro";
import { surface } from "../surface";

export default function build(p: Params) {
  const s = assembly(),
    { root, steel, brass, ring, cyl, mark } = s;
  const point = francisPoint(francisSetup(p)),
    unit = 2,
    r = francisRunner.inletRadius_m * unit,
    eye = francisRunner.outletRadius_m * unit;
  volute(s, 1.801, 0);
  gates(s, vaneCount, 1.493, 0, 0.429, 0.458, p.gate * radians);
  draftTube(s, eye + 0.019, -0.628, 1.379);
  const rotor = shaft(s, 1.401);
  cyl(rotor, brass, 0.298, 0.847, 0, -0.033);
  ring(rotor, steel, r + 0.019, eye, 0.051, 0, -0.179);
  ring(rotor, steel, eye + 0.038, eye - 0.091, 0.052, 0, -0.586);
  const sweep = Math.min(
    0.9,
    Math.max(0.15, (r - eye) / 2 / eye / Math.tan(p.blade * radians)),
  );
  // Radial at entry, turning down and back at the discharge eye.
  const blade = surface(24, 7);
  blade.set((t, v) => {
    const angle = -sweep * t * t,
      rad = r - (r - eye) * t - (eye - 0.243) * v * t * t;
    const y = -0.155 + 0.361 * v - (0.44 + 0.264 * v) * t ** 3;
    return polarY(rad, angle, y);
  });
  const m = s.orange.clone();
  m.side = T.DoubleSide;
  s.repeat(
    bladeCount,
    (a) => (s.mesh(rotor, blade.geometry, m).rotation.y = a),
  );
  mark("Runner", root, -0.849, 0.179, 0.426);
  const flow = point.flow_m3s;
  if (flow > 0) {
    const rate = Math.max(1, Math.round(flow / 1.9));
    const casing: Point[] = [
      [-2.398, 0, 2.288],
      [-1.269, 0, 2.288],
      ...Array.from({ length: 33 }, (_, i) =>
        polarY(2.288 - (0.327 * i) / 32, -Math.PI / 2 + (tau * i) / 32, 0),
      ),
    ];
    s.stream(s.guides, s.water, casing, rate, 42, 0.037);
    s.repeat(5, (a) => {
      const path: Point[] = [
        polarY(2.061, a - 0.92, 0.09),
        polarY(1.59, a - 0.506, 0.122),
        polarY(r, a, 0.141),
        polarY(0.76, a + 0.386, -0.18),
        polarY(0.497, a + 0.498, -0.68),
      ];
      const drift = point.whirl2 / Math.max(1, point.absolute2);
      for (let i = 1; i <= 7; i++)
        path.push(
          polarY(
            0.5 + i * 0.021,
            a + 0.5 + drift * i * 0.416,
            -0.68 - i * 0.194,
          ),
        );
      s.stream(s.guides, s.water, path, rate, 15, 0.035, a / tau);
    });
    const factor = 0.899 / Math.max(1, point.whirl1, Math.abs(point.whirl2));
    whirlArrow(s, 1.38, 0.413, point.whirl1, factor);
    whirlArrow(s, 0.82, -1.173, point.whirl2, factor);
  }
  const steps = Math.round((p.speed / 600) * 2 * bladeCount);
  return s.finish(
    {
      eye: [0.436, 0.726, 1],
      focus: [0, -0.259, 0.17],
      detail: [0, -0.834, 0],
      closeEye: [0.219, -0.642, 1],
      zoom: 0.485,
    },
    (phase) => {
      rotor.rotation.y = (phase * tau * steps) / bladeCount;
      return flow
        ? "Whirl " +
            point.whirl1.toFixed(1) +
            " → " +
            point.whirl2.toFixed(1) +
            " m/s"
        : "No flow at this head";
    },
  );
}
