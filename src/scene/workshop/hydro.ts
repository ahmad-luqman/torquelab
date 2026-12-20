import { T, tau, type Assembly, type Point } from "./assembly";
import { surface } from "./surface";

// Plan view, with a vertical shaft and positive whirl about +Y.
export const polarY = (r: number, a: number, y: number): Point => [
  r * Math.cos(a),
  y,
  -r * Math.sin(a),
];
export function draftTube(s: Assembly, r: number, top: number, depth: number) {
  for (const [part, offset] of [
    [s.root, 0],
    [s.cover, Math.PI],
  ] as const) {
    const wall = surface(46, 5);
    wall.set((u, v) =>
      polarY(r * (1 + 0.288 * v * v), u * Math.PI + offset, top - depth * v),
    );
    const lining = s.navy.clone();
    lining.side = T.DoubleSide;
    s.mesh(part, wall.geometry, lining);
  }
  for (const [rad, y] of [
    [r, top],
    [r * 1.288, top - depth],
  ])
    s.ring(s.root, s.steel, rad + 0.059, rad - 0.036, 0.072, 0, y, 0);
  s.mark("Draft tube", s.root, 0, top - depth, 1.27 * r);
}
export function gates(
  s: Assembly,
  count: number,
  r: number,
  y: number,
  length: number,
  height: number,
  angle: number,
) {
  s.repeat(count, (t, i) => {
    const a = t + Math.PI / count,
      at = polarY(r, a, y);
    const gate = s.group(s.root, "Wicket gate", ...at);
    gate.rotation.y = a + Math.PI / 2 + angle;
    s.box(gate, s.teal, length, height, 0.064, 0, 0, 0, 0.029);
    s.cyl(gate, s.brass, 0.052, height + 0.134);
    s.cyl(gate, s.steel, 0.037, 0.042, 0, height / 2 + 0.077, 0, "y", 6);
    if (i === 0) s.mark("Guide vanes", gate, 0, height / 2);
  });
}

export function whirlArrow(
  s: Assembly,
  r: number,
  y: number,
  whirl: number,
  unit: number,
) {
  // Place it on the near edge, where counter-clockwise motion points right.
  if (Math.abs(whirl) < 1e-5) return;
  const a = -Math.PI / 2,
    extent = Math.min(1.634, (Math.abs(whirl) * unit) / r) * Math.sign(whirl);
  const trace = Array.from({ length: 13 }, (_, i) =>
    polarY(r, a + (extent * i) / 12, y),
  );
  s.pipe(s.guides, s.force, 0.02, ...trace.slice(0, 10));
  s.arrow(s.guides, s.force, trace[9], trace[12], 0.031);
}
export function shaft(s: Assembly, y: number) {
  const rotor = s.joint();
  s.cyl(rotor, s.steel, 0.132, y + 0.4, 0, y / 2 - 0.2);
  s.cyl(rotor, s.navy, 0.309, 0.157, 0, y - 0.161);
  s.cyl(rotor, s.brass, 0.245, 0.09, 0, y - 0.044);
  s.box(rotor, s.orange, 0.132, 0.034, 0.188, 0, y + 0.006, 0.091);
  s.mark("Shaft", rotor, 0, y);
  return rotor;
}

export function volute(s: Assembly, r: number, y: number) {
  const shell = s.navy.clone();
  shell.side = T.DoubleSide;
  const path = (u: number, v: number) => {
    const a = -Math.PI / 2 + u * tau,
      rad = 0.487 - 0.342 * u;
    return polarY(r + rad + rad * Math.cos(v), a, y + rad * Math.sin(v));
  };
  for (const [part, start] of [
    [s.root, Math.PI],
    [s.cover, 0],
  ] as const) {
    const wall = surface(128, 20);
    wall.set((u, v) => path(u, start + v * Math.PI));
    s.mesh(part, wall.geometry, shell);
    s.ring(
      part,
      s.navy,
      0.492,
      0.434,
      2.358,
      -1.173,
      y,
      r + 0.487,
      "x",
      Math.PI,
      start === 0 ? Math.PI : 0,
    );
  }
  s.ring(s.root, s.steel, 0.603, 0.409, 0.139, -2.354, y, r + 0.487, "x");
  s.ring(s.root, s.brass, 0.534, 0.434, 0.066, -2.461, y, r + 0.487, "x");
  for (const offset of [0, Math.PI]) {
    const lip = Array.from({ length: 53 }, (_, i) => path(i / 52, offset));
    s.pipe(s.root, s.steel, 0.032, ...lip);
  }
  s.mark("Spiral casing", s.root, -1.558, y, r + 0.487);
}

// Span along X, local chord along Z. Camber changes the inlet slope
// while leaving the trailing edge tangent to the requested pitch.
export function foil(
  root: number,
  tip: number,
  chord: number,
  camber: number,
  rounded = false,
) {
  const skin = surface(32, 18);
  skin.set((u, v) => {
    const a = tau * u,
      t = (1 - Math.cos(a)) * 0.5;
    const c = rounded
      ? chord *
        (0.66 + 0.36 * Math.sin(v * Math.PI * 0.8)) *
        Math.sqrt(1 - 0.937 * v ** 9)
      : chord;
    const y =
      0.058 * c * Math.sin(a) * (1.22 - 0.84 * t) +
      0.5 * c * Math.tan(camber) * (1 - t) ** 2;
    return [root + (tip - root) * v, y, c * (t - 0.5)];
  });
  return skin.geometry;
}
