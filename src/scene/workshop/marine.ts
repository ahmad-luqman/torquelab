import { vessel, vesselMotion } from "../vessels";
import { vec } from "../parts";
import type { Build } from "./scene";

// Preserve the vessels' existing full-hull and machinery camera positions.
const build: Build = (p, id) => {
  const rig = vessel(id);
  let motion = vesselMotion(id, p);
  const sub = id === "research-submersible";
  return {
    root: rig.root,
    labels: new Map(),
    focus: rig.focus,
    direction: vec(sub ? 0.58 : -0.48, 0.265, 1).normalize(),
    detail: vec(sub ? -1.15 : -0.48, 0, 0.3),
    closeDirection: vec(-0.13, 0.1, 1).normalize(),
    zoom: 0.535,
    distance: (aspect) =>
      Math.max(rig.width / aspect, sub ? 5.35 : 4.9) /
      (2 * Math.tan((14 * Math.PI) / 180)),
    toggle: ["Close hull", "Show cutaway"],
    configure(next) {
      motion = vesselMotion(id, next);
    },
    update(phase, closed) {
      rig.update(phase, motion, closed);
    },
  };
};
export default build;
