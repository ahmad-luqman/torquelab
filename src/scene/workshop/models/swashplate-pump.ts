import {
  swashSetup,
  swashPoint,
} from "../../../sim/workshop/benches/swashplate-pump";
import { assembly, tau, turns, type Params } from "../assembly";
import { axialUnit } from "../axial";

export default function build(p: Params) {
  const s = assembly(),
    setup = swashSetup(p),
    r = swashPoint(setup);
  const unit = axialUnit(s, s.root, setup);
  s.mark("Swashplate", unit.plate, 0, 1.12, 0);
  s.mark("Piston", unit.piston, 0.9);
  s.mark("Cylinder block", unit.rotor, 0.24, 0, 1.03);
  s.mark("Valve plate", unit.valve, 0, 0, 0.85);
  s.mark("Input shaft", unit.rotor, -2.92);
  for (const side of [-1, 1]) {
    const y = side * 0.62,
      out = r.flow * side;
    s.ring(s.root, s.steel, 0.205, 0.147, 0.75, 2.35, y, 0, "x");
    s.ring(
      s.root,
      out > 0 ? s.orange : s.blue,
      0.24,
      0.144,
      0.2,
      2.66,
      y,
      0,
      "x",
    );
    s.mark(side > 0 ? "Port A" : "Port B", s.root, 2.69, y, 0);
    if (out !== 0) {
      const x = out > 0 ? 2.82 : 3.54;
      s.arrow(
        s.guides,
        out > 0 ? s.hot : s.water,
        [x, y, 0],
        [6.36 - x, y, 0],
        0.046,
      );
    }
  }
  const caption = !r.flow
    ? p.angle === 0
      ? "Neutral · No piston stroke"
      : "Shaft at rest"
    : "Port " +
      (r.flow > 0 ? "A" : "B") +
      " · " +
      Math.abs(60000 * r.flow).toFixed(1) +
      " L/min · " +
      Math.abs(r.stroke_m * 1000).toFixed(1) +
      " mm stroke";
  return s.finish(
    {
      eye: [0.27, 0.31, 1],
      detail: [-0.65, 0, 0.35],
      closeEye: [0.12, 0.23, 1],
      toggle: ["Assemble", "Cutaway"],
    },
    (phase, closed) => {
      unit.update(phase * tau * turns(p.speed, 750), closed);
      return caption;
    },
  );
}
