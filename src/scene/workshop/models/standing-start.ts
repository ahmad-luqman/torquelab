import { assembly, tau, type Params } from "../assembly";
import {
  launchState,
  slips,
} from "../../../sim/workshop/benches/standing-start";
import { vehicle } from "../../../sim/roadPlan";
import { transmission } from "../transmission";
import { history } from "../history";
import { cycleTrace } from "../scene";

export default function build(p: Params) {
  const s = assembly();
  const { frame } = launchState(p);
  const drivetrain = transmission(s);
  // The bench's last fifth is the return to rest. Integrate all three
  // speeds on that same timeline with one visual reduction, so a locked
  // clutch has the same angular speed on both faces.
  const rows = Array.from({ length: 601 }, (_, i) => frame(i / 600));
  const road = history(
    rows.map((row) => row.v / vehicle.radius_m),
    1,
  );
  const crank = history(
    rows.map((row) => row.w),
    1,
  );
  const input = history(
    rows.map((row) => row.shaft),
    1,
  );
  const scale = (tau * 6) / Math.max(0.001, road(1).integral);
  return s.finish(
    {
      eye: [0.312, 0.594, 1],
      focus: [0, 0.32, 0],
      detail: [0.213, 0.345, 0],
      closeEye: [0.536, 0.573, 1],
      zoom: 0.43,
      toggle: ["Show body", "Cutaway"],
      trace: cycleTrace(
        "Speed",
        rows.map((row, i) => [i / 600, row.v]),
        (t) => frame(t).v,
      ),
    },
    (phase) => {
      const now = frame(phase);
      const wheel = road(phase).integral * scale,
        open = now.mode === "open",
        slipping = slips(now.mode);
      drivetrain.update({
        road: wheel,
        wheel,
        crank: crank(phase).integral * scale,
        input: input(phase).integral * scale,
        gear: now.gear + 1,
        force: now.force,
        open,
        slipping,
      });
      const mode = now.rest
        ? "Reset"
        : open
          ? "Shift"
          : slipping
            ? "Slip"
            : now.gripped
              ? "Grip limit"
              : "Locked";
      return (
        "G" +
        (now.gear + 1) +
        " · " +
        mode +
        " · " +
        ((now.w * 60) / tau).toFixed(0) +
        " rpm · " +
        (now.v * 3.6).toFixed(1) +
        " km/h"
      );
    },
  );
}
