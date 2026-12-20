import { strict as assert } from "node:assert";
import test from "node:test";
import { Quaternion, Vector3 } from "three";
import { dispose } from "../src/scene/parts";
import type { BenchScene, Build } from "../src/scene/workshop/scene";
import { history, integrateRate } from "../src/scene/workshop/history";
import { benchById } from "../src/sim/workshop";
import { benchDefaults, type Params } from "../src/sim/workshop/types";

async function inspect(
  id: string,
  overrides: Params,
  inspectScene: (scene: BenchScene) => void,
) {
  const bench = benchById(id)!;
  const build: Build = (
    await import("../src/scene/workshop/models/" + id + ".ts")
  ).default;
  const scene = build({ ...benchDefaults(bench), ...overrides }, id);
  try {
    inspectScene(scene);
  } finally {
    dispose(scene.root);
  }
}

function position(scene: BenchScene, label: string, t: number) {
  scene.update(t, false);
  return scene.labels.get(label)!.getWorldPosition(new Vector3());
}

test("the swashplate passes through neutral and reverses piston travel and delivery", async () => {
  const travel: number[] = [];
  for (const angle of [12, 0, -12])
    await inspect("swashplate-pump", { speed: 1500, angle }, (scene) => {
      const start = position(scene, "Piston", 0),
        end = position(scene, "Piston", 0.25);
      travel.push(end.x - start.x);
      const message = scene.update(0.25, false);
      assert.match(
        message || "",
        angle === 0 ? /Neutral/ : angle > 0 ? /Port A/ : /Port B/,
      );
      assert.ok(start.distanceTo(end) > 1, "barrel turns even in neutral");
    });
  assert.ok(Math.abs(travel[0]) > 0.1);
  assert.equal(travel[1], 0);
  assert.ok(Math.abs(travel[0] + travel[2]) < 1e-12);
  await inspect("swashplate-pump", { speed: 0 }, (scene) => {
    assert.ok(
      position(scene, "Piston", 0).equals(position(scene, "Piston", 0.46)),
    );
  });
});

test("an orbiting scroll translates while retaining its orientation", async () => {
  await inspect("scroll-compressor", {}, (scene) => {
    const start = position(scene, "Orbiting scroll", 0);
    const part = scene.labels.get("Orbiting scroll")!;
    const orientation = part.getWorldQuaternion(new Quaternion());
    assert.ok(
      position(scene, "Orbiting scroll", 0.081).distanceTo(start) > 0.01,
    );
    assert.ok(part.getWorldQuaternion(new Quaternion()).equals(orientation));
    assert.ok(
      position(scene, "Orbiting scroll", 0).equals(start),
      "scrub returns to the start",
    );
  });
});

test("reversing the wave reverses airflow while Wells blades keep rotating forward", async () => {
  await inspect("wells-turbine", {}, (scene) => {
    assert.match(scene.update(0, false) || "", /Air out/);
    assert.match(scene.update(0.5, false) || "", /Air in/);
    for (const t of [0, 0.5]) {
      const from = position(scene, "Symmetric blade", t),
        to = position(scene, "Symmetric blade", t + 0.012);
      assert.ok(from.cross(to).y > 0);
    }
  });
});

test("the 3D valves switch at the selected crank angles and the pressure trace peaks at ignition", async () => {
  await inspect("valve-timing", { ivc: 60, evo: 30 }, (scene) => {
    const y = (label: string, degrees: number) =>
      position(scene, label, degrees / 720).y;
    assert.ok(y("Intake", 239) < y("Intake", 240));
    assert.ok(y("Exhaust", 509) > y("Exhaust", 510));
    assert.ok(scene.trace!.height(0.5) < scene.trace!.height(0.499));
  });
});

test("a horizontal boiler volume fraction sets a chord, with matching pressure on replay", async () => {
  for (const fill of [40, 70, 90]) {
    await inspect("boiler-storage", { fill }, (scene) => {
      const level = position(scene, "Water level", 0);
      const half = Math.atan2(level.z, -level.y);
      const fraction = (half - Math.sin(2 * half) / 2) / Math.PI;
      assert.ok(Math.abs(fraction - fill / 100) < 1e-8);
      const first = scene.update(0.25, false);
      scene.update(0.76, true);
      assert.equal(scene.update(0.25, false), first);
    });
  }
});

test("time-series playback integrates variable steps, stops and reversals without frame state", () => {
  const uniform = history([0, 2, 0, -2, 0], 4);
  const staggered = integrateRate(
    [
      { t: 0, v: 0 },
      { t: 0.5, v: 1 },
      { t: 1, v: 2 },
      { t: 3, v: -2 },
      { t: 4, v: 0 },
    ],
    (r) => r.v,
  );
  for (const t of [4, 0.5, 2, 0, 3.25, 1, 2.5]) {
    assert.equal(staggered(t), uniform(t / 4).integral);
  }
  assert.equal(staggered(0.5), 0.25);
  assert.equal(staggered(2), 2);
  assert.equal(staggered(4), 0);
});

test("the vehicle distinguishes power return, friction braking, clutch shifts and tyre slip", async () => {
  await inspect("hybrid-assist-regen", { regen: 100 }, (scene) => {
    assert.match(scene.update(0.17, false) || "", /Drive/);
    assert.match(scene.update(0.875, false) || "", /Regen/);
  });
  await inspect("hybrid-assist-regen", { regen: 0 }, (scene) => {
    assert.match(scene.update(0.875, false) || "", /Friction/);
  });
  await inspect("standing-start", {}, (scene) => {
    assert.match(scene.update(0, false) || "", /G1 · Slip/);
    assert.match(scene.update(0.32, false) || "", /G2 · Shift/);
    assert.match(scene.update(0.398, false) || "", /G2 · Locked/);
  });
  for (const control of [0, 1])
    await inspect("wheelspin", { grip: 0.35, control }, (scene) => {
      const height = scene.trace!.height;
      assert.equal(height(0.08) === height(0), !!control);
    });
});
