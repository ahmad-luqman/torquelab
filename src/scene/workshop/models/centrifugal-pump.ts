import { pumpState } from "../../../sim/workshop/benches/centrifugal-pump";
import {
  assembly,
  tau,
  turns,
  polar,
  type Params,
  type Point,
} from "../assembly";

export default function build(p: Params) {
  const { rpm, point, coupled } = pumpState(p);
  const s = assembly(),
    { root, navy, steel, al, orange, brass, ring, cyl, mark } = s;
  const base = s.group(root, "Pump", -1.38, -0.41);
  const front = s.group(s.cover, "", -1.38, -0.41);
  const spin = s.joint(base);
  const speed = turns(point.flow, 3);
  // Water enters through the front eye, moves out between the blades
  // and follows the expanding scroll into the tangential outlet.
  const wall = (i: number, dr: number) => {
    const [x, y] = polar(1.17 + (0.46 * i) / 88 + dr, tau * (0.25 - i / 88));
    return [x, y] as [number, number];
  };
  const contour = Array.from({ length: 89 }, (_, i) => wall(i, 0));
  const band = contour.concat(
    Array.from({ length: 89 }, (_, i) => wall(88 - i, 0.195)),
  );
  s.plate(base, navy, band, 0.85);
  s.plate(base, al, band, 0.038, 0.423);
  s.plate(base, navy, contour, 0.19, -0.445);
  s.plate(front, navy, contour, 0.116, 0.514);
  for (let i = 4; i <= 87; i += 7) {
    const [x, y] = wall(i, 0.092);
    cyl(base, steel, 0.052, 0.074, x, y, 0.476, "z", 6);
  }
  cyl(spin, s.dark, 1.113, 0.104, 0, 0, -0.21, "z");
  cyl(spin, brass, 0.277, 0.5, 0, 0, 0.042, "z");
  cyl(spin, steel, 0.139, 0.09, 0, 0, 0.323, "z", 6);
  s.repeat(6, (angle, i) => {
    const vane = s.group(spin, "");
    vane.rotation.z = angle;
    const edge = (j: number, offset: number) => {
      const f = j / 24;
      const [x, y] = polar(0.227 + f * 0.874, -0.82 * f + offset);
      return [x, y] as [number, number];
    };
    const arc = Array.from({ length: 25 }, (_, j) => edge(j, 0));
    s.plate(
      vane,
      orange,
      arc.concat(Array.from({ length: 25 }, (_, j) => edge(24 - j, 0.119))),
      0.45,
      0.072,
      0.011,
    );
    if (i === 2) mark("Impeller", vane, ...edge(19, 0.06), 0.302);
    s.stream(
      vane,
      s.water,
      arc.filter((_, j) => j % 6 === 0).map(([x, y]) => [x, y, 0.35]),
      speed,
      4,
      0.028,
      i / 14,
    );
  });
  mark("Volute", base, -1.51, 0, 0.43);
  ring(front, steel, 0.57, 0.4, 0.73, 0, 0, 0.92, "z");
  ring(front, navy, 0.73, 0.4, 0.135, 0, 0, 1.28, "z");
  s.bolts(front, 0.612, 10, 1.364);
  s.stream(
    base,
    s.water,
    [
      [0, 0, 1.83],
      [0, 0, 0.34],
    ],
    speed,
    7,
    0.044,
  );
  mark("Inlet", base, 0, 0, 1.29);
  cyl(base, steel, 0.24, 1.6, 0, 0, -1.14, "z");
  if (coupled) {
    cyl(base, navy, 0.855, 1.41, 0, 0, -1.47, "z");
    s.repeat(
      24,
      (a) =>
        (s.box(
          base,
          s.iron,
          0.18,
          0.058,
          1.13,
          ...polar(0.83, a, -1.46),
        ).rotation.z = a),
    );
    mark("Induction motor", base, 0, 0.85, -1.74);
  }
  s.box(base, navy, 2.5, 0.19, 1.24, 0, -1.76, 0, 0.063);
  for (const x of [-0.8, 0.8])
    s.box(base, navy, 0.29, 0.71, 0.93, x, -1.43, 0, 0.035);
  const route: Point[] = [
    [-1.4, 1.05, 0],
    [0, 1.05, 0],
    [2.14, 1.05, 0],
    [2.49, 0.97, 0],
    [2.57, 0.62, 0],
    [2.57, -0.06, 0],
  ];
  s.pipe(root, s.light(0x55a1d7, 0.16), 0.19, ...route);
  s.pipe(s.cover, navy, 0.204, ...route);
  s.stream(root, s.water, route, speed / 2, 19, 0.038);
  for (const x of [-1.14, 0.1, 0.83, 1.62]) {
    ring(root, navy, 0.316, 0.19, 0.125, x, 1.05, 0, "x");
    ring(root, al, 0.327, 0.19, 0.037, x + 0.074, 1.05, 0, "x");
  }
  const gate = 0.605 - (0.415 * p.valve) / 0.5;
  s.box(root, brass, 0.089, 0.5, 0.39, 0.48, 0.91 + gate, 0, 0.019);
  cyl(root, steel, 0.063, 0.62, 0.48, 1.37 + gate);
  ring(root, orange, 0.354, 0.296, 0.084, 0.48, 1.68 + gate);
  s.repeat(
    3,
    (t) =>
      (s.box(
        root,
        orange,
        0.32,
        0.055,
        0.061,
        0.48 + 0.16 * Math.cos(t),
        1.68 + gate,
        0.16 * Math.sin(t),
      ).rotation.y = -t),
  );
  mark("Throttle valve", root, 0.48, 1.68 + gate, 0);
  const flap = s.group(root, "Check valve", 1.28, 1.22, 0);
  flap.rotation.z = point.flow ? 1.22 : 0;
  cyl(flap, point.flow ? s.green : orange, 0.169, 0.06, 0, -0.168, 0, "x");
  mark("Check valve", flap, 0, -0.165, 0);
  const level = 0.57 + 0.092 * p.lift;
  cyl(root, navy, 0.757, 0.14, 2.55, -2.085);
  s.box(root, steel, 6.46, 0.079, 1.61, -0.04, -2.193, 0, 0.038);
  s.stream(
    root,
    s.water,
    [
      [2.57, -0.056, 0],
      [2.57, level - 2, 0],
    ],
    speed,
    5,
    0.035,
  );
  cyl(root, s.light(0x25aee7, 0.57), 0.704, level, 2.55, -2 + level / 2);
  ring(root, s.light(0x8dcffd, 0.23), 0.737, 0.715, 1.954, 2.55, -1.026);
  for (const y of [-2, -0.042]) ring(root, steel, 0.756, 0.68, 0.077, 2.55, y);
  mark("Delivery tank", root, 2.55, -2 + level, 0.7);
  return s.finish(
    {
      eye: [-0.47, 0.32, 1],
      focus: [0.04, 0, 0.16],
      detail: [-1.37, -0.4, 0.11],
      closeEye: [-0.18, 0.18, 1],
    },
    (phase) => {
      spin.rotation.z = -tau * phase * Math.round(rpm / 360);
      return (
        rpm.toFixed(0) +
        " rpm · " +
        (point.flow ? point.flow.toFixed(2) + " L/s" : "Check valve closed")
      );
    },
  );
}
