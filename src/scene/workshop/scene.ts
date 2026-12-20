import * as T from "three";
import type { Params } from "../../sim/workshop/types";
import { cloud } from "../framing";
import { vec } from "../parts";

export type Point = [number, number, number];
export const modelFov = 28;
export const halfViewSlope = Math.tan((modelFov * Math.PI) / 360);

// Samples lie along the playback timeline, including both sides of any
// instantaneous pressure changes. Query the solver for the live marker.
export function cycleTrace(
  label: string,
  samples: [number, number][],
  at: (phase: number) => number,
) {
  const values = samples.map(([, v]) => v);
  const low = Math.min(...values),
    span = Math.max(...values) - low;
  const y = (value: number) => (span ? 48 - (44 * (value - low)) / span : 26);
  const points = samples
    .map(([t, v]) => (t * 160).toFixed(2) + "," + y(v).toFixed(2))
    .join(" ");
  return { label, points, height: (phase: number) => y(at(phase)) };
}

// Geometry belongs to the viewer. A scene can opt into cheaper parameter
// changes (e.g. vessels) when the controls never change its construction.
export type BenchScene = {
  root: T.Group;
  labels: Map<string, T.Object3D>;
  direction: T.Vector3;
  focus: T.Vector3;
  detail: T.Vector3;
  closeDirection: T.Vector3;
  zoom: number;
  trace?: ReturnType<typeof cycleTrace>;
  distance: (aspect: number) => number;
  toggle?: [string, string];
  configure?: (p: Params) => void;
  update: (phase: number, alternate: boolean) => string | void;
};
export type Build = (p: Params, id: string) => BenchScene;

export type Viewpoint = {
  trace?: ReturnType<typeof cycleTrace>;
  eye?: Point;
  focus?: Point;
  detail?: Point;
  closeEye?: Point;
  zoom?: number;
  toggle?: [string, string];
  // Extra moving extrema in local coordinates, e.g. a wing at full stroke.
  envelope?: Point[];
  margin?: number;
};

// At each sampled point the distance must accommodate both its depth
// towards the viewer and its projection on the camera's right/up axes.
// Retain a small depth profile so resizing never has to traverse the model.
export function frameScene(
  root: T.Group,
  direction: T.Vector3,
  focus: T.Vector3,
  update: BenchScene["update"],
  options: Viewpoint,
) {
  const envelope = options.envelope?.map((pt) => vec(...pt));
  const bins = new Map<number, { x: number; y: number }>();
  // Include the assembled shell, which can extend beyond a cutaway.
  for (const phase of [0, 0.123, 0.279, 0.53, 0.817, 0.5]) {
    update(phase, phase === 0.5);
    const points = cloud({ root, focus, envelope }, direction);
    for (let i = 0; i < points.length; i += 3) {
      const z = Math.ceil(points[i + 2] * 4) / 4;
      let bin = bins.get(z);
      if (!bin) bins.set(z, (bin = { x: 0, y: 0 }));
      bin.x = Math.max(bin.x, Math.abs(points[i]));
      bin.y = Math.max(bin.y, Math.abs(points[i + 1]));
    }
  }
  update(0, false);
  return (aspect: number) => {
    let d = 3;
    for (const [z, { x, y }] of bins)
      d = Math.max(
        d,
        z + Math.max((x * 1.08) / aspect, y * 1.18) / halfViewSlope,
      );
    return d * (options.margin ?? 1);
  };
}
