import {
  capacitorState,
  bars,
  runUp,
  splitPhasePoint,
} from "../../../sim/workshop/benches/capacitor-start-motor";
import { assembly, tau, type Params } from "../assembly";
import { motorFrame, statorBelts } from "../electric";

export default function build(p: Params) {
  const s = assembly(),
    { root, steel, brass, navy, al, cyl, ring, mark } = s;
  const held = capacitorState(p),
    { circuit, switch_rpm } = held;
  const trace = runUp(circuit, switch_rpm, p.load, p.inertia);
  // Integrate the speed history once. Compress the electrical and
  // mechanical cycle counts by the same factor in the start replay.
  const cycles = 8,
    revolutions = [0];
  const sync = (60 * circuit.hz) / circuit.pairs;
  for (let i = 1; i < trace.length; i++)
    revolutions[i] =
      revolutions[i - 1] +
      (cycles * (trace[i - 1].rpm + trace[i].rpm)) /
        2 /
        sync /
        (trace.length - 1);
  const rotor = motorFrame(s);
  const [main, aux] = statorBelts(s, 2, 1, 5);
  cyl(rotor, s.iron, 1.014, 1.176, 0, 0, 0, "z");
  ring(rotor, al, 0.966, 0.771, 1.322, 0, 0, 0, "z");
  ring(rotor, steel, 0.559, 0.164, 1.231, 0, 0, 0, "z");
  s.repeat(bars, (t) =>
    cyl(
      rotor,
      brass,
      0.064,
      1.413,
      0.883 * Math.cos(t),
      0.883 * Math.sin(t),
      0,
      "z",
    ),
  );
  mark("Cage bars", rotor, -0.883, 0, 0.715);
  const box = s.group(root, "Start circuit", 2.581, -0.439, 0.36);
  s.box(box, navy, 1.344, 2.819, 0.329, 0, 0, -0.556, 0.071);
  s.box(box, steel, 1.538, 0.162, 1.27, 0, -1.513, -0.232, 0.042);
  for (const x of [-0.312, 0.312])
    cyl(box, brass, 0.097, 0.459, x, 0.819, -0.171, "z");
  if (p.start === 0) {
    cyl(box, s.teal, 0.426, 1.023, 0, -0.474);
    for (const y of [-0.924, 0.008]) cyl(box, steel, 0.439, 0.096, 0, y);
    for (const x of [-0.196, 0.196]) cyl(box, brass, 0.069, 0.174, x, 0.115);
    mark("Start capacitor", box, 0, -0.38, 0.436);
  }
  if (circuit.aux) {
    s.pipe(
      box,
      s.copper,
      0.041,
      [-0.312, 0.822, 0],
      [-0.414, 0.411, 0],
      [-0.814, 0.303, 0],
      [-1.276, 0.318, 0.404],
    );
    if (p.start === 0) {
      s.pipe(
        box,
        s.copper,
        0.037,
        [0.312, 0.822, 0],
        [0.307, 0.388, 0],
        [0.196, 0.197, 0],
      );
      s.pipe(
        box,
        s.copper,
        0.037,
        [-0.196, 0.181, 0],
        [-0.6, 0.135, 0],
        [-1.47, -0.156, 0.4],
      );
    } else
      s.pipe(
        box,
        s.copper,
        0.037,
        [0.312, 0.818, 0],
        [0.39, -0.031, 0],
        [-0.473, -0.521, 0],
        [-1.581, -0.3, 0.398],
      );
  }
  const contact = s.joint(box, -0.312, 0.819, 0.092);
  s.box(contact, s.orange, 0.661, 0.083, 0.094, 0.304, 0, 0, 0.026);
  cyl(contact, steel, 0.091, 0.166, 0, 0, 0, "z");
  mark("Start switch", contact, 0.465, 0, 0.057);
  mark("Main winding", root, 0.405, 1.311, 0.824);
  mark("Auxiliary winding", root, 1.349, 0.035, 0.831);
  const plus = s.arrow(s.guides, s.field, [0, 0, 0], [0, 0, 0], 0.031);
  const minus = s.arrow(s.guides, s.water, [0, 0, 0], [0, 0, 0], 0.028);
  function phasor(q: readonly number[], angle: number) {
    return [
      q[0] * Math.cos(angle) - q[1] * Math.sin(angle),
      q[0] * Math.sin(angle) + q[1] * Math.cos(angle),
    ];
  }
  return s.finish(
    {
      eye: [0.554, 0.26, 1],
      focus: [0.649, -0.084, 0.178],
      detail: [0.171, 0, 0.418],
      toggle: ["Run-up", "Held speed"],
    },
    (phase, starting) => {
      s.cover.visible = false;
      s.guides.visible = true;
      const at = phase * (trace.length - 1),
        i = Math.min(trace.length - 2, Math.floor(at)),
        f = at - i;
      const rpm = starting
        ? trace[i].rpm * (1 - f) + trace[i + 1].rpm * f
        : p.speed;
      const closed = starting ? trace[i].closed : held.closed;
      const q = starting
        ? splitPhasePoint({ ...circuit, aux: closed }, rpm)
        : held.point;
      rotor.rotation.z =
        tau *
        (starting
          ? revolutions[i] * (1 - f) + revolutions[i + 1] * f
          : (phase * Math.round((1 - q.slip) * bars)) / bars);
      contact.rotation.z = closed ? 0 : 1.093;
      const angle = phase * tau * (starting ? cycles : 1) + 0.5;
      const reference = Math.max(q.main_A, q.aux_A) || 1;
      main(phasor(q.main, angle)[0] / reference);
      aux(-phasor(q.aux, angle)[0] / reference);
      const [x, y] = phasor(q.plus, angle),
        [a, b] = phasor(q.minus, angle);
      const scale = 0.925 / (Math.hypot(x, y) + Math.hypot(a, b) || 1);
      plus.set([0, 0, 1.029], [x * scale, y * scale, 1.029]);
      minus.set(
        [x * scale, y * scale, 1.029],
        [(x + a) * scale, (y - b) * scale, 1.029],
      );
      return (
        (starting ? (phase * 3).toFixed(2) + " s · " : "Held · ") +
        rpm.toFixed(0) +
        " rpm · " +
        (closed ? "Closed" : "Open")
      );
    },
  );
}
