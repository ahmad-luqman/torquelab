import { T, wrap, type Assembly, type Point } from "./assembly";
import { surface } from "./surface";

// The road moves to the left, the car to the right. All three studies
// use the same display scale for wheel rotation and road markings.
export const vehicleScale = 1.68;
export function chassis(
  s: Assembly,
  radius: number,
  wheelbase = 2.65,
  rear = false,
) {
  const { root, cover, steel, al, iron, navy, mark, ring, cyl, box } = s;
  const r = radius * vehicleScale,
    half = (wheelbase * vehicleScale) / 2,
    track = 1.061;
  const end = half + 0.906;
  const tyre = s.metal(0x151b21, 0.77, 0.035);
  const rubber = s.metal(0x232b33, 0.743, 0.099);
  const caliper = s.light(0xe86630);
  const rolling = [1, -1].map((sign, i) => {
    const x = sign * half;
    const powered = rear ? sign < 0 : sign > 0;
    const axle = s.joint(root, x);
    cyl(axle, steel, 0.065, track * 2, 0, 0, 0, "z");
    for (const side of [-1, 1]) {
      const mount = s.group(axle, "Wheel", 0, 0, side * track);
      mount.rotation.y = side < 0 ? Math.PI : 0;
      const casing = new T.LatheGeometry(
        [
          [0.68, -0.136],
          [0.747, -0.18],
          [0.895, -0.181],
          [0.981, -0.144],
          [1, -0.11],
          [1, 0.11],
          [0.981, 0.144],
          [0.895, 0.181],
          [0.747, 0.18],
          [0.68, 0.136],
          [0.68, -0.136],
        ].map(([size, z]) => new T.Vector2(size * r, z)),
        56,
      );
      s.mesh(mount, casing, tyre).rotation.x = Math.PI / 2;
      for (const z of [-0.088, 0, 0.088])
        ring(mount, rubber, r + 0.003, r - 0.018, 0.058, 0, 0, z, "z");
      ring(mount, al, r * 0.709, r * 0.636, 0.317, 0, 0, 0, "z");
      ring(mount, steel, r * 0.65, r * 0.591, 0.062, 0, 0, 0.133, "z");
      cyl(mount, iron, r * 0.56, 0.086, 0, 0, 0.044, "z");
      cyl(mount, steel, r * 0.21, 0.26, 0, 0, 0.051, "z");
      cyl(mount, powered ? s.orange : navy, r * 0.126, 0.037, 0, 0, 0.193, "z");
      s.repeat(5, (a) => {
        const spoke = s.group(mount, "Spoke");
        spoke.rotation.z = a;
        box(
          spoke,
          al,
          0.089,
          r * 0.6,
          0.091,
          0.021,
          r * 0.373,
          0.136,
          0.017,
        ).rotation.z = -0.167;
        cyl(spoke, s.black, 0.014, 0.031, 0, 0.081, 0.189, "z", 6);
      });
      box(
        mount,
        powered ? s.force : s.cream,
        0.034,
        0.115,
        0.019,
        0,
        r * 0.841,
        0.18,
      );
      box(
        root,
        caliper,
        0.071,
        0.211,
        0.052,
        x + 0.224,
        0,
        side * (track + 0.092),
        0.023,
      );
      box(root, steel, 0.311, 0.203, 0.431, x, 0, side * 0.669, 0.032);
      for (const d of [-1, 1])
        s.rod(
          root,
          steel,
          0.04,
          [x + 0.418 * d, -0.025, side * 0.562],
          [x, 0.063, side * 0.945],
        );
    }
    mark(
      (i ? "Rear" : "Front") + (powered ? " · driven" : " wheel"),
      root,
      x,
      0.091,
      track + 0.209,
    );
    return axle;
  });
  for (const dir of [-1, 1]) {
    box(
      root,
      navy,
      2 * end - 0.238,
      0.167,
      0.202,
      0,
      -0.122,
      dir * 0.724,
      0.041,
    );
    box(
      root,
      al,
      2 * half - 1.373,
      0.148,
      0.142,
      0,
      -0.143,
      dir * 1.001,
      0.041,
    );
    box(root, navy, 0.141, 0.327, 2.183, dir * (end - 0.123), 0.043, 0, 0.058);
    for (const side of [-1, 1]) {
      box(
        root,
        dir === 1 ? s.cream : s.red,
        0.096,
        0.117,
        0.478,
        dir * (end - 0.066),
        0.103,
        side * 0.779,
        0.031,
      );
      s.rod(
        root,
        iron,
        0.069,
        [dir * half, 0, side * 0.503],
        [dir * (end - 0.153), 0.041, side * 0.825],
      );
    }
    box(root, steel, 0.147, 0.128, 1.531, dir * (half - 0.637), -0.141);
  }
  box(root, iron, 2 * half - 0.112, 0.112, 1.346, 0, -0.17);
  // A continuous arch over each tyre. The upper shell is an optional
  // context view, with a separate curved canopy and windshield.
  const outline: [number, number][] = [
    [-end, -0.096],
    [-end, 0.421],
    [-half - 0.641, 0.666],
    [-half, 0.739],
    [0.553 * half, 0.742],
    [half, 0.67],
    [end - 0.202, 0.414],
    [end, 0.234],
    [end, -0.096],
  ];
  for (const x of [half, -half]) {
    const arch = r + 0.083;
    outline.push([x + arch, -0.096]);
    for (let j = 0; j <= 22; j++)
      outline.push([
        x + arch * Math.cos((Math.PI * j) / 22),
        arch * Math.sin((Math.PI * j) / 22),
      ]);
    outline.push([x - arch, -0.096]);
  }
  s.plate(cover, s.teal, outline, 2.225, 0, 0.042);
  const glass = s.metal(0x163046, 0.151, 0.34);
  const cabin = surface(44, 14);
  const windowPoint = (u: number, v: number): Point => {
    const rise = Math.sin(Math.PI * u) ** 0.89;
    return [
      (2 * u - 1) * half * 0.819 - 0.214,
      0.665 + 0.739 * rise - 0.117 * (2 * v - 1) ** 4,
      (2 * v - 1) * (1.084 - 0.136 * rise),
    ];
  };
  cabin.set(windowPoint);
  glass.side = T.DoubleSide;
  s.mesh(cover, cabin.geometry, glass);
  const roof = surface(18, 14),
    paint = s.teal.clone();
  paint.side = T.DoubleSide;
  roof.set((u, v) => {
    const [x, y, z] = windowPoint(0.321 + 0.328 * u, v);
    return [x, y + 0.021, z];
  });
  s.mesh(cover, roof.geometry, paint);
  for (const side of [-1, 1]) {
    const v = side < 0 ? 0 : 1;
    const sideGlass = surface(36, 2);
    sideGlass.set((u, k) => {
      const [x, y, z] = windowPoint(u, v);
      return [x, 0.67 + k * (y - 0.67), side * 1.054 + k * (z - side * 1.054)];
    });
    s.mesh(cover, sideGlass.geometry, glass);
    const edge = Array.from({ length: 31 }, (_, i) => windowPoint(i / 30, v));
    s.pipe(cover, s.teal, 0.039, ...edge);
    for (const u of [0.236, 0.494, 0.72]) {
      const [x, y, z] = windowPoint(u, v);
      s.rod(
        cover,
        navy,
        0.041,
        [x + (u - 0.493) * 0.851, 0.683, side * 1.063],
        [x, y, z],
      );
    }
    box(cover, s.teal, 0.247, 0.134, 0.163, 1.008, 0.843, side * 1.172, 0.058);
    const skin = side * 1.155;
    for (const x of [-0.563 * half, -0.235, 0.507 * half])
      s.rod(cover, navy, 0.009, [x, 0.687, skin], [x, -0.04, skin]);
    for (const x of [-0.563 * half + 0.216, -0.031])
      box(cover, steel, 0.208, 0.051, 0.034, x, 0.573, skin, 0.014);
    box(cover, navy, 2 * half - 1.316, 0.036, 0.031, 0, 0.061, skin, 0.009);
    for (const x of [-half, half]) {
      const lip = Array.from({ length: 24 }, (_, i): Point => {
        const a = (Math.PI * i) / 23;
        return [x + (r + 0.112) * Math.cos(a), (r + 0.112) * Math.sin(a), skin];
      });
      s.pipe(cover, navy, 0.025, ...lip);
    }
    box(
      cover,
      al,
      2 * half - 1.316,
      0.066,
      0.089,
      0,
      -0.087,
      side * 1.113,
      0.022,
    );
  }
  for (const sign of [-1, 1]) {
    for (const side of [-1, 1])
      box(
        cover,
        sign === 1 ? s.cream : s.red,
        0.092,
        0.169,
        0.56,
        sign * end,
        0.233,
        side * 0.759,
        0.033,
      );
    box(cover, s.iron, 0.066, 0.179, 1.147, sign * end, 0.095, 0, 0.019);
  }
  const length = end + 0.676,
    road = s.metal(0x233347, 0.717, 0.056);
  box(root, road, length * 2, 0.081, 3.193, 0, -r - 0.054, 0, 0.032);
  const stripes = Array.from({ length: 11 }, (_, i) => {
    const group = s.joint(root, 0, -r - 0.009);
    for (const sign of [-1, 1])
      box(group, s.cream, 0.297, 0.013, 0.069, 0, 0, sign * 1.432);
    return (roll: number) => {
      const u = wrap(i / 11 - (roll * r) / (length * 2));
      group.position.x = length * (2 * u - 1);
      group.scale.x = Math.max(
        0.001,
        Math.min(1, Math.min(u, 1 - u) * length * 13),
      );
    };
  });
  return {
    r,
    half,
    track,
    drive: rear ? -half : half,
    update(roadAngle: number, driveAngle = roadAngle, brake = 0) {
      rolling[rear ? 1 : 0].rotation.z = -driveAngle;
      rolling[rear ? 0 : 1].rotation.z = -roadAngle;
      stripes.forEach((set) => set(roadAngle));
      caliper.color.setHex(brake > 0 ? 0xff4723 : 0x8e3c22);
    },
  };
}
