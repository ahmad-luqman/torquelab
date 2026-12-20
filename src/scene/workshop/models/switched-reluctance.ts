import {
  reluctanceState,
  conducts,
  srm,
  totalTorque,
} from "../../../sim/workshop/benches/switched-reluctance";
import { assembly, radians, polar, type Params } from "../assembly";
import { motorFrame, poleCoil, currentMark, torqueArc } from "../electric";
export default function build(p: Params) {
  const s = assembly(),
    { root, steel, brass, cyl, ring, mark } = s;
  const { m, f, wave } = reluctanceState(p),
    motor = motorFrame(s, 1.551);
  const running = Math.abs(wave.mean_Nm) > 1e-9 && p.speed > 0;
  const rs = m.rotorArc_deg * radians,
    ss = m.statorArc_deg * radians;
  cyl(motor, s.iron, 0.614, 1.223, 0, 0, 0, "z");
  ring(motor, brass, 0.32, 0.152, 1.349, 0, 0, 0, "z");
  s.bolts(motor, 0.502, 8, 0.627, 0.042);
  s.repeat(srm.rotorPoles, (a) => {
    const start = a + Math.PI / 2 - rs / 2;
    ring(motor, steel, 1.018, 0.561, 1.211, 0, 0, 0, "z", rs, start);
    ring(motor, s.orange, 1.022, 0.6, 0.052, 0, 0, 0.619, "z", rs, start);
  });
  mark("Rotor pole", motor, 0.897, 0, 0.659);
  const drive = [0, 1, 2].map((k) => {
    const ink = [s.hot, s.water, s.force][k],
      a = (-k * Math.PI) / 3;
    const glow = s.light(ink.color.getHex(), 0.5);
    const signs = [0, Math.PI].map((side, i) => {
      const g = s.group(root, "Pole pair");
      g.rotation.z = side + a;
      const start = Math.PI / 2 - ss / 2;
      ring(g, s.iron, 1.583, 1.072, 1.27, 0, 0, 0, "z", ss, start);
      const gap = 1.403 * Math.sin(ss / 2) + 0.062;
      poleCoil(s, g, 1.291, gap, 0.71, 5, 0.071);
      ring(g, glow, 1.138, 1.065, 0.092, 0, 0, 0.644, "z", ss, start);
      const stamps = [-1, 1].map((sign) =>
        currentMark(s, g, [1.297, sign * gap, 0.769], 0.072, ink),
      );
      if (!i) mark("Phase " + "ABC"[k], g, 1.323, 0, 0.794);
      return (on: boolean) =>
        stamps.forEach((set, j) =>
          set(on ? ((i === j ? 1 : -1) * f.amps) / 40 : 0),
        );
    });
    const flux = s.joint(s.guides);
    for (let i = -6; i <= 6; i++) {
      if (i === 0) continue;
      s.rod(
        flux,
        s.field,
        0.016,
        polar(0.18 * i - 0.047, a, 0.93),
        polar(0.18 * i + 0.047, a, 0.93),
      );
    }
    return (theta: number) => {
      const on =
        conducts(f.on_deg, f.off_deg, theta - srm.stroke_deg * k) && p.amps > 0;
      glow.opacity = on ? 0.982 : 0.162;
      flux.visible = on;
      signs.forEach((set) => set(on));
      return on ? "ABC"[k] : "";
    };
  });
  const arc = torqueArc(s, 0.755, 1.394, 0.99);
  const reference = Math.abs(
    (f.amps * f.amps * (m.aligned_H - m.unaligned_H)) / Math.min(rs, ss) / 2,
  );
  return s.finish(
    {
      eye: [0.391, 0.326, 1],
      focus: [0, -0.023, 0.162],
      detail: [0.6, 0.481, 0.57],
      closeEye: [0.11, 0.117, 1],
    },
    (phase) => {
      const angle = (running ? phase : 0.12) * srm.pitch_deg,
        t = angle + srm.pitch_deg / 2;
      motor.rotation.z = angle * radians;
      const active = drive.map((fn) => fn(t)).join("");
      const torque = totalTorque(m, f, t);
      arc(reference > 0 ? torque / reference : 0);
      return (
        (active ? "Phase " + active : running ? "Coasting" : "At rest") +
        " · " +
        torque.toFixed(2) +
        " N·m"
      );
    },
  );
}
