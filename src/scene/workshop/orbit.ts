import { T, tau, type Assembly, type Point } from "./assembly";
import type { Parent } from "../parts";
import { surface } from "./surface";

// Both orbital benches use the same enlarged bus. Solar array area is
// represented by changing the length of each wing symmetrically.
export function satellite(s: Assembly, g: Parent, area = 4) {
  const { brass, al, steel, navy, box, cyl } = s;
  const width = 0.998 * Math.sqrt(area / 4);
  box(g, brass, 0.699, 0.526, 0.544, 0, 0, 0, 0.041);
  for (let i = -2; i <= 2; i++)
    box(g, s.copper, 0.68, 0.017, 0.555, 0, i * 0.082, 0, 0.004);
  cyl(g, navy, 0.211, 0.158, 0, 0.341, 0);
  cyl(g, al, 0.187, 0.149, 0, 0.456, 0);
  cyl(g, steel, 0.051, 0.312, 0, 0.589, 0);
  s.ball(g, s.cream, 0.07, 0, 0.767, 0);
  box(g, steel, 0.501, 0.352, 0.077, 0, 0, 0.299, 0.018);
  const cells = new T.MeshBasicMaterial({ color: 0x265cc0, toneMapped: false });
  for (const sign of [-1, 1]) {
    const wing = s.group(g, "Solar panel", sign * (0.538 + width / 2), 0, 0);
    cyl(g, steel, 0.062, 0.412, sign * 0.428, 0, 0, "x");
    box(wing, al, width + 0.036, 0.577, 0.052, 0, 0, 0, 0.018);
    for (let i = 0; i < 7; i++)
      for (let j = 0; j < 4; j++) {
        box(
          wing,
          cells,
          width / 7 - 0.013,
          0.119,
          0.061,
          ((i - 3) * width) / 7,
          (j - 1.5) * 0.131,
          0,
          0,
        );
      }
  }
  return cells;
}

// An illuminated graticule with a fixed solar direction. In the close-up
// use just a strip across the limb, in orbit use the full sphere.
export function planet(s: Assembly, g: Parent, r: number, limb = false) {
  const grid = surface(144, 64);
  const colors: number[] = [];
  const day = new T.Color(0x278bd0),
    night = new T.Color(0x102a4c),
    line = new T.Color(0x66cbe9);
  grid.set((u, v, i, j): Point => {
    const lon = limb ? (u - 0.5) * 0.959 : tau * u,
      lat = limb ? 1.426 - (v - 0.5) * 0.636 : Math.PI * (v - 0.5);
    const x = limb
      ? Math.cos(lat) * Math.sin(lon)
      : Math.sin(lon) * Math.cos(lat);
    const y = Math.sin(lat),
      z = Math.cos(lon) * Math.cos(lat);
    const pt: Point = limb
      ? [
          r * Math.sin(lon) * Math.cos((v - 0.5) * 0.373),
          r * (Math.cos(lon) * Math.cos((v - 0.5) * 0.373) - 1),
          r * Math.sin((v - 0.5) * 0.373),
        ]
      : [r * x, r * y, r * z];
    const fraction = limb
      ? 0.713 - 0.358 * v
      : Math.max(0, Math.min(1, 0.081 - 0.963 * x));
    const color = night.clone().lerp(day, fraction);
    if (i % 12 === 0 || j % 8 === 0) color.lerp(line, 0.089 + 0.172 * fraction);
    colors.push(...color.toArray());
    return pt;
  }, false);
  grid.geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  s.mesh(
    g,
    grid.geometry,
    new T.MeshBasicMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      toneMapped: false,
    }),
  );
  return grid;
}
