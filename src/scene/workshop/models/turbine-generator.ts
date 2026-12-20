import { assembly, tau, radians, type Params } from "../assembly";
import { steamPlant } from "../steamPlant";
import {
  generatorState,
  syncRpm,
} from "../../../sim/workshop/benches/turbine-generator";

export default function build(p: Params) {
  const data = generatorState(p),
    { open, point, ratio } = data;
  const tripped = !open && !point.inStep,
    connected = !open && point.inStep;
  const s = assembly(),
    { root, cover, steel, cyl, ring, iron, navy, brass, box, mark } = s;
  const turbine = steamPlant(
    s,
    "steam-turbine",
    { steamFlow: data.flow, backP: p.backP },
    ["Turbine shaft", "Guide vanes", "Rotating blades", "Steam exhaust"],
  );
  const centre = 1.266,
    scale = 0.768;
  turbine.rig.root.scale.setScalar(scale);
  turbine.rig.root.position.x = centre;
  const x = -2.411;
  const rotor = s.joint(root, x);
  cyl(rotor, steel, 0.094, 3.022, 0.277, 0, 0, "x");
  cyl(rotor, s.iron, 0.562, 1.662, 0, 0, 0, "x");
  for (const sign of [-1, 1]) {
    const a = sign === 1 ? 0 : Math.PI;
    ring(
      rotor,
      sign === 1 ? s.orange : s.blue,
      0.614,
      0.541,
      1.528,
      0,
      0,
      0,
      "x",
      2.178,
      a - 1.089,
    );
    for (let j = -3; j <= 3; j++)
      box(rotor, s.copper, 1.671, 0.063, 0.025, 0, 0.072 * j, sign * 0.564);
    const end = x + sign * 0.968;
    ring(root, steel, 0.884, 0.641, 0.123, end, 0, 0, "x");
    ring(root, navy, 0.821, 0.161, 0.067, end + sign * 0.094, 0, 0, "x");
    cyl(root, brass, 0.213, 0.231, end + sign * 0.142, 0, 0, "x");
    box(root, navy, 0.282, 0.554, 1.061, end, -0.8, 0, 0.052);
  }
  box(root, iron, 2.979, 0.144, 1.4, x, -1.137, 0, 0.03);
  for (const [part, start] of [
    [root, Math.PI / 2],
    [cover, -Math.PI / 2],
  ] as const) {
    ring(part, navy, 0.879, 0.812, 1.911, x, 0, 0, "x", Math.PI, start);
    for (let j = -6; j <= 6; j++)
      ring(
        part,
        s.copper,
        0.792,
        0.689,
        0.123,
        x + 0.136 * j,
        0,
        0,
        "x",
        Math.PI,
        start,
      );
  }
  cyl(rotor, brass, 0.231, 0.201, 1.347, 0, 0, "x");
  s.repeat(8, (a) =>
    cyl(
      rotor,
      steel,
      0.031,
      0.259,
      1.347,
      0.182 * Math.cos(a),
      0.182 * Math.sin(a),
      "x",
      6,
    ),
  );
  mark("Generator rotor", rotor, 0.45, 0, 0.543);
  mark("Stator winding", root, x - 0.558, 0.723, 0.023);
  mark("Coupling", root, x + 1.347, 0.217, 0);
  // The fixed line is grid voltage. The second needle gives both EMF
  // magnitude (length) and relative phase. Red indicates an open circuit.
  const dial = s.group(root, "Synchroscope", x - 0.434, 1.486, 0.14);
  cyl(dial, brass, 0.635, 0.193, 0, 0, 0, "z");
  cyl(dial, s.black, 0.573, 0.021, 0, 0, 0.103, "z");
  s.repeat(36, (a, j) => {
    const tick = s.group(dial, "");
    tick.rotation.z = a;
    box(
      tick,
      j % 9 === 0 ? s.cream : steel,
      0.019,
      j % 3 === 0 ? 0.077 : 0.04,
      0.014,
      0,
      0.498,
      0.122,
    );
  });
  const needle = s.joint(dial, 0, 0, 0.179);
  const length = Math.min(0.523, ratio * 0.435);
  box(dial, s.field, 0.024, 0.446, 0.024, 0, 0.229, 0.147);
  box(needle, s.force, 0.036, length, 0.027, 0, length / 2);
  cyl(needle, brass, 0.048, 0.045, 0, 0, 0.025, "z");
  cyl(root, steel, 0.067, 0.393, x - 0.434, 0.878, 0);
  mark("Synchroscope", dial, 0, 0.44, 0.218);
  const sw = s.group(root, "Breaker", x + 0.481, 1.171, 0.161);
  box(sw, navy, 1.243, 0.19, 0.452, 0, -0.229, 0, 0.034);
  for (const a of [-0.316, 0.316]) {
    cyl(sw, steel, 0.06, 0.315, a, -0.068, 0);
    cyl(sw, brass, 0.071, 0.275, a, 0.061, 0, "z");
  }
  const knife = s.group(sw, "", -0.316, 0.061, 0.156);
  box(knife, connected ? s.field : s.hot, 0.674, 0.074, 0.066, 0.32);
  knife.rotation.z = connected ? 0 : 0.771;
  mark("Grid breaker", sw, 0.077, 0.209, 0.147);
  s.pipe(root, s.copper, 0.03, [x + 0.164, 0.771, 0], [x + 0.164, 1.23, 0.069]);
  s.pipe(
    root,
    s.copper,
    0.03,
    [x + 0.796, 1.231, 0.145],
    [x + 1.164, 1.231, 0.145],
    [x + 1.332, 1.703, 0.145],
  );
  const flow = Math.max(1, Math.round(4 * data.flow));
  s.stream(
    s.guides,
    s.water,
    [
      [-0.411, 0.328, 0.36],
      [0.714, 0.369, 0.479],
      [2.069, 0.457, 0.512],
      [2.913, 0.611, 0.528],
    ],
    flow,
    14,
    0.028,
  );
  return s.finish(
    {
      eye: [0.293, 0.211, 1],
      focus: [0.053, 0.448, 0],
      detail: [x + 0.45, 0.693, 0],
      zoom: 0.49,
      toggle: ["Close generator", "Cutaway"],
    },
    (phase) => {
      // Keep the mechanical train rotating forward. Only the synchronising
      // dial magnifies slip, with the same drift factor as the diagram.
      const turns = (3 * phase * data.rpm) / syncRpm;
      const drift = open
        ? Math.sign(p.offset) * Math.ceil(Math.abs(p.offset) / 6)
        : 0;
      const lead = point.angle + tau * drift * phase;
      needle.rotation.z = lead;
      rotor.rotation.x = tau * turns + point.angle;
      turbine.turn(rotor.rotation.x / radians, turns);
      const deg = Math.atan2(Math.sin(lead), Math.cos(lead)) / radians;
      return tripped
        ? "Tripped · out of step"
        : open
          ? "Open · " +
            data.slip_Hz.toFixed(2) +
            " Hz slip · " +
            deg.toFixed(1) +
            "°"
          : "On grid · " +
            (point.export_W / 1000).toFixed(0) +
            " kW · " +
            deg.toFixed(1) +
            "°";
    },
  );
}
