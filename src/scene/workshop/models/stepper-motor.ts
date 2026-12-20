import {
  stepperState,
  stepFrame,
  excitation,
  runSteps,
} from "../../../sim/workshop/benches/stepper-motor";
import { assembly, tau, polar, type Params } from "../assembly";
import { motorFrame, poleCoil, vector } from "../electric";

export default function build(p: Params) {
  const s = assembly(),
    { steel, navy, brass, cyl, ring, mark, root } = s;
  const state = stepperState(p),
    { m, run, mode } = state,
    rotor = motorFrame(s, 1.534),
    pitch = tau / m.teeth;
  cyl(rotor, navy, 0.912, 1.218, 0, 0, 0, "z");
  ring(rotor, brass, 0.459, 0.153, 1.316, 0, 0, 0, "z");
  s.bolts(rotor, 0.346, 6, 0.673, 0.041);
  // End caps straddle the axial magnet and differ by half a tooth pitch.
  for (const side of [-1, 1]) {
    const cap = s.group(rotor, "Toothed cup", 0, 0, 0.389 * side);
    cap.rotation.z = side > 0 ? 0 : pitch / 2;
    ring(cap, steel, 0.956, 0.483, 0.501, 0, 0, 0, "z");
    s.repeat(m.teeth, (t) => {
      s.box(
        cap,
        side > 0 ? s.orange : s.teal,
        0.111,
        pitch * 0.478,
        0.522,
        ...polar(0.996, t),
        0.007,
      ).rotation.z = t;
    });
  }
  s.box(rotor, s.orange, 0.411, 0.051, 0.038, 0.734, 0, 0.658, 0.013);
  const groups = Array.from({ length: 4 }, (_, k) => {
    // Centre the nearest three stator teeth on each commanded electrical
    // angle, accounting for the selected 50 or 100 rotor teeth.
    const axis = (k * Math.PI) / 2,
      t = (Math.round((axis - axis / m.teeth) / pitch) + k / 4) * pitch;
    const g = s.group(root, "Pole bank");
    g.rotation.z = t;
    s.box(g, steel, 0.374, 0.46, 1.267, 1.383, 0, 0, 0.034);
    ring(
      g,
      s.iron,
      1.286,
      1.168,
      1.338,
      0,
      0,
      0,
      "z",
      0.48,
      Math.PI / 2 - 0.24,
    );
    for (const i of [-1, 0, 1]) {
      s.box(
        g,
        brass,
        0.138,
        pitch * 0.53,
        1.341,
        ...polar(1.14, pitch * i),
        0.008,
      ).rotation.z = i * pitch;
    }
    poleCoil(s, g, 1.427, 0.341, 0.708, 4, 0.067);
    const active = s.light(0x37f5ac, 0.147);
    ring(
      g,
      active,
      1.308,
      1.173,
      0.042,
      0,
      0,
      0.679,
      "z",
      0.448,
      Math.PI / 2 - 0.224,
    );
    mark(["A", "B", "A′", "B′"][k] + " poles", g, 1.296, 0, 0.756);
    return (a: number, b: number) =>
      (active.opacity =
        0.099 + 0.883 * Math.max(0, a * Math.cos(axis) + b * Math.sin(axis)));
  });
  mark("Rotor teeth", rotor, 0.941, 0, 0.669);
  const command = vector(s, s.field, 0.936, 1.104, "Command");
  const actual = vector(s, s.force, 1.012, 0.929, "Rotor angle");
  const count = run.samples.length - 1;
  return s.finish(
    {
      eye: [0.369, 0.271, 1],
      focus: [0, -0.046, 0.209],
      detail: [0.846, 0, 0.601],
      zoom: 0.371,
      toggle: ["16-step run", "Step cycle"],
    },
    (phase, sequence) => {
      s.cover.visible = false;
      s.guides.visible = true;
      const frame = stepFrame(state, phase);
      let e = frame.e,
        x = frame.x,
        goal = e.angle;
      if (sequence) {
        const at = phase * count,
          i = Math.min(count - 1, Math.floor(at));
        const sample = run.samples[i];
        x = sample.x + (run.samples[i + 1].x - sample.x) * (at - i);
        goal = sample.command;
        e = excitation(
          mode,
          Math.min(runSteps, Math.floor(sample.t * p.rate + 1e-9)),
        );
      } else if (!state.pulledOut && !state.stuck) {
        const winding =
          tau *
          Math.round(
            ((frame.index * tau) / (mode === "half" ? 8 : 4) - e.angle) / tau,
          );
        x += winding;
        goal += winding;
      }
      rotor.rotation.z = x / m.teeth;
      groups.forEach((set) => set(e.a, e.b));
      command(goal, e.strength / Math.SQRT2);
      actual(x);
      const lag = ((goal - x) * 360) / (m.teeth * tau);
      return state.pulledOut
        ? "Lost synchronism"
        : state.stuck
          ? "Holding · No advance"
          : (sequence ? "Run" : "Step") +
            " · Lag " +
            lag.toFixed(2) +
            "°" +
            (sequence && state.lostSteps > 0
              ? " · " + state.lostSteps + " lost"
              : "");
    },
  );
}
