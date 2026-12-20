import {
  screwPoint,
  screwSetup,
  surfaceHeight,
  wetSpan,
  bladeHeight,
  momentArm,
  type ScrewSetup,
} from "../../../sim/workshop/benches/archimedes-screw";
import {
  assembly,
  T,
  tau,
  wrap,
  turns,
  type Params,
  type Assembly,
} from "../assembly";
import { surface } from "../surface";

// Sample the same wet annuli as the volume integral. At each (r,theta)
// water extends along the axis only until the free surface or next flight.
// A full pocket translates without spinning. Only the two ends need clipping.
function waterPocket(setup: ScrewSetup) {
  const {
    pitch_m: pitch,
    slope_rad: slope,
    outer_m: r,
    inner_m: b,
    blades,
  } = setup;
  const level = surfaceHeight(setup),
    gap = pitch / blades,
    sin = Math.sin(slope);
  const wet = Array.from({ length: 11 }, (_, i) => {
    const rad = b + ((r - b) * i) / 10;
    const angles = wetSpan(setup, rad, level);
    const lowest = -Math.asin(Math.min(1, momentArm(setup) / rad));
    return { rad, angles: angles ?? [lowest, lowest] };
  });
  const cols = 36;
  // Trace the lower face outwards, the outside wall, then back along
  // the free surface. Closing the inside seals the liquid at the shaft.
  const grid = surface(cols, 22);
  grid.set((u, _v, _i, j) => {
    const { rad, angles } = wet[j <= 10 ? j : 21 - j < 0 ? 0 : 21 - j];
    const a = angles[0] + u * (angles[1] - angles[0]);
    const depth =
      angles[0] === angles[1]
        ? 0
        : sin < 1e-9
          ? gap
          : Math.min(
              gap,
              Math.max(0, (level - bladeHeight(setup, rad, a)) / sin),
            );
    return [
      (pitch * a) / tau + (j > 10 && j < 22 ? depth : 0),
      -rad * Math.cos(a),
      rad * Math.sin(a),
    ];
  }, false);
  return grid.geometry;
}

function contents(s: Assembly, g: T.Group, setup: ScrewSetup) {
  const { pitch_m: pitch, length_m: length, blades } = setup;
  const gap = pitch / blades,
    shape = waterPocket(setup),
    original = shape.attributes.position.array;
  shape.computeBoundingBox();
  const { min, max } = shape.boundingBox!;
  const liquid = s.light(0x19baff, 0.695);
  const start = Math.floor(-max.x / gap) - 1;
  const parcels = Array.from(
    { length: Math.ceil((length - min.x) / gap) - start + 1 },
    (_, i) => {
      const geometry = shape.clone();
      const points = geometry.getAttribute("position") as T.BufferAttribute;
      points.setUsage(T.DynamicDrawUsage);
      const mesh = s.movingPart(s.mesh(g, geometry, liquid));
      mesh.frustumCulled = false;
      return { mesh, points, slot: i + start, clipped: false };
    },
  );
  shape.dispose();
  return (shift: number) => {
    for (const parcel of parcels) {
      const { points, mesh, slot } = parcel,
        base = (slot + shift) * gap;
      mesh.visible = base + max.x > 0 && base + min.x < length;
      if (!mesh.visible) continue;
      mesh.position.x = base - length / 2;
      const clip = base + min.x < 0 || base + max.x > length;
      if (clip || parcel.clipped) {
        for (let k = 0; k < points.count; k++)
          points.setX(
            k,
            Math.max(-base, Math.min(length - base, original[k * 3])),
          );
        points.needsUpdate = true;
        mesh.geometry.computeBoundingSphere();
      }
      parcel.clipped = clip;
    }
  };
}

export default function build(p: Params) {
  const s = assembly(),
    { root, navy, steel, brass, ring, cyl, mark } = s;
  const setup = screwSetup(p),
    point = screwPoint(setup);
  const {
    pitch_m: pitch,
    blades,
    slope_rad: slope,
    length_m: length,
    outer_m: r,
    inner_m: b,
  } = setup;
  const g = s.group(root, "Inclined trough");
  g.rotation.z = slope;
  const rotor = s.joint(g),
    casing = s.group(s.cover, "Sleeve");
  casing.rotation.z = slope;
  const drive = turns(p.speed, 20);
  cyl(rotor, steel, b, length + 0.15, 0, 0, 0, "x");
  cyl(rotor, s.iron, b * 0.49, length + 0.93, 0, 0, 0, "x");
  const surfaceGrid = surface(Math.ceil((length / pitch) * 46), 1);
  surfaceGrid.set((u, v) => {
    const a = (u * tau * length) / pitch,
      rad = b + (r - b) * v;
    return [(u - 0.5) * length, -rad * Math.cos(a), rad * Math.sin(a)];
  });
  const flight = s.orange.clone();
  flight.side = T.DoubleSide;
  const edge = surface(Math.ceil((length / pitch) * 46), 1);
  edge.set((u, v) => {
    const a = (u * tau * length) / pitch;
    return [
      (u - 0.5) * length + (v - 0.5) * 0.016,
      -r * Math.cos(a),
      r * Math.sin(a),
    ];
  });
  s.repeat(blades, (a) => {
    const vane = s.mesh(rotor, surfaceGrid.geometry, flight);
    vane.rotation.x = a;
    s.mesh(rotor, edge.geometry, brass).rotation.x = a;
  });
  const wet = !point.steep && point.pocket_m3 > 0;
  const move = wet ? contents(s, g, setup) : null;
  ring(
    g,
    navy,
    r + 0.044,
    r + 0.005,
    length,
    0,
    0,
    0,
    "x",
    Math.PI,
    Math.PI / 2,
  );
  ring(
    casing,
    s.cream,
    r + 0.044,
    r + 0.005,
    length,
    0,
    0,
    0,
    "x",
    Math.PI,
    -Math.PI / 2,
  );
  for (const sign of [-1, 1]) {
    const x = (sign * length) / 2;
    ring(g, steel, r + 0.087, r, 0.077, x, 0, 0, "x");
    cyl(g, navy, b * 0.781, 0.163, x + sign * 0.187, 0, 0, "x");
    ring(g, brass, b * 0.894, b * 0.494, 0.041, x + sign * 0.275, 0, 0, "x");
    for (const side of [-1, 1])
      s.rod(
        g,
        steel,
        0.041,
        [x + sign * 0.172, 0, 0],
        [x, side * (r + 0.031), 0],
      );
    const y = x * Math.sin(slope) - r * Math.cos(slope);
    const edge = x * Math.cos(slope) + r * Math.sin(slope);
    const pool = s.group(
      root,
      sign < 0 ? "Sump" : "Outlet",
      edge + sign * 0.53,
      y - 0.173,
      0,
    );
    s.box(pool, navy, 1.269, 0.071, 2 * r + 0.354, 0, -0.131, 0, 0.032);
    for (const side of [-1, 1])
      s.box(pool, steel, 1.25, 0.338, 0.05, 0, 0, side * (r + 0.134));
    s.box(pool, navy, 0.063, 0.349, 2 * r + 0.32, sign * 0.594, 0, 0);
    if (sign < 0 || wet)
      s.box(
        pool,
        s.light(0x28aff4, 0.582),
        1.172,
        sign < 0 ? 0.292 : 0.12,
        2 * r + 0.205,
        0,
        sign < 0 ? 0.044 : -0.024,
        0,
      );
    mark(sign < 0 ? "Lower pool" : "Outlet", pool, 0, 0.12, r * 0.4);
  }
  mark("Helical flight", g, pitch * 0.14, r * 0.89, 0.081);
  mark("Shaft", g, -length * 0.189, 0, b);
  if (wet) mark("Water pocket", g, 0, -r * 0.77, r * 0.461);
  else if (p.speed)
    s.stream(
      s.guides,
      s.water,
      [
        [length / 2, -r, 0.038],
        [-length / 2, -r, 0.038],
      ],
      1,
      14,
      0.024,
    );
  return s.finish(
    { eye: [0.246, 0.343, 1], focus: [0, -r * 0.443, 0], zoom: 0.397 },
    (phase) => {
      rotor.rotation.x = phase * tau * drive;
      move?.(wrap(phase * drive * blades));
      return point.steep
        ? "Slope too steep · No trapped water"
        : (point.flow * 1000).toFixed(1) +
            " L/s · " +
            (point.filling * 100).toFixed(0) +
            "% full";
    },
  );
}
