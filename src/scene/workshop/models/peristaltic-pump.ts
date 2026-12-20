import {
  peristalticPoint,
  tubeSetup,
  rollerGap,
  rollerLift,
  portVolumePerRad,
} from "../../../sim/workshop/benches/peristaltic-pump";
import {
  assembly,
  T,
  tau,
  turns,
  wrap,
  type Params,
  type Point,
} from "../assembly";
import { surface } from "../surface";

export default function build(p: Params) {
  const s = assembly(),
    { root, guides, al, steel, brass, orange, navy, ring, cyl, mark } = s;
  const setup = tubeSetup(p),
    point = peristalticPoint(setup);
  const track = 1.79,
    unit = track / setup.track_m,
    bore = setup.bore_m * unit,
    roller = setup.roller_m * unit,
    wall = 0.026;
  const orbit = track - roller - wall,
    leg = 2.48,
    along = Math.PI * track,
    length = leg * 2 + along,
    n = setup.rollers;
  const drum = s.joint(),
    w = Math.max(0.256, bore * 1.71 + 0.085);
  cyl(root, navy, 1.888, 0.177, 0, 0, -w * 0.5 - 0.219, "z");
  ring(
    root,
    steel,
    track + 0.156,
    track + wall,
    w + 0.143,
    0,
    0,
    0,
    "z",
    Math.PI,
    Math.PI / 2,
  );
  ring(
    root,
    s.teal,
    track + 0.13,
    track + 0.062,
    0.024,
    0,
    0,
    w / 2 + 0.079,
    "z",
    Math.PI,
    Math.PI / 2,
  );
  cyl(drum, steel, 0.142, 1.38, 0, 0, -0.238, "z");
  cyl(drum, orange, 0.421, w + 0.343, 0, 0, 0, "z");
  cyl(drum, al, 0.286, 0.113, 0, 0, w / 2 + 0.184, "z");
  s.bolts(drum, 0.219, 6, w / 2 + 0.242, 0.033);
  const rolls = Array.from({ length: n }, (_, i) => {
    const arm = s.group(drum, "Roller arm");
    arm.rotation.z = Math.PI - (i * tau) / n;
    s.plate(
      arm,
      orange,
      [
        [0, -0.211],
        [orbit, -0.125],
        [orbit, 0.125],
        [0, 0.211],
      ],
      0.111,
      -w / 2 - 0.078,
    );
    const g = s.joint(arm, orbit);
    cyl(g, al, roller, w, 0, 0, 0, "z");
    cyl(g, brass, roller * 0.74, 0.054, 0, 0, w / 2, "z");
    cyl(g, steel, roller * 0.384, w + 0.165, 0, 0, -0.036, "z");
    cyl(
      g,
      s.iron,
      roller * 0.135,
      0.042,
      roller * 0.551,
      0,
      w / 2 + 0.025,
      "z",
      10,
    );
    if (!i) mark("Roller", g, 0, 0, w / 2 + 0.035);
    return g;
  });
  const sign = p.speed < 0 ? -1 : 1;
  for (const side of [-1, 1]) {
    const x = side * (track - bore / 2);
    s.box(root, navy, 0.562, 0.347, w + 0.12, x, -2.176, 0, 0.052);
    ring(root, brass, bore * 0.5 + 0.094, bore * 0.5 + wall, 0.497, x, -2.185);
    s.box(
      root,
      navy,
      0.222,
      2.19,
      0.184,
      side * 1.713,
      -1.124,
      -w / 2 - 0.214,
      0.05,
    );
    mark(side === sign ? "Discharge" : "Suction", root, x, -2.32, w / 2);
  }
  // Store material coordinates along the straight runs and semicircle.
  // The pinch law is evaluated in an unrolled track, as in the solver.
  const m = 224;
  const samples = Array.from({ length: m + 1 }, (_, i) => {
    const d = (i * length) / m - leg;
    const a = Math.max(0, Math.min(Math.PI, d / track));
    return {
      d,
      nx: -Math.cos(a),
      ny: Math.sin(a),
      y: Math.min(0, d, along - d),
      h: bore,
    };
  });
  const tube = surface(20, m, true),
    liquid = surface(20, m, true);
  const skin = s.paint(0xb8e0ec);
  skin.side = T.DoubleSide;
  skin.transparent = true;
  skin.opacity = 0.37;
  skin.depthWrite = false;
  s.movingPart(s.mesh(root, tube.geometry, skin));
  s.movingPart(s.mesh(root, liquid.geometry, s.light(0x17afea, 0.84)));
  mark("Flexible tube", root, 0, track, 0.04);
  mark("Drive shaft", root, 0, 0, w / 2 + 0.25);
  // A stadium section conserves the perimeter as the roller presses it flat.
  const section =
    (padding: number) =>
    (u: number, _v: number, _i: number, j: number): Point => {
      const { h, nx, ny, y } = samples[j],
        a = tau * (u === 1 ? 0 : u);
      const r = track - h / 2 + (h / 2 + padding) * Math.cos(a);
      const z =
        (h / 2 + padding) * Math.sin(a) +
        ((Math.PI * (bore - h)) / 4) * Math.sign(Math.sin(a));
      return [r * nx, r * ny + y, z];
    };
  const outside = section(wall),
    inside = section(0);
  const portX = sign * (track + 0.366);
  const delivery = s.arrow(guides, s.force, [0, 0, 0], [0, 0, 0], 0.037);
  if (p.speed)
    s.arrow(guides, s.water, [-portX, -2.252, 0], [-portX, -1.361, 0], 0.037);
  const pitch = (tau * track) / n;
  const dots = Array.from({ length: Math.ceil(length / pitch) + 2 }, () =>
    s.movingPart(s.ball(guides, s.field, Math.min(0.067, bore * 0.371))),
  );
  const speed = turns(p.speed, 60);
  const plateau = ((Math.PI * setup.bore_m ** 2) / 4) * setup.track_m;
  return s.finish(
    {
      focus: [0, -0.259, 0],
      eye: [0.398, 0.275, 1],
      detail: [sign * 1.33, 0.419, 0.02],
    },
    (phase) => {
      const theta = phase * tau * speed;
      drum.rotation.z = -theta;
      const centres = rolls.map((g, i) => {
        g.rotation.z = (theta * track) / roller;
        const a = tau * wrap(theta / tau + i / n + 0.5) - Math.PI;
        const t = a < -Math.PI / 2 ? a + tau : a;
        const delta = Math.max(0, -t, t - Math.PI);
        return {
          at:
            track *
            (Math.max(0, Math.min(Math.PI, t)) +
              Math.sign(t) * Math.sin(delta)),
          lift: rollerLift(setup, delta),
        };
      });
      for (const sample of samples) {
        let gap = setup.bore_m;
        for (const { at, lift } of centres)
          if (lift < gap && Math.abs(sample.d - at) < roller)
            gap = Math.min(gap, rollerGap(setup, (sample.d - at) / unit, lift));
        sample.h = gap * unit;
      }
      tube.set(outside);
      liquid.set(inside, false);
      const q = speed
        ? portVolumePerRad(setup, sign > 0 ? theta - Math.PI : -theta)
        : 0;
      delivery.set(
        [portX, -1.265, 0],
        [portX, -1.265 - (q / plateau) * 0.935, 0],
      );
      dots.forEach((o, i) => {
        const d =
          (i + wrap((theta * n) / tau) + 0.5 - Math.ceil(leg / pitch) - 1) *
          pitch;
        o.visible = d >= -leg && d <= along + leg;
        const angle = Math.max(0, Math.min(Math.PI, d / track));
        o.position.set(
          -(track - bore / 2) * Math.cos(angle),
          Math.min(0, d, along - d) + (track - bore / 2) * Math.sin(angle),
          bore * 0.5,
        );
      });
      return point.collide
        ? "Rollers overlap at these settings"
        : (point.flow * 6e7).toFixed(0) +
            " mL/min mean · " +
            point.pulseHz.toFixed(1) +
            " Hz";
    },
  );
}
