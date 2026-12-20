import {
  wingMotion,
  wingInstant,
  stripForce,
  halfSpan_m,
  chord_m,
} from "../../../sim/workshop/benches/flapping-wing";
import { assembly, T, tau, wrap, type Params, type Point } from "../assembly";
import { surface } from "../surface";
export default function build(p: Params) {
  const s = assembly(),
    { root, navy, al, brass, orange, mark } = s;
  const m = wingMotion(p),
    span = 3,
    chord = (span * chord_m) / halfSpan_m;
  // View from the tail, with solver X forward along -Z, Y to port
  // along -X, and altitude on +Y.
  const pod = surface(36, 19);
  pod.set((u, v) => {
    const r =
      0.269 * Math.sqrt(Math.max(0, 1 - (2 * v - 1) ** 2)) * (1.25 - 0.69 * v);
    return [
      r * Math.cos(u * tau),
      0.806 * r * Math.sin(u * tau) - 0.057,
      -1.151 + 1.892 * v,
    ];
  });
  const paint = s.paint(0x115279);
  paint.side = T.DoubleSide;
  s.mesh(root, pod.geometry, paint);
  s.ball(root, orange, 0.178, 0, -0.043, -0.733).scale.set(1, 1.149, 1.869);
  s.cyl(root, s.steel, 0.069, 1.258, 0, -0.078, 1.13, "z");
  s.box(root, navy, 1.293, 0.058, 0.478, 0, -0.039, 1.609, 0.026);
  s.box(root, orange, 0.076, 0.478, 0.396, 0, 0.168, 1.656, 0.031);
  s.cyl(root, brass, 0.086, 0.942, 0, 0.061, 0.003, "z");
  mark("Hinge", root, 0, 0.062, 0.44);
  const speed = p.freq > 0 ? Math.max(1, Math.round(p.freq)) : 0;
  // Sample a full physical stroke, independent of the number of strokes
  // played per loop. Left and right can have different peak tip positions
  // and the largest force can occur between the usual camera samples.
  const sides = [1, -1] as const;
  const samples = sides.flatMap((side) =>
    Array.from({ length: 64 }, (_, i) => ({
      side,
      now: wingInstant(m, side, i / 64),
      tip: stripForce(m, side, i / 64, halfSpan_m, 0).theta,
    })),
  );
  const peak = Math.max(...samples.map(({ now }) => Math.hypot(...now.force)));
  const scale = peak > 1e-9 ? 1.187 / peak : 0;
  function arrows(side: number, now: ReturnType<typeof wingInstant>) {
    const x = -side * span * 0.608 * Math.cos(now.phi),
      y = 0.064 + span * 0.608 * Math.sin(now.phi);
    const [forward, left, up] = now.force;
    const at: Point = [x, y, 0.08],
      load: Point = [x - scale * left, y + scale * up, 0.08 - scale * forward],
      lateral: Point = [x - scale * left, y, 0.08];
    return { at, load, lateral };
  }
  const envelope: Point[] = [];
  for (const { side, now, tip } of samples) {
    const { load, lateral } = arrows(side, now);
    envelope.push(load, lateral);
    const cosPhi = Math.cos(now.phi),
      sinPhi = Math.sin(now.phi);
    for (const edge of [-chord / 2, chord / 2]) {
      const rise = edge * Math.sin(tip);
      envelope.push([
        -side * (span * cosPhi - rise * sinPhi),
        0.064 + span * sinPhi + rise * cosPhi,
        -edge * Math.cos(tip),
      ]);
    }
  }
  const wings = sides.map((side) => {
    const wing = s.joint(root, 0, 0.064, 0);
    const profile = surface(32, 32, true);
    const mat = new T.MeshStandardMaterial({
      roughness: 0.44,
      metalness: 0.126,
      side: T.DoubleSide,
    });
    const colors = [];
    for (let j = 0; j <= 32; j++)
      for (let i = 0; i <= 32; i++) {
        const color = new T.Color(
          j >= 30
            ? 0xff6228
            : j === 28 || j % 4 === 0 || i < 3 || i > 29
              ? 0x256487
              : side > 0
                ? 0x9fe2ff
                : 0xffe6aa,
        );
        colors.push(...color.toArray());
      }
    profile.geometry.setAttribute(
      "color",
      new T.Float32BufferAttribute(colors, 3),
    );
    mat.vertexColors = true;
    s.movingPart(s.mesh(wing, profile.geometry, mat));
    const end = s.joint(wing, -side * span);
    s.box(end, orange, 0.033, 0.037, chord, 0, 0, 0, 0.013);
    s.cyl(wing, brass, 0.069, 0.431, -side * 0.278, 0, 0, "x");
    s.cyl(wing, al, 0.027, span, (-side * span) / 2, 0, 0, "x");
    mark(side > 0 ? "Left tip" : "Right tip", end, 0, 0, -chord * 0.423);
    const load = s.arrow(s.guides, s.force, [0, 0, 0], [0, 0, 0], 0.037);
    const lateral = s.arrow(s.guides, s.water, [0, 0, 0], [0, 0, 0], 0.024);
    const path: Point[] = [];
    for (let i = 0; i <= 22; i++) {
      const a = (i / 11 - 1) * m.flap_rad * (side > 0 ? m.leftScale : 1);
      path.push([-side * span * Math.cos(a), 0.064 + span * Math.sin(a), 0]);
    }
    if (p.flap > 0) s.pipe(s.guides, s.light(0x7cb7ce, 0.463), 0.012, ...path);
    return (cycle: number) => {
      const now = wingInstant(m, side, cycle);
      wing.rotation.z = -side * now.phi;
      const tip = stripForce(m, side, cycle, halfSpan_m, 0).theta;
      end.rotation.x = tip;
      profile.set((u, v) => {
        const a = tau * u,
          f = chord * 0.5 * Math.cos(a),
          h = 0.044 * Math.sin(a) * (1 + 0.345 * Math.cos(a));
        const t = m.incidence_rad + (tip - m.incidence_rad) * v;
        return [
          -side * span * v,
          f * Math.sin(t) + h * Math.cos(t),
          -f * Math.cos(t) + h * Math.sin(t),
        ];
      });
      const ends = arrows(side, now);
      load.set(ends.at, ends.load);
      lateral.set(ends.at, ends.lateral);
      return now;
    };
  });
  return s.finish(
    {
      eye: [0.392, 0.468, 1],
      focus: [0, 0, 0.127],
      detail: [-1.68, 0, 0],
      zoom: 0.499,
      envelope,
    },
    (phase) => {
      const now = wrap(phase * speed),
        left = wings[0](now),
        right = wings[1](now);
      return (
        "Lift " +
        (left.force[2] + right.force[2]).toFixed(1) +
        " N · Roll " +
        (left.roll_Nm + right.roll_Nm).toFixed(2) +
        " N·m"
      );
    },
  );
}
