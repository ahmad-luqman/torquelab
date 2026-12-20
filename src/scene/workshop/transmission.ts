import type { Assembly } from "./assembly";
import { inlineFour } from "./inline";
import { chassis } from "./vehicle";
import { vehicle } from "../../sim/roadPlan";
import { overallRatios } from "../../sim/workshop/benches/standing-start";

type Motion = {
  crank: number;
  input: number;
  road: number;
  wheel: number;
  gear: number;
  open: boolean;
  slipping: boolean;
  force: number;
};

// The bench specifies overall ratios. Split each into an illustrative
// gearbox and the same final reduction. The selected gear couples the
// output shaft. The other gears run freely on their common shaft.
export function transmission(s: Assembly, wheelbase = 2.65, rear = false) {
  const { root, cyl, steel, brass, mark, box, iron } = s;
  const car = chassis(s, vehicle.radius_m, wheelbase, rear);
  const frame = s.joint(root);
  frame.name = "Powertrain";
  if (rear) frame.scale.x = -1;
  const engine = inlineFour(s, frame);
  const scale = 0.402,
    y = 0.262,
    side = -0.166;
  engine.body.scale.setScalar(scale);
  engine.body.position.set(-1.038, y + 0.606 * scale, side);
  mark("Inline four", engine.body, -0.173, 1.23, 0.333);
  for (const sign of [-1, 1]) {
    box(
      frame,
      s.navy,
      1.64,
      0.289,
      0.092,
      -1.014,
      -0.004,
      side + sign * 0.273,
      0.032,
    );
  }
  box(frame, steel, 0.316, 0.296, 0.767, car.half, 0, 0.018, 0.083);
  const face = engine.body.position.x + scale * 2.05;
  const clutch = s.joint(frame, face + 0.069, y, side);
  cyl(clutch, iron, 0.291, 0.078, 0, 0, 0, "x");
  cyl(clutch, brass, 0.212, 0.122, 0, 0, 0, "x");
  box(clutch, s.cream, 0.032, 0.177, 0.046, 0.069, 0.132);
  const friction = s.light(0xff642f);
  const pad = s.ring(clutch, friction, 0.295, 0.219, 0.031, -0.042, 0, 0, "x");
  s.movingPart(pad);
  mark("Clutch", clutch, 0, 0.219, 0.153);
  const spread = 0.458,
    counter = side + spread;
  cyl(frame, steel, 0.046, 1.588, 0.589, y, side, "x");
  const output = s.joint(frame, 0, y, counter);
  cyl(
    output,
    steel,
    0.054,
    car.half - 0.094,
    (car.half + 0.094) / 2,
    0,
    0,
    "x",
  );
  cyl(output, iron, 0.124, 0.347, car.half - 0.006, 0, 0, "z");
  const set = overallRatios.map((ratio, i) => {
    const d = ratio / 4;
    const small = spread / (1 + d),
      large = spread - small;
    const x = 0.287 + 0.287 * i;
    const a = s.movingPart(
      s.gear(
        frame,
        small * 0.923,
        0.125,
        x,
        y,
        side,
        Math.round(small * 89),
        steel,
      ),
    );
    const b = s.movingPart(
      s.gear(
        frame,
        large * 0.923,
        0.125,
        x,
        y,
        counter,
        Math.round(large * 89),
        brass,
      ),
    );
    const dog = s.joint(frame, x + 0.094, y, counter);
    s.ring(dog, s.force, large + 0.022, large - 0.017, 0.026, 0, 0, 0, "x");
    return (gear: number, input: number, open: boolean) => {
      a.rotation.x = input;
      b.rotation.x = -input / d;
      dog.visible = !open && gear === i + 1;
    };
  });
  mark("Gearbox", frame, 0.721, 0.518, 0.236);
  for (const x of [0.129, 1.331]) {
    box(frame, s.navy, 0.067, 0.468, 0.874, x, 0.092, 0.061, 0.028);
    for (const z of [side, counter]) cyl(frame, iron, 0.09, 0.1, x, y, z, "x");
  }
  const axle = s.joint(frame, car.half);
  cyl(axle, steel, 0.235, 0.513, 0, 0, 0, "z");
  s.ring(axle, brass, 0.268, 0.211, 0.117, 0, 0, 0.213, "z");
  s.bolts(axle, 0.181, 8, 0.264, 0.021);
  mark("Final drive", frame, car.half, 0.216, 0.021);
  const force = s.arrow(s.guides, s.force, [0, 0, 0], [0, 0, 0], 0.041);
  function update(m: Motion) {
    frame.visible = !s.cover.visible;
    car.update(m.road, m.wheel);
    engine.update(m.crank, false);
    clutch.position.x = face + (m.open ? 0.195 : 0.069);
    clutch.rotation.x = m.input;
    pad.visible = m.slipping && !m.open;
    output.rotation.x = -m.wheel * 4;
    axle.rotation.z = rear ? m.wheel : -m.wheel;
    for (const rotate of set) rotate(m.gear, m.input, m.open);
    const start = car.drive,
      h = -car.r + 0.057,
      z = car.track + 0.318;
    force.set(
      [start, h, z],
      [start + Math.max(-1.26, Math.min(1.26, m.force / 6500)), h, z],
    );
  }
  return { car, update };
}
