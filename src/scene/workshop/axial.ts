import {
  slipperPosition,
  type SwashSetup,
} from "../../sim/workshop/benches/swashplate-pump";
import { tau, type Assembly } from "./assembly";
import type { Parent } from "../parts";

// Axial-piston unit used on both sides of a hydrostatic transmission.
// Cap the displayed piston diameter at the available cylinder spacing.
export function axialUnit(
  s: Assembly,
  g: Parent,
  p: SwashSetup,
  motor = false,
  highSide = Math.sign(p.angle_rad) * (motor ? -1 : 1),
) {
  const {
    group,
    cyl,
    ring,
    box,
    steel,
    al,
    brass,
    black,
    navy,
    orange,
    iron,
    joint,
  } = s;
  const radius = 0.77,
    unit = (2 * radius) / p.pitchCircle_m;
  const r = Math.min(
    radius * Math.sin(Math.PI / p.pistons) * 0.82,
    (p.bore_m * unit) / 2,
  );
  const plateX = -1.48;
  const plate = group(g, "Swashplate", plateX);
  plate.rotation.z = -p.angle_rad;
  ring(plate, orange, 1.27, 0.34, 0.16, -0.12, 0, 0, "x");
  ring(plate, steel, 1.19, 0.36, 0.064, -0.032, 0, 0, "x");
  for (const z of [-1, 1]) {
    cyl(g, navy, 0.18, 0.26, plateX, 0, z * 1.31, "z");
    cyl(g, brass, 0.12, 0.11, plateX, 0, z * 1.44, "z", 6);
  }
  const rotor = joint(g);
  cyl(rotor, steel, 0.235, 4.85, -0.73, 0, 0, "x");
  s.repeat(
    12,
    (t) =>
      (box(
        rotor,
        iron,
        0.54,
        0.062,
        0.06,
        -2.88,
        0.23 * Math.cos(t),
        0.23 * Math.sin(t),
      ).rotation.x = t),
  );
  ring(rotor, black, 0.23, 0.085, 0.03, -3.156, 0, 0, "x");
  cyl(rotor, al, 0.39, 1.48, 0.96, 0, 0, "x");
  for (const x of [0.24, 1.63]) {
    ring(rotor, navy, 1.15, 0.14, 0.13, x, 0, 0, "x");
    ring(rotor, steel, 1.14, 1.06, 0.055, x - 0.086, 0, 0, "x");
  }
  const closed = joint(g);
  ring(closed, navy, 1.18, 1.11, 1.43, 0.94, 0, 0, "x");
  for (let i = 0; i < 7; i++)
    ring(closed, iron, 1.214, 1.17, 0.05, 0.43 + i * 0.171, 0, 0, "x");
  for (const x of [-2.13, 1.86]) {
    ring(g, navy, 1.35, 0.31, 0.2, x, 0, 0, "x");
    ring(g, al, 1.37, 1.19, 0.15, x, 0, 0, "x");
    const flange = group(g, "", x < 0 ? x - 0.12 : x + 0.12);
    flange.rotation.y = (Math.sign(x) * Math.PI) / 2;
    s.bolts(flange, 1.26, 12, 0, 0.052);
  }
  ring(g, navy, 1.33, 1.29, 3.82, -0.11, 0, 0, "x", Math.PI, Math.PI / 2);
  ring(closed, navy, 1.33, 1.29, 3.82, -0.11, 0, 0, "x", Math.PI, -Math.PI / 2);
  const valve = group(g, "Valve plate", 1.99);
  for (const sign of [-1, 1]) {
    const colour =
      highSide === 0 ? iron : sign * highSide > 0 ? orange : s.blue;
    ring(
      valve,
      colour,
      1,
      0.58,
      0.08,
      0,
      0,
      0,
      "x",
      Math.PI - 0.38,
      (sign * Math.PI) / 2 + 0.19,
    );
  }
  const pistons = Array.from({ length: p.pistons }, (_, i) => {
    const t = (tau * (i + 0.25)) / p.pistons,
      y = radius * Math.cos(t),
      z = radius * Math.sin(t);
    ring(rotor, brass, r * 1.14, r, 0.19, 0.21, y, z, "x");
    ring(rotor, al, r * 1.07, r, 1.33, 0.96, y, z, "x", Math.PI, Math.PI / 2);
    const piston = joint(rotor, 0, y, z);
    cyl(piston, al, r * 0.73, 1.17, 0.7, 0, 0, "x");
    cyl(piston, steel, r * 0.986, 0.97, 1.62, 0, 0, "x");
    for (const x of [1.84, 1.94, 2.04])
      ring(piston, black, r, r * 0.96, 0.025, x, 0, 0, "x");
    s.ball(piston, brass, r * 0.86, r * 0.77);
    const shoe = joint(g);
    shoe.rotation.z = -p.angle_rad;
    cyl(shoe, brass, r * 1.07, 0.07, 0.038, 0, 0, "x");
    const oil = s.light(0x41c6ff, 0.75);
    const fluid = s.movingPart(cyl(rotor, oil, r * 0.93, 1, 0, y, z, "x"));
    return { t, shoe, piston, fluid, oil };
  });
  function update(angle: number, assembled: boolean) {
    closed.visible = assembled;
    rotor.rotation.x = angle;
    for (const { t, shoe, piston, fluid, oil } of pistons) {
      const phi = t + angle;
      const x = plateX + slipperPosition(p, phi + Math.PI) * unit;
      piston.position.x = x;
      shoe.position.set(x, radius * Math.cos(phi), radius * Math.sin(phi));
      const end = x + 2.105;
      fluid.scale.y = 1.6 - end;
      fluid.position.x = (1.6 + end) / 2;
      const delivery = -Math.sin(phi) * highSide;
      oil.color.setHex(delivery > 0 ? 0xff5524 : 0x31c3ff);
    }
  }
  return { plate, rotor, valve, piston: pistons[0].piston, update };
}
