import { polar, tau, type Assembly, type Point } from "./assembly";
import { surface } from "./surface";
import type { Mat, Parent } from "../parts";

// Machines share a bed, shaft and removable front shield. Keep the drive
// end on +Z so a front view also reads like the winding diagrams.
export function motorFrame(s: Assembly, inner = 1.523, nose = 1.064) {
  const { root, navy, steel, brass, cyl, ring, cover } = s;
  ring(root, navy, 1.814, inner, 1.439, 0, 0, -0.054, "z");
  cyl(root, s.iron, 1.784, 0.093, 0, 0, -0.784, "z");
  for (const z of [-0.711, 0.658])
    ring(root, steel, 1.866, inner, 0.107, 0, 0, z, "z");
  for (let i = -4; i <= 4; i++)
    ring(root, navy, 1.881, 1.791, 0.049, 0, 0, 0.122 * i, "z");
  s.bolts(root, 1.725, 16, 0.718, 0.061);
  for (const sign of [-1, 1]) {
    s.box(root, navy, 0.293, 0.518, 1.274, sign * 1.063, -1.678, 0, 0.071);
    s.box(root, steel, 0.757, 0.161, 1.431, sign * 1.146, -1.965, 0, 0.04);
    for (const z of [-0.488, 0.488])
      cyl(root, s.black, 0.071, 0.081, sign * 1.359, -1.859, z, "y", 6);
  }
  ring(cover, navy, 1.788, 1.619, nose - 0.654, 0, 0, (nose + 0.654) / 2, "z");
  ring(cover, navy, 1.814, 0.164, 0.132, 0, 0, nose, "z");
  ring(cover, steel, 0.728, 0.163, 0.188, 0, 0, nose + 0.112, "z");
  ring(cover, brass, 0.343, 0.157, 0.218, 0, 0, nose + 0.127, "z");
  s.bolts(cover, 1.661, 12, nose + 0.077, 0.069);
  const shaft = s.joint();
  const end = nose + 0.672;
  cyl(shaft, steel, 0.152, end + 1.124, 0, 0, (end - 1.124) / 2, "z");
  s.box(shaft, s.brass, 0.094, 0.059, 0.419, 0, 0.145, end - 0.244, 0.013);
  cyl(shaft, s.iron, 0.061, 0.038, 0, 0, end, "z");
  s.mark("Output shaft", shaft, 0, 0, end);
  return shaft;
}

// Current marks use a dot for +Z and a cross for -Z. Their size follows
// the instantaneous current, with a fixed reference ring at zero.
export function currentMark(
  s: Assembly,
  parent: Parent,
  at: Point,
  r: number,
  ink: Mat = s.force,
) {
  const g = s.group(parent, "Conductor", ...at);
  s.cyl(g, s.black, r, 0.027, 0, 0, 0, "z", 24, 0);
  const plus = s.joint(g),
    minus = s.joint(g);
  s.cyl(plus, ink, 0.549 * r, 0.023, 0, 0, 0.022, "z", 16, 0);
  for (const t of [-1, 1])
    s.box(minus, ink, r * 0.331, 1.477 * r, 0.019, 0, 0, 0.026, 0).rotation.z =
      (t * Math.PI) / 4;
  return (v: number) => {
    plus.visible = v > 0.006;
    minus.visible = v < -0.006;
    const q = Math.min(1, Math.sqrt(Math.abs(v)));
    for (const o of [plus, minus]) o.scale.set(q, q, 1);
  };
}

export function poleCoil(
  s: Assembly,
  g: Parent,
  x: number,
  dy: number,
  dz: number,
  count = 5,
  step = 0.072,
  wire = s.copper,
) {
  for (let i = 0; i < count; i++) {
    const px = x + (i - (count - 1) / 2) * step;
    const points: Point[] = [];
    for (const [a, b] of [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ]) {
      const corner: Point[] = [
        [px, a * dy, b * (dz - 0.083)],
        [px, a * (dy - 0.028), b * (dz - 0.028)],
        [px, a * (dy - 0.083), b * dz],
      ];
      points.push(...(a * b > 0 ? corner : corner.reverse()));
    }
    s.pipe(g, wire, step * 0.444, ...points, points[0]);
  }
}

// An end-on current belt for an arbitrary number of phases. Each pole
// group has a return side a half electrical cycle away.
export function statorBelts(s: Assembly, phases = 3, pairs = 1, slots = 3) {
  const colors = [s.hot, s.water, s.force];
  const sets = Array.from({ length: phases }, (_, k) => {
    const axes = Array.from({ length: 2 * pairs }, (_, i) => {
      const offset =
        (k * (phases === 2 ? Math.PI / 2 : tau / phases) +
          Math.PI / 2 +
          Math.PI * i) /
        pairs;
      const pitch = Math.PI / (phases * pairs * slots);
      const pieces = Array.from({ length: slots }, (_, j) => {
        const t = offset + (j + 0.5 - slots * 0.5) * pitch;
        const g = s.group(s.root, "Winding");
        g.rotation.z = t;
        const width = 1.39 * pitch;
        s.box(g, s.iron, 0.349, width * 0.983, 1.341, 1.344, 0, 0, 0.029);
        s.box(g, s.copper, 0.241, width * 0.644, 1.496, 1.326, 0, 0, 0.063);
        s.box(g, s.steel, 0.085, width * 0.786, 1.371, 1.118, 0, 0, 0.017);
        return currentMark(
          s,
          g,
          [1.324, 0, 0.766],
          Math.min(0.103, width * 0.295),
          colors[k % 3],
        );
      });
      return (value: number) =>
        pieces.forEach((set) => set((i % 2 ? -1 : 1) * value));
    });
    return (current: number) => axes.forEach((set) => set(current));
  });
  s.mark("Stator windings", s.root, 0, 1.328, 0.762);
  return sets;
}

export function vector(
  s: Assembly,
  mat: Mat,
  z: number,
  length = 1,
  label?: string,
) {
  const arrow = s.arrow(s.guides, mat, [0, 0, z], [0, 0, z], 0.031);
  const tip = label ? s.joint(s.guides) : undefined;
  if (label && tip) s.mark(label, tip);
  return (angle: number, fraction = 1) => {
    const point = polar(length * fraction, angle, z);
    arrow.set([0, 0, z], point);
    tip?.position.set(...point);
  };
}

export function torqueArc(s: Assembly, r: number, start: number, z: number) {
  const band = surface(32, 1, true);
  const line = s.movingPart(s.mesh(s.guides, band.geometry, s.force));
  const head = s.arrow(s.guides, s.force, [0, 0, z], [0, 0, z], 0.029);
  return (angle: number) => {
    line.visible = Math.abs(angle) > 0.012;
    const base = angle - Math.sign(angle) * Math.min(Math.abs(angle), 0.168);
    band.set(
      (u, v) => polar(r + 0.052 * (v - 0.5), start + u * base, z),
      false,
    );
    head.set(polar(r, start + base, z), polar(r, start + angle, z));
  };
}

// Slot centres match the winding integrals. Positive ampere-turns go
// into the page (red) and negative ones out of it (blue).
export function slotConductors(s: Assembly, count: number) {
  const pitch = tau / count,
    width = Math.min(0.471, pitch * 1.246);
  const radius = Math.min(0.115, width * 0.414);
  const wires = Array.from({ length: count }, (_, i) => {
    const theta = (i + 0.5) * pitch;
    const slot = s.group(s.root, "Slot");
    slot.rotation.z = theta;
    s.box(
      slot,
      s.iron,
      0.381,
      width,
      1.33,
      1.352,
      0,
      0,
      Math.min(0.021, width * 0.119),
    );
    s.box(
      slot,
      s.copper,
      0.214,
      width * 0.847,
      1.461,
      1.374,
      0,
      0,
      Math.min(0.014, width * 0.094),
    );
    s.box(slot, s.steel, 0.092, width * 0.886, 1.357, 1.18, 0, 0, 0.009);
    const ink = s.light(0xff5d38);
    const dot = s.movingPart(
      s.cyl(slot, ink, radius, 0.035, 1.374, 0, 0.761, "z", 16, 0),
    );
    return {
      theta,
      set(value: number) {
        ink.color.setHex(value < 0 ? 0x49c7ff : 0xff5d38);
        const size = Math.sqrt(Math.min(1, Math.abs(value)));
        dot.visible = size > 0.013;
        dot.scale.set(size, size, 1);
      },
    };
  });
  s.mark("Slot currents", s.root, ...polar(1.377, Math.PI * 0.73, 0.771));
  return wires;
}
