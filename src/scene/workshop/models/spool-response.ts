import {
  spoolHistory,
  spoolSample,
  interpolateLoop,
} from "../../../sim/workshop/benches/spool-response";
import { defaults, getMachine } from "../../../sim/catalog";
import { initial } from "../../../sim/bench";
import { jetRig } from "../../jet";
import { assembly, type Params } from "../assembly";

export default function build(p: Params) {
  const s = assembly();
  const { run, spin, flow, scale } = spoolHistory(p);
  const m = getMachine("fan"),
    base = defaults(m);
  const frame = initial(m, base);
  const burner = frame.r.stations?.find((st) => st.label === "Burner");
  const fan = jetRig(m, base, "Cutaway");
  s.root.add(fan.root);
  for (const part of fan.moving ?? []) s.movingPart(part);
  for (const name of ["Fan", "Compressor", "Combustor", "Turbine", "Nozzle"]) {
    const node = fan.labels.get(name);
    if (node) s.mark(name, node);
  }
  const turns = Math.max(
    2,
    Math.round(6 * (run.valid ? run.final.fraction : 0)),
  );
  const motion = (phase: number) =>
    Math.max(1, Math.round(4 * (run.valid ? run.final.fraction : 0))) *
    interpolateLoop(flow, phase);
  if (run.valid) {
    for (const sign of [-1, 1]) {
      s.stream(
        s.guides,
        s.water,
        [
          [4, 1.41 * sign, 0.52],
          [2, 1.35 * sign, 0.51],
          [0, 1.14 * sign, 0.54],
          [-3.82, 1.05 * sign, 0.49],
        ],
        motion,
        16,
        0.032,
      );
      s.stream(
        s.guides,
        s.hot,
        [
          [-0.26, 0.21 * sign, 0.63],
          [-1.62, 0.22 * sign, 0.61],
          [-2.86, 0.27 * sign, 0.43],
          [-4.6, 0.26 * sign, 0.34],
        ],
        motion,
        13,
        0.031,
      );
    }
  }
  const thrust = s.arrow(s.guides, s.force, [0, 0, 0], [1, 0, 0], 0.036);
  return s.finish(
    {
      eye: [0.68, 0.31, 1],
      focus: [0.21, 0, 0],
      detail: [0, 0, 0.53],
      closeEye: [0.15, 0.12, 1],
      toggle: ["Hide flow", "Show flow"],
    },
    (phase) => {
      const now = spoolSample(run, phase);
      frame.angle = 360 * turns * interpolateLoop(spin, phase);
      frame.flow = motion(phase);
      if (burner) burner.temp = now?.burner_K ?? 0;
      fan.update(frame);
      thrust.set(
        [3.21, 0, 0],
        [3.21 + (1.71 * (now?.thrust ?? 0)) / scale, 0, 0],
      );
      return now
        ? "Spool " +
            (100 * now.fraction).toFixed(1) +
            "% · " +
            (now.thrust / 1000).toFixed(1) +
            " kN"
        : "No steady operating point";
    },
  );
}
