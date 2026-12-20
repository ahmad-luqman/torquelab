import { getMachine, defaults } from "../../sim/catalog";
import { initial } from "../../sim/bench";
import { steamRig } from "../steam";
import type { Assembly, Params } from "./assembly";

// Keep the existing steam engines, cylinder pressure paths and moving
// joints intact when connecting a Workshop load to their output shafts.
export function steamPlant(
  s: Assembly,
  id: string,
  settings: Params,
  names: string[],
) {
  const machine = getMachine(id),
    p = { ...defaults(machine), ...settings };
  const rig = steamRig(machine, p, "Cutaway"),
    frame = initial(machine, p);
  s.root.add(rig.root);
  for (const part of rig.moving ?? []) s.movingPart(part);
  for (const name of names) {
    const anchor = rig.labels.get(name);
    if (anchor) s.mark(name, anchor);
  }
  return {
    machine,
    frame,
    rig,
    turn(angle: number, flow: number) {
      frame.angle = angle;
      frame.flow = flow;
      rig.update(frame);
    },
  };
}
