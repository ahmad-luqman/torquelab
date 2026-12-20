import {
  driveState,
  unit,
} from "../../../sim/workshop/benches/hydraulic-motor";
import { assembly, tau, type Point, type Params } from "../assembly";
import { axialUnit } from "../axial";

export default function build(p: Params) {
  const s = assembly(),
    { root, guides, navy, steel, brass, ring, cyl, mark } = s;
  const { setup, point } = driveState(p);
  const direction = Math.sign(setup.stroke),
    pressure = Math.sign(point.pressure_Pa);
  const input = s.group(root, "Pump", -3.418),
    output = s.group(root, "Motor", 3.418);
  output.rotation.z = Math.PI;
  const base = {
    pistons: unit.pistons,
    bore_m: unit.bore_m,
    pitchCircle_m: unit.pitchRadius_m * 2,
    pressure_Pa: Math.abs(point.pressure_Pa),
  };
  const pump = axialUnit(
    s,
    input,
    {
      ...base,
      angle_rad: Math.atan(Math.tan(unit.tilt) * setup.stroke),
      rpm: p.input,
    },
    false,
    pressure,
  );
  const motor = axialUnit(
    s,
    output,
    { ...base, angle_rad: unit.tilt, rpm: point.rpm },
    true,
    -pressure,
  );
  mark("Pump plate", pump.plate, 0, 0.956, 0.61);
  mark("Motor plate", motor.plate, 0, -0.946, 0.61);
  mark("Input", pump.rotor, -2.811);
  mark("Output", motor.rotor, -2.811);
  const rate = (q: number) =>
    q > 1e-11 ? Math.max(1, Math.round(q * 4250)) : 0;
  for (const side of [-1, 1]) {
    const y = side * 0.611,
      h = side * 1.813;
    const hot = side * pressure > 0,
      ink = hot ? s.hot : s.water;
    const path: Point[] = [
      [-1.434, y, 0],
      [-0.934, y, 0],
      [-0.839, h - 0.116 * side, 0],
      [-0.551, h, 0],
      [0.551, h, 0],
      [0.839, h - 0.116 * side, 0],
      [0.934, y, 0],
      [1.434, y, 0],
    ];
    s.pipe(
      root,
      s.light(pressure === 0 ? 0x97acc1 : hot ? 0xfb5127 : 0x31c3ff, 0.43),
      0.14,
      ...path,
    );
    s.pipe(
      s.cover,
      pressure === 0 ? steel : hot ? s.orange : s.teal,
      0.154,
      ...path,
    );
    for (const sign of [-1, 1])
      ring(root, brass, 0.261, 0.135, 0.234, sign * 1.236, y, 0, "x");
    mark(side > 0 ? "Line A" : "Line B", root, 0.389, h);
    const flow = side * direction;
    s.stream(
      guides,
      ink,
      path.slice(0, 4),
      flow * rate(point.pumpFlow),
      7,
      0.048,
    );
    s.stream(
      guides,
      ink,
      path.slice(3),
      flow * rate(point.swept + point.leakFlow),
      8,
      0.044,
    );
    s.box(root, navy, 0.38, 0.324, 2.112, side * 3.993, -1.329, 0, 0.042);
    s.box(root, steel, 5.164, 0.146, 2.711, side * 3.531, -1.519, 0, 0.046);
    s.box(root, navy, 0.38, 0.324, 2.112, side * 2.125, -1.329, 0, 0.042);
  }
  for (const x of [-0.478, 0.478]) {
    const relief = x < 0,
      amount = relief ? point.reliefFlow : point.leakFlow;
    const r = relief ? 0.126 : 0.081;
    ring(root, steel, r + 0.064, r, 0.139, x, 1.786);
    ring(root, steel, r + 0.064, r, 0.139, x, -1.786);
    const path: Point[] = [
      [x, 1.803, 0],
      [x, -1.803, 0],
    ];
    s.pipe(root, s.light(0x9cd2df, 0.369), r, ...path);
    s.stream(guides, s.force, path, -direction * rate(amount), 9, r * 0.424);
    if (relief) {
      for (const y of [-0.363, 0.363])
        ring(root, steel, 0.253, 0.114, 0.134, x, y);
      cyl(
        root,
        point.relief ? s.orange : brass,
        0.178,
        0.167,
        x,
        point.relief ? -0.146 * direction : 0,
      );
      mark("Relief valve", root, x, 0, 0.158);
    } else mark("Leakage", root, x, 0.1);
  }
  const steps = Math.round((unit.pistons * 2 * p.input) / 1500),
    out = Math.round((steps * point.rpm) / p.input);
  return s.finish(
    {
      eye: [0.396, 0.398, 1],
      focus: [0, -0.067, 0],
      detail: [3.43, 0, 0.07],
      zoom: 0.481,
      toggle: ["Assemble", "Cutaway"],
    },
    (phase, closed) => {
      pump.update((tau * phase * steps) / unit.pistons + 0.4, closed);
      motor.update((tau * phase * out) / unit.pistons + 0.4, closed);
      return (
        p.input +
        " → " +
        point.rpm.toFixed(0) +
        " rpm" +
        (point.relief
          ? " · Relief open"
          : point.stalled
            ? " · Stalled"
            : !p.stroke
              ? " · Neutral"
              : "")
      );
    },
  );
}
