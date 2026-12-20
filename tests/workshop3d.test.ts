import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import test from "node:test";
import * as T from "three";
import { dispose } from "../src/scene/parts";
import type { Build } from "../src/scene/workshop/scene";
import { benchById } from "../src/sim/workshop";
import { workshopModels } from "../src/sim/workshop/link";
import { benchDefaults } from "../src/sim/workshop/types";

test("each Workshop model has its own lazy module and a matching catalog entry", () => {
  const files = readdirSync(
    new URL("../src/scene/workshop/models/", import.meta.url),
  ).filter((f) => f.endsWith(".ts"));
  assert.deepEqual(
    files.sort(),
    [...workshopModels].map((id) => id + ".ts").sort(),
  );
});

for (const id of workshopModels)
  test(id + " has a finite 3D mechanism and responsive camera", async () => {
    const bench = benchById(id)!;
    assert.ok(bench);
    const build: Build = (
      await import("../src/scene/workshop/models/" + id + ".ts")
    ).default;
    const p = benchDefaults(bench);
    const points = [p];
    // Include the edges of every individual control on demand. This is
    // heavier than the default smoke run on the time-domain benches.
    if (process.env.MODEL_EDGES)
      for (const { items } of bench.controls)
        for (const c of items)
          for (const v of new Set([c.min, c.max]))
            if (v !== p[c.key]) points.push({ ...p, [c.key]: v });
    for (const settings of points) {
      const rig = build(settings, id);
      try {
        assert.ok(rig.labels.size >= 2, id);
        assert.ok(
          [...rig.labels.keys()].every((label) => label.trim().length > 0),
        );
        for (const aspect of [1.1, 5 / 3, 2.75]) {
          const d = rig.distance(aspect);
          assert.ok(
            Number.isFinite(d) && d > 0 && d < 100,
            "camera distance " + d,
          );
        }
        for (const t of [0, 0.101, 0.23, 0.5, 0.891, 0.999]) {
          const text = rig.update(t, t === 0.5);
          assert.doesNotMatch(text ?? "", /NaN|Infinity|undefined/);
          if (rig.trace) {
            assert.doesNotMatch(rig.trace.points, /NaN|Infinity/);
            assert.ok(Number.isFinite(rig.trace.height(t)));
          }
          rig.root.updateMatrixWorld(true);
          let count = 0;
          rig.root.traverseVisible((o) => {
            if (!(o instanceof T.Mesh)) return;
            count++;
            assert.ok(
              o.matrixWorld.elements.every(Number.isFinite),
              "mesh " + o.name,
            );
            if (o instanceof T.InstancedMesh)
              assert.ok(o.instanceMatrix.array.every(Number.isFinite));
            for (const material of Array.isArray(o.material)
              ? o.material
              : [o.material]) {
              assert.ok(
                Number.isFinite(material.opacity),
                "non-finite opacity at " + t,
              );
              if (material.color)
                assert.ok(
                  material.color.toArray().every(Number.isFinite),
                  "non-finite colour at " + t,
                );
            }
            if (
              t === 0 ||
              o.geometry.attributes.position.usage === T.DynamicDrawUsage
            ) {
              const position = o.geometry.attributes.position;
              assert.ok(
                position.count > 0 && position.array.every(Number.isFinite),
              );
            }
          });
          assert.ok(count > 3, "visible meshes " + count);
        }
      } finally {
        dispose(rig.root);
      }
    }
  });
