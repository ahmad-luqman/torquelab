import * as T from "three";
import type { Point } from "./scene";

// A regular parametric surface. Topology and GPU buffers are stable while
// the vertices follow a changing chamber, contact patch or wing deflection.
export function surface(columns: number, rows: number, dynamic = false) {
  const geometry = new T.BufferGeometry();
  const pos = new T.BufferAttribute(
    new Float32Array((columns + 1) * (rows + 1) * 3),
    3,
  );
  if (dynamic) pos.setUsage(T.DynamicDrawUsage);
  geometry.setAttribute("position", pos);
  const index: number[] = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) {
      const a = j * (columns + 1) + i,
        b = a + columns + 1;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  geometry.setIndex(index);
  function set(
    point: (u: number, v: number, i: number, j: number) => Point,
    lit = true,
  ) {
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= columns; i++)
        pos.setXYZ(
          j * (columns + 1) + i,
          ...point(i / columns, j / rows, i, j),
        );
    pos.needsUpdate = true;
    if (lit) geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
  }
  return { geometry, set };
}
