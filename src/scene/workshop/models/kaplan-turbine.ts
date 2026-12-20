import {
  kaplanRunner,
  kaplanState,
} from "../../../sim/workshop/benches/kaplan-turbine";
import {
  assembly,
  tau,
  radians,
  turns,
  type Params,
  type Point,
} from "../assembly";
import { draftTube, foil, gates, polarY, shaft, whirlArrow } from "../hydro";
export default function build(p: Params) {
  const s = assembly(),
    { root, cover, navy, steel, brass, cyl, ring, mark } = s;
  const { now, blade_deg, cam_deg, onCam } = kaplanState(p);
  const { hub_m: hub, tip_m: r } = kaplanRunner;
  const rotor = shaft(s, 1.897);
  cyl(rotor, steel, hub, 0.674);
  s.ball(rotor, steel, hub, 0, -0.324);
  cyl(rotor, navy, hub * 0.939, 0.193, 0, 0.387);
  ring(rotor, brass, hub * 0.854, 0.129, 0.074, 0, 0.513);
  mark("Pitch hub", rotor, 0, 0.426, 0.396);
  const skin = foil(hub - 0.037, r, 1.034, p.camber * radians, true);
  s.repeat(5, (a, i) => {
    const group = s.group(rotor, "Blade trunnion");
    group.rotation.y = a;
    cyl(group, brass, 0.209, 0.155, hub, 0, 0, "x");
    const section = s.mesh(group, skin, s.orange);
    section.rotation.x = blade_deg * radians;
    if (!i) mark("Runner blade", section, 1.288, 0, 0.117);
  });
  // Compare the two angles in a section beside the front of the rotor.
  const reference = onCam ? p.blade : cam_deg;
  const guide = (angle: number) =>
    [
      [
        -0.606 * Math.cos(angle * radians),
        -0.606 * Math.sin(angle * radians),
        1.622,
      ],
      [
        0.606 * Math.cos(angle * radians),
        0.606 * Math.sin(angle * radians),
        1.622,
      ],
    ] as [Point, Point];
  s.rod(s.guides, s.field, 0.019, ...guide(reference));
  s.rod(s.guides, s.force, 0.027, ...guide(blade_deg));
  s.ball(s.guides, brass, 0.066, 0, 0, 1.622);
  mark(
    onCam ? "Fixed reference" : "Cam reference",
    root,
    ...guide(reference)[0],
  );
  draftTube(s, r + 0.035, -0.424, 1.285);
  gates(s, 14, 1.66, 1.057, 0.561, 0.441, now.gate_deg * radians);
  ring(root, steel, 1.739, 1.59, 0.057, 0, 0.796);
  ring(root, brass, 1.718, 1.606, 0.047, 0, 1.303);
  for (const [part, start] of [
    [root, Math.PI / 2],
    [cover, -Math.PI / 2],
  ] as const) {
    ring(part, navy, 1.606, 1.525, 1.222, 0, 0.193, 0, "y", Math.PI, start);
    ring(part, steel, 1.96, 1.515, 0.093, 0, 0.795, 0, "y", Math.PI, start);
    ring(part, navy, 1.96, 0.183, 0.084, 0, 1.356, 0, "y", Math.PI, start);
    ring(part, brass, 1.94, 1.811, 0.059, 0, 1.408, 0, "y", Math.PI, start);
  }
  if (now.attainable) {
    const rate = Math.max(1, Math.round(p.flow / 15));
    s.repeat(6, (a, i) => {
      const path = [
        polarY(2.257, a - 0.61, 1.045),
        polarY(1.71, a - 0.358, 1.045),
        polarY(1.167, a, 0.611),
        polarY(1.054, a + 0.167, 0.051),
      ];
      const turn = now.whirl2 / Math.hypot(now.whirl2, now.axial);
      for (let j = 1; j <= 9; j++)
        path.push(
          polarY(1.025 + 0.028 * j, a + 0.167 + turn * j * 0.245, -0.195 * j),
        );
      s.stream(s.guides, s.water, path, rate, 12, 0.03, i * 0.01);
    });
    whirlArrow(s, 1.297, -1.076, now.whirl2, 0.122);
  }
  return s.finish(
    {
      eye: [0.324, 0.49, 1],
      focus: [0, 0.037, 0],
      detail: [0.26, -0.08, 0.346],
      closeEye: [0.18, 0.373, 1],
    },
    (phase) => {
      rotor.rotation.y = tau * phase * turns(p.speed, 90);
      return now.attainable
        ? (onCam ? "Cam " : "Fixed ") +
            blade_deg.toFixed(1) +
            "° · " +
            (onCam ? "Fixed " : "Cam ") +
            reference.toFixed(1) +
            "°"
        : "Requested flow unattainable";
    },
  );
}
