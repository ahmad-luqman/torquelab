import * as T from "three";
import { kit, tau, vec, type Mat, type Parent } from "../parts";
import { batchRigid } from "../batch";
import {
  frameScene,
  type BenchScene,
  type Point,
  type Viewpoint,
} from "./scene";
export type { Point } from "./scene";
export type { Params } from "../../sim/workshop/types";
export { tau, vec, T };
export const radians = Math.PI / 180;
export const turns = (speed: number, unit: number) =>
  Math.sign(speed) * Math.max(1, Math.round(Math.abs(speed) / unit));
export const wrap = (x: number) => x - Math.floor(x);
export const polar = (r: number, t: number, z = 0): Point => [
  r * Math.cos(t),
  r * Math.sin(t),
  z,
];
export type Assembly = ReturnType<typeof assembly>;

// Local coordinates are in display units. Each scene converts only its
// geometry to this scale and keeps the solver's units for the readouts.
export function assembly() {
  const k = kit(),
    { metal, cyl, mesh, group, repeat, tube, steel, black } = k;
  const root = new T.Group();
  const moving: Parent[] = [];
  const labels = new Map<string, Parent>();
  const steps: ((phase: number) => void)[] = [];
  const paint = (hex: number) => metal(hex, 0.34, 0.23);
  const navy = paint(0x124570),
    teal = paint(0x08888b),
    cream = paint(0xdde7eb),
    orange = paint(0xfa5423),
    yellow = paint(0xffb522),
    green = paint(0x13b781);
  const light = (hex: number, opacity = 1) =>
    new T.MeshBasicMaterial({
      color: hex,
      toneMapped: false,
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity >= 1,
      side: T.DoubleSide,
    });
  const water = light(0x42cfff),
    hot = light(0xff683d),
    force = light(0xffcf52),
    field = light(0x4fe3aa);
  function movingPart<P extends Parent>(object: P) {
    moving.push(object);
    return object;
  }
  function joint(parent: Parent = root, x = 0, y = 0, z = 0) {
    return movingPart(group(parent, "", x, y, z));
  }
  const cover = joint(),
    guides = joint();
  function mark(name: string, part: Parent, x = 0, y = 0, z = 0) {
    labels.set(name, group(part, "", x, y, z));
  }
  function ball(g: Parent, m: Mat, r: number, x = 0, y = 0, z = 0) {
    return mesh(g, new T.SphereGeometry(r, 24, 16), m, x, y, z);
  }
  function pipe(g: Parent, m: Mat, r: number, ...points: Point[]) {
    return tube(
      g,
      m,
      points.map((p) => vec(...p)),
      r,
      Math.max(12, points.length * 6),
    );
  }
  const up = vec(0, 1, 0);
  function span(obj: Parent, from: Point, to: Point) {
    const axis = vec(...to).sub(vec(...from));
    const length = axis.length();
    obj.position.set(...from).addScaledVector(axis, 0.5);
    obj.visible = length > 1e-6;
    if (obj.visible) obj.quaternion.setFromUnitVectors(up, axis.normalize());
    obj.scale.y = Math.max(0.00001, length);
    return obj;
  }
  function rod(g: Parent, m: Mat, r: number, from: Point, to: Point) {
    const o = cyl(g, m, r, 1, 0, 0, 0, "y", 18, 0);
    span(o, from, to);
    return o;
  }
  function bolts(
    g: Parent,
    r: number,
    n: number,
    z: number,
    size = 0.05,
    mat: Mat = steel,
    start = 0,
  ) {
    repeat(n, (t) => {
      const [x, y] = polar(r, t + start);
      cyl(g, black, size * 1.22, size * 0.35, x, y, z, "z", 16, 0);
      cyl(g, mat, size, size * 0.76, x, y, z + size * 0.34, "z", 6, 0);
    });
  }
  function plate(
    g: Parent,
    m: Mat,
    points: [number, number][],
    depth: number,
    z = 0,
    bevel = 0.009,
  ) {
    const shape = new T.Shape(points.map((p) => new T.Vector2(...p)));
    const geometry = new T.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: bevel > 0,
      bevelSegments: 2,
      bevelThickness: bevel,
      bevelSize: bevel,
    });
    return mesh(g, geometry, m, 0, 0, z - depth / 2);
  }
  // A vector with an invariant head angle, including zero and reverse flow.
  function arrow(g: Parent, m: Mat, from: Point, to: Point, width = 0.025) {
    const pivot = joint(g);
    const shaft = cyl(pivot, m, width, 1, 0, 0, 0, "y", 16, 0);
    const head = mesh(pivot, new T.ConeGeometry(width * 3, 1, 20), m);
    movingPart(head);
    movingPart(shaft);
    function set(a: Point, b: Point) {
      const dir = vec(...b).sub(vec(...a)),
        length = dir.length();
      pivot.visible = length > 0.0001;
      if (!pivot.visible) return;
      pivot.position.set(...a);
      pivot.quaternion.setFromUnitVectors(up, dir.normalize());
      const tip = Math.min(length * 0.54, width * 7);
      const thickness = Math.min(1, tip / (width * 4));
      shaft.scale.set(thickness, length - tip * 0.96, thickness);
      shaft.position.y = shaft.scale.y / 2;
      head.scale.set(thickness, tip, thickness);
      head.position.y = length - tip / 2;
    }
    set(from, to);
    return { root: pivot, set };
  }
  // A strip of tracers runs along a fixed path, with a separate phase
  // offset for each path. A negative rate reverses flow without a jump.
  function stream(
    g: Parent,
    m: Mat,
    points: Point[],
    rate: number | ((phase: number) => number),
    count = 9,
    r = 0.025,
    offset = 0,
  ) {
    const curve = new T.CatmullRomCurve3(points.map((p) => vec(...p)));
    const dots = new T.InstancedMesh(new T.SphereGeometry(1, 10, 6), m, count);
    dots.frustumCulled = false;
    g.add(dots);
    const marker = new T.Object3D();
    const tangent = vec();
    function set(progress: number) {
      for (let i = 0; i < count; i++) {
        const t = wrap(progress + i / count + offset);
        curve.getPointAt(t, marker.position);
        marker.quaternion.setFromUnitVectors(
          up,
          curve.getTangentAt(t, tangent),
        );
        const s = r * Math.min(1, t * 25, (1 - t) * 25);
        marker.scale.set(s, s * 2.7, s);
        marker.updateMatrix();
        dots.setMatrixAt(i, marker.matrix);
      }
      dots.instanceMatrix.needsUpdate = true;
      dots.boundingSphere = null;
    }
    dots.visible = rate !== 0;
    steps.push((phase) => {
      if (dots.visible)
        set(typeof rate === "number" ? phase * rate : rate(phase));
    });
    return dots;
  }
  function finish(
    options: Viewpoint,
    motion: BenchScene["update"],
  ): BenchScene {
    const focus = vec(...(options.focus ?? [0, 0, 0]));
    const direction = vec(...(options.eye ?? [0.39, 0.28, 1])).normalize();
    const toggle =
      options.toggle ??
      (cover.children.length
        ? ["Assemble", "Cutaway"]
        : guides.children.length
          ? ["Hide guides", "Show guides"]
          : undefined);
    batchRigid({ root, moving, labels, focus, size: 1, update: () => {} });
    root.traverseVisible((o) => {
      if (
        o instanceof T.Mesh &&
        o.material instanceof T.MeshStandardMaterial &&
        !o.material.transparent
      ) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    function update(phase: number, alternate: boolean) {
      cover.visible = alternate;
      guides.visible = !alternate;
      const caption = motion(phase, alternate);
      steps.forEach((step) => step(phase));
      return caption;
    }
    return {
      root,
      labels,
      direction,
      focus,
      toggle,
      trace: options.trace,
      update,
      detail: options.detail ? vec(...options.detail) : focus.clone(),
      closeDirection: options.closeEye
        ? vec(...options.closeEye).normalize()
        : direction.clone(),
      zoom: options.zoom ?? 0.57,
      distance: frameScene(root, direction, focus, update, options),
    };
  }
  return {
    ...k,
    root,
    cover,
    guides,
    movingPart,
    joint,
    mark,
    paint,
    light,
    navy,
    teal,
    cream,
    orange,
    yellow,
    green,
    water,
    hot,
    force,
    field,
    ball,
    pipe,
    span,
    rod,
    bolts,
    plate,
    arrow,
    stream,
    finish,
  };
}
