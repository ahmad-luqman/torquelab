import { assembly, tau, type Params, type Point, vec } from "../assembly";
import { inlineFour } from "../inline";
import {
  engines,
  halfSpan_m,
  mountStudy,
  torqueStudy,
} from "../../../sim/workshop/benches/engine-mounts";
import { offset } from "../../../sim/catalog";

export default function build(p: Params) {
  const s = assembly(),
    { root, steel, navy, orange, iron, al, cyl, box, mark } = s;
  const roll = p.motion ? torqueStudy(p).r : undefined;
  const bounce = mountStudy(p).now;
  const engine = inlineFour(
    s,
    root,
    [0, 1, 2, 3].map((i) => offset(engines[p.order], i)),
  );
  const { body } = engine;
  const scale = 6,
    end = halfSpan_m * scale,
    side = roll ? scale * roll.half : 0.835;
  // Bound the largest visible edge displacement, using one gain across the
  // whole cycle. Roll is measured about the static loaded position.
  const peak = roll
    ? roll.peak * side
    : scale * (bounce.peak.x + halfSpan_m * bounce.peak.theta);
  const gain = Math.min(roll ? 250 : 1000, 0.294 / Math.max(peak, 1e-10));
  const base = -1.874;
  const feet: (() => void)[] = [];
  for (const sign of [-1, 1]) {
    const x = sign * end;
    box(root, navy, 0.623, 0.192, 2 * side + 0.737, x, base - 0.17, 0, 0.056);
    box(root, steel, 2 * end, 0.149, 0.251, 0, base - 0.19, sign * side);
    box(body, al, 0.299, 0.153, side * 2 + 0.341, x, -0.922);
    for (const dir of [-1, 1]) {
      const z = dir * side;
      cyl(root, steel, 0.266, 0.129, x, base, z);
      cyl(body, orange, 0.24, 0.112, x, -1.051, z);
      const bearing = s.joint();
      cyl(bearing, iron, 0.179, 1, 0, 0, 0, "y", 36, 0);
      for (let i = -2; i <= 2; i++)
        cyl(bearing, s.black, 0.219, 0.111, 0, 0.187 * i);
      cyl(bearing, s.brass, 0.203, 0.072, 0, 0);
      const rest = vec(x, -1.058, z);
      const anchor: Point = [x, base, z];
      feet.push(() => {
        const pt = rest
          .clone()
          .applyQuaternion(body.quaternion)
          .add(body.position);
        s.span(bearing, anchor, [pt.x, pt.y, pt.z]);
      });
    }
  }
  s.rod(
    s.guides,
    s.water,
    0.009,
    [-end - 0.486, -1.05, side + 0.301],
    [end + 0.486, -1.05, side + 0.301],
  );
  mark("Static reference", root, -end, -1.05, side + 0.301);
  mark("Engine block", body, 0, 1.183, 0.464);
  mark("Flywheel", engine.shaft, 1.973, 0.581, 0);
  mark("Mount", root, end, -1.482, side + 0.199);
  mark("Frame", root, -end, base - 0.233, side + 0.19);
  return s.finish(
    {
      eye: roll ? [1, 0.239, 0.606] : [0.432, 0.255, 1],
      focus: [0, -0.367, 0],
      toggle: ["Assemble", "Cutaway"],
      detail: [0.845, -0.821, 0.419],
    },
    (phase, closed) => {
      const t = tau * phase;
      engine.update(t * (roll ? 2 : 1), closed);
      const legend = " ×" + gain.toFixed(gain < 10 ? 1 : 0);
      if (roll) {
        const sample = roll.samples[Math.min(719, Math.floor(720 * phase))];
        body.rotation.x = -(sample.roll - roll.rest) * gain;
        feet.forEach((set) => set());
        return (
          "Roll" +
          legend +
          " · " +
          ((sample.roll * 180) / Math.PI).toFixed(3) +
          "°"
        );
      }
      const { theta, x } = bounce.at(t);
      body.position.y = scale * x * gain;
      body.rotation.z = theta * gain;
      feet.forEach((set) => set());
      return "Motion" + legend + " · " + (x * 1e6).toFixed(1) + " µm lift";
    },
  );
}
