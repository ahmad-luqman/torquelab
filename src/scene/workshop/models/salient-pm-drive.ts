import { assembly, tau, type Params } from "../assembly";
import { salientState } from "../../../sim/workshop/benches/salient-pm-drive";
import { motorFrame, slotConductors, vector } from "../electric";

export default function build(p: Params) {
  const { m, point } = salientState(p);
  const s = assembly(),
    { steel, iron, cyl, box, mark } = s;
  const rotor = motorFrame(s),
    slots = slotConductors(s, 6 * m.pairs);
  cyl(rotor, iron, 1.044, 1.312, 0, 0, 0, "z");
  s.ring(rotor, steel, 1.043, 0.201, 0.082, 0, 0, 0.647, "z");
  cyl(rotor, s.brass, 0.281, 0.151, 0, 0, 0.637, "z");
  const bury = 0.088 * (p.ratio - 1),
    radius = 0.945 - bury;
  s.repeat(2 * m.pairs, (a, i) => {
    const pole = s.group(rotor, "Buried magnet");
    pole.rotation.z = a;
    const half = Math.min(0.236, radius * 0.329);
    box(pole, s.black, 0.152, 2 * half + 0.047, 0.049, radius, 0, 0.701, 0.016);
    box(
      pole,
      i % 2 ? s.blue : s.orange,
      0.117,
      2 * half,
      0.064,
      radius,
      0,
      0.713,
      0.009,
    );
    if (i === 0) mark("Buried magnet", pole, radius, 0, 0.751);
    if (bury > 0.017) {
      for (const sign of [-1, 1]) {
        const start: [number, number, number] = [
            radius,
            sign * (half + 0.013),
            0.708,
          ],
          end: [number, number, number] = [0.95, sign * 0.298, 0.708];
        s.rod(pole, s.black, 0.034, start, end);
        if (i === 3 && sign === 1) mark("Flux barrier", pole, ...end);
      }
    }
  });
  const d = vector(s, s.field, 0.847, 1.673, "d-axis"),
    q = vector(s, s.force, 0.847, 1.673, "q-axis");
  // A quarter of a mechanical turn is one full electrical cycle here.
  const cycles = p.speed ? Math.max(1, Math.round(p.speed / 1000)) : 0;
  const mode = point.open
    ? "Open circuit"
    : point.limited
      ? "Limited"
      : point.weakening
        ? "Weakening"
        : "MTPA";
  return s.finish(
    {
      eye: [0.429, 0.234, 1],
      detail: [0.537, 0.228, 0.668],
      closeEye: [0.126, 0.066, 1],
    },
    (phase) => {
      const electrical = phase * cycles * tau,
        angle = electrical / m.pairs;
      rotor.rotation.z = angle;
      for (const slot of slots) {
        const t = electrical - m.pairs * slot.theta;
        slot.set(
          (point.id_A * Math.sin(t) + point.iq_A * Math.cos(t)) / m.limit_A,
        );
      }
      d(angle);
      q(angle + Math.PI / (2 * m.pairs));
      return (
        mode +
        " · " +
        point.current_A.toFixed(1) +
        " A · " +
        point.phase_V.toFixed(1) +
        " V"
      );
    },
  );
}
