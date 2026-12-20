import test from "node:test";
import { decodeLab, encodeVessel, benchGroups } from "../src/sim/workshop";
import assert from "node:assert/strict";
import { atShaft, gravity, hull, screw } from "../src/sim/workshop/marine/hull";
import {
  dieselLHV,
  displacement_m3,
  shipDieselPoint,
} from "../src/sim/workshop/marine/diesel";
import { shipPower, steamPerKg } from "../src/sim/workshop/marine/electricShip";
import {
  neutralBallast,
  researchDive,
} from "../src/sim/workshop/marine/submersible";

const ship = {
  rpm: 90,
  pitch: 90,
  density: 1025,
  fouling: 10,
  rack: 90,
  heat: 24,
  hotel: 600,
  back: 12,
};
const vehicle = {
  density: 1025,
  ballast: 700,
  battery: 100,
  speed: 2,
  reserve: 20,
  science: 2,
};
function close(a: number, b: number, tolerance = 1e-6) {
  assert.ok(Math.abs(a - b) < tolerance, `${a} vs ${b}`);
}

test("diesel and electric drives move the same hull at matched speed and pitch", () => {
  const diesel = shipDieselPoint(ship),
    electric = shipPower(ship);
  close(diesel.knots, 11.604, 0.001);
  close(diesel.knots, electric.knots);
  close(diesel.shaft_W, electric.shaft_W);
  close(diesel.push_N, diesel.drag_N);
  // n=1 rps at the bollard gives J=0, KT=.36 and KQ=.056.
  const bollard = screw({ ...ship, pitch: 100 }, 60, 0);
  close(bollard.thrust_N, 1025 * 0.36 * 5.2 ** 4);
  close(bollard.torque_Nm, 1025 * 0.056 * 5.2 ** 5);
  close(bollard.openWater, 0);
  const neutral = atShaft({ ...ship, pitch: 0 }, 60);
  close(neutral.speed, 0);
  assert.ok(neutral.shaft_W > 0);
  assert.ok(atShaft({ ...ship, fouling: 80 }, 90).speed < diesel.speed);
  // The pressure acts on the swept volume once per revolution.
  close(displacement_m3, 6 * Math.PI * 0.275 ** 2 * 2.1);
  close(diesel.brakePa * displacement_m3, 2 * Math.PI * diesel.engine_Nm);
  close(
    (diesel.fuel_kg_h * dieselLHV) / 3600,
    diesel.thermalLoss_W + diesel.friction_W + diesel.shaft_W,
  );
  close(diesel.fuelPerMile! * diesel.knots, diesel.fuel_kg_h);
  assert.equal(shipDieselPoint({ ...ship, rpm: 0 }).fuelPerMile, null);
  assert.equal(shipDieselPoint({ ...ship, rpm: 0 }).fuel_W, 0);
});

test("both drive limits settle at a feasible shaft speed across pitch and load", () => {
  for (const pitch of [0, 15, 55, 90, 105, 120])
    for (const density of [1000, 1030])
      for (const fouling of [0, 80])
        for (const rpm of [0, 10, 60, 120]) {
          const s = {
            ...ship,
            pitch,
            density,
            fouling,
            rpm,
            rack: 35,
            heat: 6,
          };
          for (const r of [shipDieselPoint(s), shipPower(s)]) {
            assert.ok(r.rpm <= rpm && r.shaft_W <= r.available_W + 1e-6);
            if (r.limited) close(r.available_W, r.shaft_W, 1e-4);
            else close(r.rpm, rpm);
            assert.ok(r.openWater >= 0 && r.openWater < 1);
            close(r.push_N, r.drag_N);
            close(
              r.shaft_W * hull.shaftEfficiency,
              (r.torque_Nm * 2 * Math.PI * r.rpm) / 60,
            );
            assert.ok(r.tow_W <= r.propeller_W);
          }
        }
  assert.ok(
    shipDieselPoint({ ...ship, rpm: 120, pitch: 120, rack: 35 }).limited,
  );
  assert.ok(shipPower({ ...ship, heat: 6, rpm: 120 }).limited);
});

test("the steam-electric bus meets ship services first and accounts for all heat", () => {
  for (const heat of [0, 1, 10, 24, 40])
    for (const back of [5, 12, 25]) {
      const run = shipPower({ ...ship, heat, back });
      assert.ok(run.heat_W <= heat * 1e6 + 1e-5);
      close(
        run.heat_W,
        run.condenser_W +
          run.mechanical_W +
          run.generatorLoss_W +
          run.hotel_W +
          run.driveLoss_W +
          run.shaft_W,
        1e-4,
      );
      close(run.bus_W, run.hotel_W + run.motorInput_W);
      close(run.hotel_W + run.shortfall_W, 600000);
      if (run.shortfall_W > 0) close(run.shaft_W, 0);
    }
  const spare = shipPower(ship);
  assert.ok(spare.budget_W > spare.heat_W);
  const cold = steamPerKg(5),
    warm = steamPerKg(25);
  assert.ok(cold.net / cold.heat > warm.net / warm.heat);
  close(cold.net + cold.rejected + cold.mechanical, cold.heat, 1e-4);
});

test("trim and hover account for water density, buoyancy, vertical drag and battery load", () => {
  // 20 m³ displaces 20,500 kg of seawater or 20,000 kg of fresh water.
  assert.equal(neutralBallast(1025), 700);
  assert.equal(neutralBallast(1000), 200);
  const neutral = researchDive({ ...vehicle, speed: 0 });
  close(neutral.buoyancy_N, 20500 * gravity);
  close(neutral.hover_W, 0);
  close(neutral.drift(120).metres, 0);
  close(neutral.range_nm, 0);
  close(neutral.hours, 40); // 100 kWh with a 20% reserve and 2 kW hotel load.
  const rise = researchDive({ ...vehicle, ballast: 600 });
  const sink = researchDive({ ...vehicle, ballast: 800 });
  close(rise.lift_N, 980.665);
  close(rise.terminal, -sink.terminal);
  close(rise.hover_W, sink.hover_W);
  close(rise.drift(300).speed, rise.terminal);
  assert.ok(rise.drift(30).metres > 0 && sink.drift(30).metres < 0);
  close(rise.drift(0.001).speed / 0.001, rise.lift_N / rise.mass, 1e-6);
  close(rise.hours * rise.load_W, 80000);
  close(researchDive({ ...vehicle, speed: 4 }).cruise_W, 8 * rise.cruise_W);
  assert.ok(researchDive(vehicle).range_nm > rise.range_nm);
});

test("every vessel link restores one consistent snapshot of all three rigs", () => {
  const marine = benchGroups.marine;
  const settings = {
    ...ship,
    ...vehicle,
    rpm: 115,
    rack: 60,
    heat: 8,
    density: 1000,
    ballast: 200,
  };
  const shared = new Map();
  for (const b of marine) {
    for (const c of b.controls.flatMap((s) => s.items)) {
      if (shared.has(c.key)) assert.deepEqual(shared.get(c.key), c);
      shared.set(c.key, c);
    }
    const hash = encodeVessel(marine, b.id, settings, true);
    const link = decodeLab(hash);
    assert.equal(link.bench, b);
    assert.deepEqual(link.fleet, settings);
    assert.equal(link.view, "3d");
    assert.equal(link.p.density, 1000);
    assert.ok(!hash.includes("fleet.density"));
    assert.equal(encodeVessel(marine, b.id, link.fleet!, true), hash);
    const embedded = decodeLab(
      encodeVessel(marine, b.id, settings, true, true),
    );
    assert.deepEqual(embedded.p, link.p);
    assert.equal(embedded.embed, true);
    assert.equal(embedded.view, "3d");
    assert.equal(embedded.fleet, undefined);
  }
});
test("fleet snapshots validate hidden controls and isolate nonmarine links", () => {
  for (const invalid of [
    "fleet.heat=999",
    "fleet.rpm=1",
    "fleet.ballast=3",
    "fleet.typo=1",
    "fleet.heat=5&fleet.heat=6",
    "view=4d",
    "fleet.__proto__=0",
  ]) {
    assert.throws(() => decodeLab("#lab/ship-diesel?v=1&" + invalid));
  }
  assert.throws(() => decodeLab("#lab/pump-calibration?v=1&view=3d"));
  assert.throws(() => decodeLab("#lab/centrifugal-pump?v=1&fleet.heat=5"));
  assert.equal(decodeLab("#lab/ship-diesel?v=1&pitch=60").fleet, undefined);
});
