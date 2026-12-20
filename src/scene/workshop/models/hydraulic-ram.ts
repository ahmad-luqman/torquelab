import {
  ramSetup,
  ramStage,
  ramPoint,
} from "../../../sim/workshop/benches/hydraulic-ram";
import { assembly, wrap, type Params, type Point } from "../assembly";

export default function build(p: Params) {
  const s = assembly(),
    { root, cover, guides, navy, steel, brass, orange, teal, mark, cyl, ring } =
      s;
  const r = ramPoint(ramSetup(p)),
    beats = Math.min(4, Math.max(1, Math.round(r.beats / 30)));
  const stage = (phase: number) => ramStage(wrap(phase * beats + 0.3));
  const supply = 0.293 * (p.fall - 2),
    lift = 1.01 + 0.021 * (p.lift - 6),
    bore = 0.072 + p.bore * 0.00136;
  const water = s.light(0x279fe9, 0.583),
    glass = s.light(0x9ed9fa, 0.151);
  for (const [x, y, title] of [
    [-3.13, supply, "Source"],
    [3.242, lift, "Delivery tank"],
  ] as const) {
    cyl(root, navy, 0.651, 0.126, x, y - 0.627);
    ring(root, glass, 0.646, 0.605, 0.893, x, y - 0.143);
    cyl(root, water, 0.593, 0.579, x, y - 0.294);
    for (const h of [-0.56, 0.288])
      ring(root, steel, 0.672, 0.582, 0.062, x, y + h);
    for (const z of [-0.339, 0.339])
      s.rod(root, navy, 0.066, [x, y - 0.66, z], [x, -2.062, z]);
    s.box(root, steel, 0.792, 0.08, 1.057, x, -2.091, 0, 0.034);
    mark(title, root, x, y, 0.32);
  }
  const drive: Point[] = [
    [-3.042, supply - 0.346, 0],
    [-2.456, supply - 0.346, 0],
    [-1.304, -1.382, 0],
    [-0.703, -1.417, 0],
    [0.869, -1.417, 0],
  ];
  const delivery: Point[] = [
    [0.026, -0.848, -0.16],
    [0.702, -0.75, -0.39],
    [1.729, -0.67, -0.389],
    [2.32, -0.418, -0.257],
    [2.422, lift - 0.341, 0],
    [3.194, lift - 0.363, 0],
  ];
  for (const [path, rad] of [
    [drive, bore],
    [delivery, 0.097],
  ] as const) {
    s.pipe(root, glass, rad, ...path);
    s.pipe(cover, teal, rad + 0.019, ...path);
  }
  for (const x of [-2.47, -0.72])
    ring(
      root,
      brass,
      bore + 0.06,
      bore,
      0.133,
      x,
      x < -1 ? supply - 0.34 : -1.41,
      0,
      "x",
    );
  for (const y of [0.065, 0.534])
    ring(root, steel, 0.176, 0.105, 0.092, 2.402, y, -0.047);
  s.box(root, navy, 2.409, 0.228, 1.151, 0.329, -1.925, 0, 0.05);
  s.box(root, steel, 2.648, 0.096, 1.37, 0.329, -2.079, 0, 0.038);
  for (const [part, start] of [
    [root, Math.PI / 2],
    [cover, -Math.PI / 2],
  ] as const) {
    ring(part, navy, 0.418, 0.323, 2.052, 0.308, -1.42, 0, "x", Math.PI, start);
    for (const x of [0, 0.944])
      ring(part, teal, 0.264, 0.198, 0.44, x, -1.021, 0, "y", Math.PI, start);
    ring(part, navy, 0.528, 0.454, 1.272, 0, -0.111, 0, "y", Math.PI, start);
  }
  for (const x of [-0.682, 1.286])
    ring(root, steel, 0.472, 0.334, 0.111, x, -1.42, 0, "x");
  cyl(root, navy, 0.405, 0.061, 1.38, -1.42, 0, "x");
  for (const y of [-0.764, 0.52]) ring(root, brass, 0.551, 0.442, 0.093, 0, y);
  cyl(root, steel, 0.526, 0.101, 0, 0.602);
  cyl(root, brass, 0.137, 0.124, 0, 0.704, 0, "y", 6);
  const fill = s.movingPart(cyl(root, water, 0.445, 1));
  const inlet = s.joint(root, 0, -0.918);
  cyl(inlet, orange, 0.219, 0.061);
  cyl(inlet, steel, 0.064, 0.35);
  ring(root, brass, 0.248, 0.173, 0.051, 0, -0.979);
  mark("Delivery valve", inlet, 0, 0, 0.169);
  const lid = s.joint(root, 0.944, -1.121);
  cyl(lid, orange, 0.237, 0.075);
  cyl(lid, steel, 0.051, 0.72, 0, 0.314);
  cyl(lid, brass, 0.115, 0.15, 0, 0.601);
  ring(root, brass, 0.294, 0.158, 0.092, 0.944, -1.097);
  mark("Waste valve", lid, 0, 0, 0.188);
  mark("Air chamber", root, 0, 0.352, 0.382);
  mark("Drive pipe", root, -1.78, -1.029, 0);
  const wave = s.joint(guides);
  ring(wave, s.force, bore + 0.08, bore, 0.084, 0, 0, 0, "x");
  mark("Pressure pulse", root, -0.418, -1.449, 0.167);
  s.stream(
    guides,
    s.water,
    drive,
    (phase) => {
      const now = stage(phase);
      return now.name === "speeding" ? now.part ** 2 : 1;
    },
    15,
    0.038,
  );
  const spill = s.joint(guides);
  s.stream(
    spill,
    s.water,
    [
      [0.944, -1.371, 0.122],
      [0.964, -0.837, 0.131],
      [1.413, -0.551, 0.425],
      [1.816, -0.857, 0.612],
      [1.983, -2.069, 0.672],
    ],
    (phase) => stage(phase).part ** 2 * 2,
    14,
    0.046,
  );
  const pulse = s.joint(guides);
  s.stream(
    pulse,
    s.field,
    [
      [0.116, -1.425, 0.04],
      [0.123, -0.902, 0.1],
      [0, -0.286, 0.173],
    ],
    (phase) => stage(phase).part,
    7,
    0.038,
  );
  if (r.opens) s.stream(guides, s.water, delivery, beats, 18, 0.029);
  return s.finish(
    {
      eye: [0.219, 0.27, 1],
      focus: [0, -0.113, 0],
      detail: [0.426, -0.815, 0],
      zoom: 0.453,
    },
    (phase) => {
      const beat = wrap(phase * beats + 0.3),
        now = ramStage(beat);
      const shut = now.name === "delivering",
        pumping = shut && r.opens;
      const level = !r.opens
        ? 0.247
        : shut
          ? 0.456 + 0.237 * now.part
          : 0.693 - (0.237 * wrap(beat + 0.15)) / 0.75;
      fill.position.y = -0.75 + level / 2;
      fill.scale.y = level;
      lid.position.y = shut ? -1.178 : -1.44;
      inlet.position.y = pumping ? -0.779 : -0.924;
      wave.visible = shut;
      wave.position.set(0.87 - 1.556 * now.part, -1.415, 0);
      spill.visible = now.name === "speeding";
      pulse.visible = pumping;
      return !r.opens
        ? "Pulse too weak · Valve shut"
        : shut
          ? "Delivery · Pulse limit " + (r.pulse_Pa / 1000).toFixed(0) + " kPa"
          : (spill.visible ? "Waste open" : "Reset") +
            " · " +
            r.beats.toFixed(0) +
            " beats/min";
    },
  );
}
