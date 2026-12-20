import {
  ultrasonicState,
  ring as stator,
  surfacePoint,
} from "../../../sim/workshop/benches/ultrasonic-motor";
import { assembly, tau, T, type Params } from "../assembly";
import { surface } from "../surface";
import { polarY } from "../hydro";

export default function build(p: Params) {
  const s = assembly(),
    { root, steel, navy, brass, ring, cyl, mark } = s;
  const { drive, wave, run } = ultrasonicState(p);
  const radius = 1.61,
    unit = radius / stator.radius_m;
  // Both displacement components have the same magnification. Limit it
  // at large amplitudes so neighbouring sections never cross.
  const gain = p.amp > 1.8 ? 600 : 1000;
  const rise = unit * gain,
    crest = rise * (wave.forward_m + wave.backward_m);
  const base = crest + (p.preload > 0 ? 0 : 0.186);
  const depth =
    rise * Math.abs(wave.net_m) * (1 - Math.cos(Math.PI * run.contact));
  const rotor = s.joint();
  ring(rotor, navy, 1.946, 1.221, 0.228, 0, 0.165);
  ring(rotor, s.orange, 1.899, 1.299, 0.066, 0, 0.033);
  ring(rotor, steel, 1.94, 1.882, 0.151, 0, 0.177);
  cyl(rotor, brass, 0.38, 0.314, 0, 0.186);
  cyl(rotor, steel, 0.155, 0.654, 0, 0.352);
  s.repeat(12, (a) => {
    const arm = s.group(rotor, "Rotor spoke");
    arm.rotation.y = a;
    s.box(arm, steel, 0.978, 0.079, 0.114, 0.797, 0.206, 0, 0.019);
    s.box(arm, s.cream, 0.467, 0.018, 0.057, 1.595, 0.284, 0, 0.007);
    cyl(arm, brass, 0.055, 0.037, 1.311, 0.301, 0, "y", 6);
  });
  mark("Rotor", rotor, -1.456, 0.29, 0.606);
  const n = stator.waves * 28;
  const sheet = surface(n, 4, true);
  const metal = steel.clone();
  metal.side = T.DoubleSide;
  s.movingPart(s.mesh(root, sheet.geometry, metal));
  mark("Flexing stator", root, 0, -0.107, 1.821);
  const rows = [0, 1].map((row) => {
    const paints = [s.light(0xeb621e, 0.67), s.light(0x3babfa, 0.67)];
    const pitch = Math.PI / stator.waves;
    s.repeat(stator.waves * 2, (a, i) => {
      ring(
        root,
        paints[i % 2],
        1.879,
        1.308,
        0.108,
        0,
        -0.614 - row * 0.147,
        0,
        "y",
        pitch * 0.919,
        a + (0.5 * row - 0.46) * pitch,
      );
    });
    mark(
      row ? "Piezo B" : "Piezo A",
      root,
      row ? 0.67 : -0.67,
      -0.614 - row * 0.147,
      1.681,
    );
    return paints;
  });
  ring(root, navy, 1.967, 1.189, 0.194, 0, -0.938);
  ring(root, brass, 1.898, 1.328, 0.051, 0, -0.822);
  const dots = Array.from({ length: stator.waves * 8 }, (_, i) => {
    const o = s.movingPart(s.ball(s.guides, i % 2 ? s.force : s.hot, 0.043));
    return { o, index: (i * n) / (stator.waves * 8) };
  });
  const sections = Array.from({ length: n + 1 }, (_, i) => ({
    x: ((tau * i) / n) * stator.radius_m,
    u: 0,
    w: 0,
  }));
  const origin = -Math.PI / 2;
  const marker = s.movingPart(s.ball(root, s.field, 0.063));
  mark("Surface point", marker);
  const steps = Math.max(-4, Math.min(4, Math.round(p.speed / 30)));
  return s.finish(
    {
      eye: [0.47, 0.543, 1],
      detail: [0.071, -0.074, 1.284],
      closeEye: [0.3, 0.246, 1],
      zoom: 0.458,
      toggle: ["Lower rotor", "Lift rotor"],
    },
    (phase, lowered) => {
      s.guides.visible = true;
      rotor.position.y = base + (lowered ? 0 : 0.369);
      rotor.rotation.y = (-phase * tau * steps) / 12;
      for (const pos of sections) {
        const at = surfacePoint(drive, pos.x, phase / drive.hz);
        pos.u = at.u_m * rise;
        pos.w = at.w_m * rise;
      }
      sheet.set((u, _v, i, j) => {
        const q = sections[i],
          top = j < 2 || j === 4;
        const r = j === 1 || j === 2 ? 1.879 : 1.307;
        const a = origin + tau * u + (q.u / radius) * (top ? 1 : -0.323);
        return polarY(r, a, q.w - (top ? 0 : 0.229));
      });
      dots.forEach(({ o, index }) => {
        const pos = sections[Math.round(index)];
        o.visible = p.preload > 0 && pos.w >= base - Math.max(depth, 0.009);
        o.position.set(
          ...polarY(
            radius,
            origin + pos.x / stator.radius_m + pos.u / radius,
            pos.w + 0.019,
          ),
        );
      });
      const at = sections[0];
      marker.position.set(
        ...polarY(1.865, origin + at.u / radius, at.w + 0.032),
      );
      rows.forEach((paints, row) =>
        paints.forEach((m, i) => {
          const signal = Math.cos(tau * phase - row * drive.lag) * (i ? -1 : 1);
          m.color.setHex(signal > 0 ? 0xff692d : 0x268ef2);
          m.opacity = 0.169 + (p.amp ? 0.761 * Math.abs(signal) : 0);
        }),
      );
      return (
        "Motion ×" +
        gain +
        " · " +
        (Math.abs(wave.net_m) < 1e-15
          ? "Standing wave"
          : wave.net_m > 0
            ? "Forward wave"
            : "Reverse wave")
      );
    },
  );
}
