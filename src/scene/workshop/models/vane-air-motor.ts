import {
  vaneState,
  vanePitch,
  rotorRadius,
  frame,
  reach,
  chamberPressure,
} from "../../../sim/workshop/benches/vane-air-motor";
import { assembly, tau, turns, wrap, polar, T, type Params } from "../assembly";
import { surface } from "../surface";

export default function build(p: Params) {
  const s = assembly(),
    { root, navy, steel, brass, al, ring, cyl, mark } = s;
  const { setup, point } = vaneState(p);
  const scale = 47,
    offset = setup.offset_m * scale,
    R = frame.bore_m * scale,
    r = rotorRadius(setup) * scale,
    step = vanePitch(setup);
  const bore = s.group(root, "Bore", 0, -offset);
  cyl(bore, navy, R + 0.318, 0.165, 0, 0, -0.763, "z");
  ring(bore, navy, R + 0.276, R, 1.382, 0, 0, -0.021, "z");
  ring(bore, steel, R + 0.303, R, 0.118, 0, 0, 0.663, "z");
  s.bolts(bore, R + 0.197, 16, 0.738, 0.044);
  mark("Offset bore", bore, 0, -R, 0.7);
  for (const [a, b, color, name] of [
    [0.12, setup.closes, s.teal, "Inlet"],
    [setup.opens, 6.16, s.orange, "Exhaust"],
  ] as const) {
    const angle = Math.PI / 2 + (a + b) / 2;
    ring(
      bore,
      color,
      R + 0.132,
      R,
      0.169,
      0,
      0,
      0.681,
      "z",
      b - a,
      Math.PI + a,
    );
    const pipe = s.group(bore, name);
    pipe.rotation.z = angle;
    ring(pipe, color, 0.223, 0.139, 0.709, R + 0.524, 0, 0, "x");
    ring(pipe, brass, 0.295, 0.139, 0.111, R + 0.866, 0, 0, "x");
    mark(name, pipe, R + 0.861, 0, 0.146);
    const [x, y] = polar(1, angle);
    s.stream(
      s.guides,
      s.water,
      [
        [x * (R + 0.173), y * (R + 0.173) - offset, 0],
        [x * (R + 1.289), y * (R + 1.289) - offset, 0],
      ],
      turns(p.speed, 900) * (name === "Inlet" ? -1 : 1),
      5,
      0.039,
    );
  }
  s.box(root, steel, 2.457, 0.153, 1.883, 0, -R - offset - 0.313, 0, 0.046);
  for (const sign of [-1, 1])
    s.box(
      root,
      navy,
      0.387,
      0.371,
      1.271,
      sign * 0.756,
      -R - offset - 0.113,
      0,
      0.035,
    );
  const rotor = s.joint();
  cyl(rotor, s.iron, r, 1.264, 0, 0, 0, "z");
  ring(rotor, al, r - 0.027, 0.31, 0.063, 0, 0, 0.642, "z");
  cyl(rotor, brass, 0.381, 0.166, 0, 0, 0.698, "z");
  cyl(rotor, steel, 0.19, 2.409, 0, 0, 0.198, "z");
  s.bolts(rotor, 0.29, 6, 0.776, 0.034);
  const shield = new T.Shape();
  shield.absarc(0, -offset, R + 0.154, 0, tau, false);
  const bearing = new T.Path();
  bearing.absarc(0, 0, 0.202, 0, tau, true);
  shield.holes.push(bearing);
  s.mesh(
    s.cover,
    new T.ExtrudeGeometry(shield, {
      depth: 0.163,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      curveSegments: 36,
    }),
    navy,
    0,
    0,
    0.793,
  );
  ring(s.cover, steel, 0.433, 0.193, 0.246, 0, 0, 0.946, "z");
  const warm = new T.Color(0xff9146),
    cold = new T.Color(0x268bff);
  function chamber() {
    const gas = s.light(0x1298ef, 0.64),
      grid = surface(18, 1, true);
    const patch = s.movingPart(s.mesh(root, grid.geometry, gas));
    return (a: number, b: number, pressure: number) => {
      patch.visible = b > a;
      if (!patch.visible) return;
      const f = Math.max(
        0,
        Math.min(
          1,
          (pressure - setup.exhaust_Pa) /
            Math.max(1, setup.supply_Pa - setup.exhaust_Pa),
        ),
      );
      gas.color.copy(cold).lerp(warm, f);
      gas.opacity = 0.406 + 0.531 * f;
      grid.set((u, v) => {
        const t = a + (b - a) * u;
        return polar(v ? reach(setup, t) * scale : r, t + Math.PI / 2, 0.613);
      }, false);
    };
  }
  const length = 0.694 * r;
  const vanes = Array.from({ length: setup.vanes }, (_, i) => {
    const carrier = s.group(rotor, "Vane slot");
    carrier.rotation.z = i * step + Math.PI / 2;
    s.box(carrier, s.black, r * 0.628, 0.103, 0.032, r * 0.681, 0, 0.675);
    const sliding = s.joint(carrier);
    s.box(
      sliding,
      i ? s.orange : brass,
      length,
      0.057,
      1.341,
      -length / 2,
      0,
      0.053,
      0.016,
    );
    s.box(sliding, al, 0.045, 0.063, 1.351, -0.023, 0, 0.053, 0.011);
    if (!i) mark("Sliding vane", sliding, -0.064, 0, 0.731);
    const first = chamber(),
      second = chamber();
    return (angle: number) => {
      const from = tau * wrap((angle + i * step) / tau),
        end = from + step;
      sliding.position.x = reach(setup, from) * scale;
      first(
        from,
        Math.min(end, tau),
        end > tau
          ? setup.exhaust_Pa
          : chamberPressure(setup, from, point.fill_Pa),
      );
      second(0, end - tau, point.fill_Pa);
    };
  });
  return s.finish(
    {
      eye: [0.404, 0.309, 1],
      focus: [0, -offset + 0.044, 0.157],
      detail: [-0.527, -0.463, 0.4],
    },
    (phase) => {
      rotor.rotation.z = step * 1.1 + (p.speed > 0 ? tau * phase : 0);
      vanes.forEach((set) => set(rotor.rotation.z));
      return (
        (point.fill_Pa / 1e5).toFixed(2) +
        " bar abs · " +
        point.torque_Nm.toFixed(2) +
        " N·m"
      );
    },
  );
}
