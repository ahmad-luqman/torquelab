import { assembly, radians, type Params, type Point } from "../assembly";
import { cycleTrace } from "../scene";
import { piston, crankWeb, linkRod, charge, liner } from "../pistons";
import {
  travel,
  valveState,
  pressureAfter,
  valveEngine as engine,
} from "../../../sim/workshop/benches/valve-timing";

export default function build(p: Params) {
  const s = assembly(),
    { root, steel, al, navy, orange, brass, cyl, ring, mark } = s;
  const { setup, cycle, trace } = valveState(p);
  const stroke = 1.659,
    bore = (stroke * engine.bore) / engine.stroke,
    r = stroke / 2,
    rod = (stroke * engine.rod) / engine.stroke;
  const pin = -1.923,
    top = pin + rod + r + 0.3 * bore,
    deck = top + stroke / (p.cr - 1);
  const crank = crankWeb(s, root, 0, pin, r),
    stem = linkRod(s, root, 0.215),
    slug = piston(s, root, bore);
  const shell = liner(s, root, bore, top - stroke - 0.628, deck);
  const gas = charge(s, root, bore * 0.493);
  const valves = [-1, 1].map((dir) => {
    const intake = dir < 0,
      x = dir * bore * 0.226;
    const valve = s.joint(root, x, deck);
    const colour = intake ? s.water : s.hot;
    const duct: Point[] = [
      [x, deck - 0.115, 0],
      [x, deck + 0.453, 0],
      [dir * 1.076, deck + 0.553, 0],
      [dir * 1.966, deck + 0.553, 0],
    ];
    s.pipe(root, intake ? navy : orange, 0.203, ...duct.slice(1));
    ring(root, steel, 0.251, 0.183, 0.485, x, deck + 0.235);
    ring(root, al, 0.257, 0.16, 0.102, dir * 1.907, deck + 0.553, 0, "x");
    cyl(valve, steel, 0.044, 1.297, 0, 0.642);
    cyl(valve, brass, 0.252, 0.045, 0, -0.007);
    cyl(valve, colour, 0.242, 0.024, 0, -0.031);
    cyl(valve, steel, 0.148, 0.075, 0, 1.242);
    for (let k = 0; k < 5; k++)
      ring(valve, brass, 0.116, 0.082, 0.042, 0, 0.831 + 0.079 * k);
    const flow = s.stream(
      s.guides,
      colour,
      duct.map(([x, y]): Point => [x, y, 0.24]),
      intake ? -7 : 7,
      8,
      0.033,
    );
    const reverse = intake
      ? s.stream(
          s.guides,
          s.water,
          duct.map(([x, y]): Point => [x, y, 0.24]),
          7,
          8,
          0.033,
        )
      : null;
    mark(intake ? "Intake" : "Exhaust", valve, 0, 1.267, 0.152);
    return (a: number) => {
      const open = intake ? a < cycle.closing : a >= cycle.opening;
      // Ideal, instantaneous events. Limit the illustrative lift to fit
      // between the head and the piston at maximum compression ratio.
      valve.position.y =
        deck -
        (open ? Math.min(0.169, 0.52 * (deck - top + stroke * travel(a))) : 0);
      flow.visible = open && (!intake || a <= 180);
      if (reverse) reverse.visible = open && a > 180;
    };
  });
  mark("Crankpin", crank, r, 0, 0.132);
  mark("Connecting rod", stem.body, 0, rod * 0.5, 0.113);
  mark("Piston", slug, 0, 0, 0.788);
  mark("Combustion chamber", root, 0, deck - 0.053, 0.59);
  const pressure = (phase: number) => pressureAfter(setup, 720 * phase);
  return s.finish(
    {
      eye: [0.241, 0.139, 1],
      focus: [0, (deck + 1.307 + pin - 1.58 * r) / 2, 0],
      detail: [0, deck - 0.421, 0],
      toggle: ["Assemble", "Cutaway"],
      trace: cycleTrace(
        "Pressure",
        trace.map(({ angle, pressure }) => [angle / 720, pressure]),
        pressure,
      ),
    },
    (phase, closed) => {
      const a = 720 * phase,
        t = a * radians,
        crown = top - stroke * travel(a),
        pa = pressure(phase);
      slug.position.y = crown - 0.3 * bore;
      crank.rotation.z = Math.PI / 2 - t;
      stem.set(
        [r * Math.sin(t), pin + r * Math.cos(t), 0],
        [0, slug.position.y, 0],
      );
      const burn = a >= 360 && a < cycle.opening,
        intake = a < cycle.closing;
      gas(
        crown,
        deck,
        burn
          ? 0xff591a
          : intake
            ? 0x2eb9ff
            : a >= cycle.opening
              ? 0xe69764
              : 0x77cfff,
        0.29 + 0.52 * Math.min(1, pa / cycle.pressures[2]),
      );
      shell.visible = closed;
      valves.forEach((set) => set(a));
      const event = intake
        ? a <= 180
          ? "Intake"
          : "Backflow"
        : a < 360
          ? "Compression"
          : burn
            ? "Expansion"
            : "Exhaust";
      return (
        a.toFixed(0) + "° · " + event + " · " + (pa / 1e5).toFixed(2) + " bar"
      );
    },
  );
}
