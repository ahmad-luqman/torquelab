import { assembly, radians, tau, type Params } from "../assembly";
import {
  beamAt,
  millState,
  millLoad,
} from "../../../sim/workshop/benches/governor-mill-load";
import { steam } from "../../../sim/steam";
import { beamSize } from "../../../sim/steamMotion";
import { steamPlant } from "../steamPlant";
import { cycleTrace } from "../scene";
import { history } from "../history";

export default function build(p: Params) {
  const {
    s: setup,
    governed: { time, rpm, cut },
    rest,
  } = millState(p);
  const s = assembly(),
    { root, mark, steel, cyl, brass, box, iron } = s;
  const plant = steamPlant(s, "beam", beamAt(rest), [
    "Power cylinder",
    "Rocking beam",
    "Flywheel",
  ]);
  const { span, axle } = beamSize;
  const end = time.at(-1)!,
    speed = history(rpm, end),
    admission = history(cut, end);
  // A fixed reduction makes a full minute of the run readable in one loop.
  const governor = s.joint(root, 0.784, 0.733, 0.819);
  const z = 0.81;
  cyl(root, iron, 0.074, 1.187, 0.784, -1.17, 0.819);
  cyl(root, brass, 0.166, 0.144, 0.784, -0.607, 0.819);
  cyl(governor, steel, 0.034, 1.432, 0, -0.687);
  cyl(governor, brass, 0.091, 0.152);
  const sleeve = s.joint(governor);
  cyl(sleeve, brass, 0.117, 0.159);
  const L = 0.495;
  const balls = [-1, 1].map((sign) => {
    const arm = s.joint(governor);
    cyl(arm, steel, 0.019, L, 0, -L / 2);
    s.ball(arm, brass, 0.096, 0, -L);
    const lower = s.joint(sleeve);
    cyl(lower, steel, 0.017, L, 0, L / 2);
    return (angle: number) => {
      arm.rotation.z = sign * angle;
      lower.rotation.z = -sign * angle;
    };
  });
  const drive = s.joint(root, span, axle, z);
  cyl(drive, steel, 0.104, 0.688, 0, 0, -0.262, "z");
  const stoneX = 4.119;
  const mill = s.joint(root, stoneX, axle, z);
  box(root, iron, 1.764, 0.163, 1.767, stoneX, -1.822);
  box(root, s.teal, 0.38, 1.093, 0.474, stoneX, -1.224, -0.243, 0.044);
  cyl(mill, steel, 0.098, 1.668, 0, 0, -0.516, "z");
  cyl(mill, s.al, 0.926, 0.439, 0, 0, -0.61, "z");
  s.ring(mill, iron, 0.942, 0.803, 0.469, 0, 0, -0.61, "z");
  s.repeat(10, (a) => {
    const ridge = s.group(mill, "Millstone furrow");
    ridge.rotation.z = a;
    box(ridge, steel, 0.598, 0.033, 0.046, 0.49, 0.132, -0.374).rotation.z =
      0.19;
  });
  for (const pulley of [drive, mill]) {
    cyl(pulley, iron, 0.365, 0.172, 0, 0, 0, "z");
    s.ring(pulley, brass, 0.398, 0.318, 0.176, 0, 0, 0, "z");
    cyl(pulley, s.copper, 0.144, 0.241, 0, 0, 0, "z");
    s.bolts(pulley, 0.246, 6, 0.093, 0.034);
    box(pulley, s.orange, 0.156, 0.033, 0.024, 0.284, 0, 0.101);
  }
  for (const sign of [-1, 1]) {
    box(
      root,
      s.black,
      stoneX - span,
      0.04,
      0.159,
      (stoneX + span) / 2,
      axle + sign * 0.394,
      z,
    );
  }
  const load = s.arrow(s.guides, s.force, [0, 0, 0], [0, 0, 0], 0.042);
  mark("Flyball governor", governor, 0, 0.014, 0);
  mark("Governor sleeve", sleeve, 0.086, 0, 0);
  mark("Belt drive", root, (stoneX + span) / 2, axle + 0.394, z);
  mark("Millstone", root, stoneX + 0.366, axle + 0.751, 0.413);
  return s.finish(
    {
      eye: [0.37, 0.206, 1],
      focus: [0.682, -0.051, 0.043],
      detail: [1.254, 0.141, 0.712],
      trace: cycleTrace(
        "Speed",
        rpm.map((n, i) => [time[i] / end, n]),
        (phase) => speed(phase).value,
      ),
    },
    (phase) => {
      const { value: n, integral } = speed(phase),
        cutoff = admission(phase).value;
      const t = phase * end,
        turns = integral / 60 / 8;
      // Use the pressure path for the nearest percent. Readouts, speed and
      // cut-off remain on the continuous time history.
      plant.frame.r = steam(plant.machine, beamAt(Math.round(cutoff)), n);
      plant.turn(360 * turns, turns);
      drive.rotation.z = mill.rotation.z = -tau * turns;
      const open =
        Math.min(62, Math.max(12, 18 + (34 * n) / setup.set_rpm)) * radians;
      sleeve.position.y = -2 * L * Math.cos(open);
      governor.rotation.y = tau * turns * 2;
      balls.forEach((set) => set(open));
      const resistance = millLoad(setup, n, t >= setup.at_s);
      load.set(
        [stoneX + 0.67, axle - 0.291, z],
        [stoneX + 0.67, axle - 0.291 + resistance / 6250, z],
      );
      return (
        t.toFixed(1) +
        " s · " +
        n.toFixed(1) +
        " rpm · " +
        cutoff.toFixed(1) +
        "% cut-off"
      );
    },
  );
}
