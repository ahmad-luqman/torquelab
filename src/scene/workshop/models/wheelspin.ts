import { assembly, type Params, type Point } from "../assembly";
import { vehicleScale } from "../vehicle";
import { transmission } from "../transmission";
import { vehicle } from "../../../sim/roadPlan";
import { weight_N } from "../../../sim/workshop/benches/standing-start";
import {
  tractionState,
  tractionAt,
} from "../../../sim/workshop/benches/wheelspin";
import { integrateRate } from "../history";
import { cycleTrace } from "../scene";

export default function build(p: Params) {
  const { samples, time } = tractionState(p);
  const s = assembly(),
    { guides, mark } = s;
  const { car, update } = transmission(s, p.wheelbase, p.drive === 1);
  const crank = integrateRate(samples, (row) => row.w),
    input = integrateRate(samples, (row) => row.input);
  const at = (phase: number) => tractionAt(samples, time * phase);
  const forces = [1, -1].map((sign) => {
    const x = car.half * sign,
      y = -car.r,
      z = car.track + 0.403;
    const foot: Point = [x, y, z];
    const arrow = s.arrow(guides, s.water, foot, foot, 0.042);
    return (n: number) => arrow.set(foot, [x, y + (n * 2.397) / weight_N, z]);
  });
  const x = car.half * (p.front / 50 - 1),
    h = vehicleScale * p.height - car.r;
  const centre = s.group(guides, "Mass centre", x, h, 0.843);
  s.ball(centre, s.force, 0.069);
  s.rod(centre, s.force, 0.012, [0, 0, 0], [0, -h - car.r, 0]);
  mark("Centre of mass", centre, 0, 0, 0.061);
  mark("Front load", s.root, car.half, 0.434, car.track + 0.403);
  mark("Rear load", s.root, -car.half, 0.434, car.track + 0.403);
  // Use the contact solver's sliding threshold. Otherwise a locked tyre
  // would turn floating-point roundoff into a full-height slip trace.
  const slip = ({ u, v }: (typeof samples)[number]) =>
    Math.abs(u - v) > 1e-7 ? u - v : 0;
  const decimation = Math.max(1, Math.ceil(samples.length / 600));
  return s.finish(
    {
      eye: [0.291, 0.347, 1],
      focus: [0, 0.33, 0],
      detail: [car.drive * 0.701, 0.132, 0.691],
      zoom: 0.493,
      toggle: ["Show body", "Cutaway"],
      trace: cycleTrace(
        "Slip speed",
        samples
          .filter((_, i) => i % decimation === 0 || i === samples.length - 1)
          .map((row) => [row.t / time, slip(row)]),
        (phase) => slip(at(phase)),
      ),
    },
    (phase) => {
      const now = at(phase);
      // Equal time reduction on both wheels, the road and the crank.
      // Weight transfer changes only the normal forces, never body attitude.
      const rate = 0.1;
      update({
        road: (rate * now.distance) / vehicle.radius_m,
        wheel: (rate * now.tread) / vehicle.radius_m,
        crank: rate * crank(now.t),
        input: rate * input(now.t),
        force: now.force,
        gear: now.gear,
        open: now.open,
        slipping: Math.abs(now.w - now.input) > 0.01,
      });
      forces[0](now.front);
      forces[1](now.rear);
      return (
        (p.drive ? "Rear" : "Front") +
        " · " +
        (now.v * 3.6).toFixed(1) +
        " road · " +
        (now.u * 3.6).toFixed(1) +
        " tread km/h"
      );
    },
  );
}
