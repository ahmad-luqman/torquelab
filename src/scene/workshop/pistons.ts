import type { Assembly, Point } from "./assembly";
import type { Mat, Parent } from "../parts";

// Cylinders travel along local +Y. The front half can be removed without
// cutting the moving piston. Scale the pin-to-crown distance with the bore.
export function piston(s: Assembly, g: Parent, bore: number) {
  const { joint, cyl, ring, al, steel, iron, black, brass } = s;
  const body = joint(g);
  const r = bore / 2;
  cyl(body, al, r * 0.98, bore * 0.55, 0, 0.025 * bore);
  for (const y of [0.14, 0.185, 0.23]) {
    ring(body, black, r * 0.99, r * 0.92, bore * 0.026, 0, y * bore);
    ring(body, steel, r * 0.999, r * 0.92, bore * 0.014, 0, y * bore);
  }
  cyl(body, iron, r * 0.94, bore * 0.022, 0, bore * 0.294);
  cyl(body, brass, r * 0.23, bore * 1.016, 0, 0, 0, "z");
  for (const z of [-1, 1]) {
    cyl(body, steel, r * 0.174, 0.024, 0, 0, z * r * 1.022, "z");
    cyl(body, black, r * 0.095, 0.027, 0, 0, z * r * 1.024, "z");
  }
  return body;
}

export function liner(
  s: Assembly,
  g: Parent,
  bore: number,
  bottom: number,
  top: number,
  fins = 8,
) {
  const { joint, cyl, ring, navy, steel, iron, al } = s;
  const shell = joint(g);
  const r = bore / 2,
    mid = (bottom + top) / 2;
  for (const [part, start] of [
    [g, Math.PI / 2],
    [shell, -Math.PI / 2],
  ] as const) {
    ring(part, iron, r * 1.09, r, top - bottom, 0, mid, 0, "y", Math.PI, start);
    for (let i = 0; i < fins; i++) {
      const y = bottom + ((i + 0.6) / fins) * (top - bottom);
      ring(
        part,
        i % 3 === 0 ? steel : navy,
        r * 1.24,
        r * 1.07,
        Math.min(0.047, ((top - bottom) / fins) * 0.54),
        0,
        y,
        0,
        "y",
        Math.PI,
        start,
      );
    }
    for (const h of [bottom, top])
      ring(part, al, r * 1.18, r, 0.056, 0, h, 0, "y", Math.PI, start);
  }
  cyl(g, navy, r * 1.18, r * 0.32, 0, top + r * 0.16);
  cyl(g, steel, r * 1.1, r * 0.07, 0, top + r * 0.34);
  return shell;
}

// Keep both eyes round while the shank follows its solved endpoints.
export function linkRod(s: Assembly, g: Parent, width: number, m: Mat = s.al) {
  const body = s.joint(g);
  const bar = s.movingPart(
    s.box(body, m, width, 1, width * 0.62, 0, 0, 0, 0.014),
  );
  const insert = s.movingPart(
    s.box(
      body,
      s.iron,
      width * 0.46,
      1,
      width * 0.06,
      0,
      0,
      width * 0.31,
      0.008,
    ),
  );
  const eyes = [1, 0.82].map((scale) => {
    const eye = s.joint(body);
    s.cyl(eye, m, width * 0.88 * scale, width * 0.83, 0, 0, 0, "z");
    s.cyl(eye, s.brass, width * 0.64 * scale, width * 0.94, 0, 0, 0, "z");
    s.cyl(eye, s.steel, width * 0.43 * scale, width * 1.05, 0, 0, 0, "z");
    return eye;
  });
  function set(a: Point, b: Point) {
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    body.position.set(...a);
    body.rotation.z = Math.atan2(-dx, dy);
    eyes[1].position.y = length;
    bar.position.y = insert.position.y = length * 0.5;
    bar.scale.y = Math.max(0.001, length);
    insert.scale.y = Math.max(0.001, length - width * 1.34);
  }
  return { body, eyes, set };
}

export function charge(s: Assembly, g: Parent, r: number) {
  const gas = s.light(0xff721f, 0.5);
  const column = s.movingPart(s.cyl(g, gas, r, 1, 0, 0, 0, "y", 36, 0));
  return (y1: number, y2: number, colour: number, opacity = 0.5) => {
    column.position.y = (y1 + y2) / 2;
    column.scale.y = Math.max(1e-4, y2 - y1);
    column.visible = y2 > y1;
    gas.color.setHex(colour);
    gas.opacity = opacity;
  };
}

// The pin is on the local +X axis. The rear cheek sits behind the rod.
export function crankWeb(
  s: Assembly,
  g: Parent,
  x: number,
  y: number,
  r: number,
  z = 0,
) {
  const web = s.joint(g, x, y, z);
  s.cyl(g, s.navy, r * 1.58, 0.22, x, y, z - 0.49, "z");
  s.ring(g, s.steel, r * 1.54, r * 1.37, 0.24, x, y, z - 0.31, "z");
  s.bolts(s.group(g, "Bearing", x, y, z), r * 1.46, 12, -0.186, r * 0.066);
  s.cyl(web, s.steel, r * 0.38, 1, 0, 0, -0.63, "z");
  s.cyl(web, s.iron, r * 0.6, 0.16, 0, 0, -0.2, "z");
  s.ring(
    web,
    s.brass,
    1.31 * r,
    0.48 * r,
    0.173,
    0,
    0,
    -0.18,
    "z",
    1.9,
    -Math.PI / 2 - 0.95,
  );
  s.box(web, s.orange, 1.64 * r, 0.58 * r, 0.13, 0.4 * r, 0, -0.147, 0.06);
  s.cyl(web, s.steel, r * 0.24, 0.27, r, 0, -0.045, "z");
  return web;
}

// A rigid triangular link, with one journal at the origin. The measured
// coordinates fix its shape once, then only the pose changes per frame.
export function rocker(s: Assembly, g: Parent, a: Point, b: Point, c: Point) {
  const part = s.joint(g);
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    zero = Math.atan2(dy, dx);
  const pins: [number, number][] = [
    [0, 0],
    [dx, dy],
    [c[0] - a[0], c[1] - a[1]],
  ];
  s.plate(part, s.orange, pins, 0.11, -0.015, 0.04);
  for (const [x, y] of pins) {
    if (x || y) s.rod(part, s.orange, 0.111, [0, 0, 0], [x, y, 0]);
    s.cyl(part, s.orange, 0.177, 0.18, x, y, 0, "z");
    s.cyl(part, s.brass, 0.116, 0.205, x, y, 0, "z");
    s.cyl(part, s.iron, 0.077, 0.26, x, y, 0, "z");
  }
  function set(p: Point, q: Point) {
    part.position.set(...p);
    part.rotation.z = Math.atan2(q[1] - p[1], q[0] - p[0]) - zero;
  }
  return { part, set };
}
