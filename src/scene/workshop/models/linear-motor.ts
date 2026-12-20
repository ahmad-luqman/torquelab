import {
  linearState,
  phaseAmps,
  beltPhase,
  beltSign,
  drivePoint,
  thrustConstant,
} from "../../../sim/workshop/benches/linear-motor";
import { assembly, T, type Params } from "../assembly";

export default function build(p: Params) {
  const s = assembly(),
    { root, steel, brass, navy, al, mark } = s;
  const { m, speed, point, run } = linearState(p);
  // Keep the eight magnet poles and six conductors per pole pair visible.
  // The run compresses the length of track, while elapsed time and speed
  // come from the acceleration history in physical units.
  const pitch = 0.251 + (0.148 * (p.pitch - 20)) / 80,
    slot = pitch / 3;
  const cycles = Math.max(3, Math.min(6, Math.round(speed / 4))),
    travel = 2 * pitch * cycles;
  const length = m.pairs * 2 * pitch,
    span = travel + length;
  const bed = s.group(root, "Rail bed");
  s.box(bed, navy, span + 0.318, 0.309, 1.712, 0, -0.54, 0, 0.071);
  for (const side of [-1, 1]) {
    s.box(
      bed,
      steel,
      span + 0.368,
      0.113,
      0.107,
      0,
      -0.278,
      0.761 * side,
      0.023,
    );
    for (const f of [-0.379, 0.379]) {
      s.box(
        bed,
        navy,
        0.468,
        0.313,
        0.138,
        f * span,
        -0.726,
        0.617 * side,
        0.042,
      );
      s.box(
        bed,
        al,
        0.657,
        0.117,
        0.463,
        f * span,
        -0.921,
        0.617 * side,
        0.025,
      );
    }
    s.box(
      bed,
      steel,
      0.136,
      0.525,
      1.49,
      side * (span / 2 + 0.101),
      -0.185,
      0,
      0.03,
    );
  }
  const cold = new T.Color(0x07527c),
    neutral = new T.Color(0x843e18),
    hot = new T.Color(0xff6026);
  const slots = Array.from({ length: (cycles + m.pairs) * 6 }, (_, n) => {
    const x = (n + 0.5) * slot - span / 2;
    const conductor = new T.MeshStandardMaterial({
      metalness: 0.36,
      roughness: 0.27,
    });
    s.box(root, conductor, slot * 0.79, 0.213, 1.247, x, -0.233, 0, 0.027);
    s.box(
      root,
      s.iron,
      slot * 0.183,
      0.253,
      1.147,
      x - slot * 0.49,
      -0.257,
      0,
      0.01,
    );
    s.cyl(root, brass, slot * 0.21, 0.077, x, -0.216, 0.635, "z", 12, 0);
    const lamp = s.light(0x34c9ff, 0.46);
    s.box(root, lamp, slot * 0.79, 0.047, 0.1, x, -0.052, 0.57, 0.007);
    return { lamp, conductor, belt: n % 6 };
  });
  const car = s.joint();
  const wheels: T.Group[] = [];
  for (let i = 0; i < 2 * m.pairs; i++) {
    const x = -length / 2 + pitch * (i + 0.5);
    s.box(
      car,
      i % 2 ? s.teal : s.orange,
      pitch * 0.935,
      0.218,
      1.049,
      x,
      0.068,
      0,
      0.022,
    );
    s.cyl(car, steel, 0.036, 0.037, x, 0.064, 0.531, "z", 6);
  }
  s.box(car, al, length + 0.037, 0.122, 1.488, 0, 0.257, 0, 0.033);
  s.box(car, navy, length * 0.786, 0.187, 1.211, 0, 0.402, 0, 0.047);
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      s.cyl(
        car,
        brass,
        0.074,
        0.058,
        x * length * 0.314,
        0.506,
        z * 0.464,
        "y",
        6,
      );
      const wheel = s.joint(car, x * length * 0.387, -0.042, z * 0.752);
      wheels.push(wheel);
      s.cyl(wheel, s.iron, 0.18, 0.143, 0, 0, 0, "z");
      s.cyl(wheel, brass, 0.094, 0.172, 0, 0, 0, "z");
      s.cyl(wheel, al, 0.027, 0.178, 0.125, 0, 0, "z", 6);
    }
  mark("Carriage", car, 0, 0.51, 0);
  mark("Magnet poles", car, length * 0.307, 0.068, 0.522);
  mark("Track windings", root, -span * 0.349, -0.197, 0.661);
  const thrust = s.arrow(car, s.force, [0, 0, 0], [0, 0, 0], 0.042);
  const signal = s.arrow(car, s.field, [0, 0, 0], [0, 0, 0], 0.033);
  mark("Travelling field", car, -0.181, 0.114, 0.945);
  function position(t: number) {
    let lo = 0,
      hi = run.points.length - 1;
    while (hi - lo > 1) {
      const i = (lo + hi) >> 1;
      if (run.points[i].t < t) lo = i;
      else hi = i;
    }
    const a = run.points[lo],
      b = run.points[hi],
      f = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
    return { x: a.x + (b.x - a.x) * f, v: a.v + (b.v - a.v) * f };
  }
  return s.finish(
    {
      eye: [0.396, 0.586, 1],
      focus: [0, -0.084, 0.082],
      detail: [0, 0.039, 0.418],
      zoom: 0.518,
      toggle: ["Acceleration", "Held speed"],
      envelope: [
        [-span / 2, 0.786, 0.818],
        [span / 2, 0.786, 0.818],
      ],
    },
    (phase, accelerating) => {
      const at = position(phase * run.time_s);
      const v = accelerating ? at.v : speed;
      const dist = accelerating
        ? (travel * at.x) / p.track
        : speed > 0
          ? phase * travel
          : travel / 2;
      const live = accelerating ? drivePoint(m, v) : point;
      car.position.x = dist - travel / 2;
      for (const wheel of wheels) wheel.rotation.z = -dist / 0.18;
      const amps = phaseAmps(
        { ...m, pitch_m: pitch },
        dist + pitch / 2,
        live.iq_A / m.limit_A,
      );
      slots.forEach(({ lamp, conductor, belt }) => {
        const q = beltSign[belt] * amps[beltPhase[belt]];
        lamp.color.setHex(q > 0 ? 0xff7927 : 0x59d4ff);
        lamp.opacity = 0.087 + 0.91 * Math.abs(q);
        conductor.color.copy(neutral).lerp(q > 0 ? hot : cold, Math.abs(q));
      });
      const reach = live.thrust_N / (thrustConstant(m) * m.limit_A);
      thrust.set([-0.53, 0.774, 0], [-0.53 + 1.179 * reach, 0.774, 0]);
      signal.set(
        [-0.566, 0.128, 0.946],
        [-0.566 + Math.min(1.087, v * 0.16), 0.128, 0.946],
      );
      return (
        (accelerating
          ? run.stalled
            ? "Stalled"
            : at.x.toFixed(1) + " m"
          : "Held") +
        " · " +
        v.toFixed(1) +
        " m/s · " +
        live.thrust_N.toFixed(0) +
        " N"
      );
    },
  );
}
