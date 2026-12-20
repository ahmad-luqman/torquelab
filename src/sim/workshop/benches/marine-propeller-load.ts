import { defaults, getMachine } from "../../catalog";
import { rpmRad } from "../../common";
import { steam } from "../../steam";
import { arrow, circle, line, polygon, rect, text, tracers } from "../shapes";
import {
  check,
  control,
  near,
  reading,
  type Bench,
  type Params,
  type Shape,
  type Vec,
} from "../types";

// The triple-expansion preset supplies engine torque against shaft speed.
const machine = getMachine("marine");
const engine = defaults(machine);
const limit_rpm = machine.limit;

const rho = 1025, // sea water, kg/m³
  g = 9.80665,
  knot = 1852 / 3600; // m/s

// Assumed open-water propeller: thrust and torque coefficients fall in a
// straight line with advance ratio J = V_A / (n D). These are not a
// published series. Thrust reaches zero at J = 1 while torque is still
// positive, as on a real screw.
export const propeller = { kT0: 0.4, jT: 1, kQ0: 0.05, jQ: 1.25 };
export const kT = (J: number) => propeller.kT0 * (1 - J / propeller.jT);
export const kQ = (J: number) => propeller.kQ0 * (1 - J / propeller.jQ);
export const openWaterEfficiency = (J: number) =>
  kQ(J) > 0 ? (J * kT(J)) / (2 * Math.PI * kQ(J)) : 0;
// Ideal actuator disc at the same thrust loading: 2 / (1 + √(1 + C_T)).
export const idealEfficiency = (J: number) =>
  J > 0
    ? 2 / (1 + Math.sqrt(1 + (8 * Math.max(0, kT(J))) / (Math.PI * J * J)))
    : 0;

// Assumed hull: a 40 m coaster. Viscous drag has a constant coefficient.
// Wave drag grows with the fourth power of Froude number in its
// coefficient, so as speed to the sixth in force.
export const hull = {
  length_m: 40,
  viscous: 0.0045,
  wave: 0.5,
  shaft: 0.97, // torque passed by the thrust block and stern tube
};

export type ShipSetup = {
  cutoff: number; // percent
  diameter: number; // m
  wake: number; // fraction of ship speed lost at the propeller
  deduction: number; // fraction of thrust lost to suction on the stern
  area: number; // wetted surface, m²
  foul: number; // fractional rise of the viscous coefficient
  tow_N: number;
  waves?: boolean; // false leaves a purely quadratic hull
};

export function hullResistance_N(s: ShipSetup, speed: number) {
  const froude = speed / Math.sqrt(g * hull.length_m);
  const coefficient =
    hull.viscous * (1 + s.foul) +
    (s.waves === false ? 0 : hull.wave * froude ** 4);
  return 0.5 * rho * s.area * coefficient * speed * speed;
}
const resistance = (s: ShipSetup, speed: number) =>
  hullResistance_N(s, speed) + s.tow_N;

export const advance = (s: ShipSetup, n: number, speed: number) =>
  n > 0 ? (speed * (1 - s.wake)) / (n * s.diameter) : 0;
export const thrust_N = (s: ShipSetup, n: number, speed: number) =>
  rho * n * n * s.diameter ** 4 * kT(advance(s, n, speed));
export const propellerTorque_Nm = (s: ShipSetup, n: number, speed: number) =>
  rho * n * n * s.diameter ** 5 * kQ(advance(s, n, speed));

// Ship speed at a shaft speed of n rev/s: net thrust equals resistance.
// A tow heavier than the bollard pull holds the ship at zero speed.
export function shipSpeed(s: ShipSetup, n: number) {
  const net = (v: number) =>
    (1 - s.deduction) * thrust_N(s, n, v) - resistance(s, v);
  if (!(n > 0) || net(0) <= 0) return 0;
  let low = 0,
    high = (propeller.jT * n * s.diameter) / (1 - s.wake);
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (net(mid) > 0) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

// One parameter object per cut-off, so steam.ts reuses its pressure paths.
const cache = new Map<number, Params>();
function paramsAt(cutoff: number) {
  let p = cache.get(cutoff);
  if (!p) {
    if (cache.size > 100) cache.clear();
    p = { ...engine, cutoff };
    cache.set(cutoff, p);
  }
  return p;
}
export const engineAt = (cutoff: number, rpm: number) =>
  steam(machine, paramsAt(cutoff), rpm);

const power_W = (s: ShipSetup, n: number, speed: number) =>
  2 * Math.PI * n * propellerTorque_Nm(s, n, speed);

// Shaft speed where the engine's torque, less shaft loss, equals the
// propeller's, with the ship at the speed that shaft speed gives it.
export function match(s: ShipSetup) {
  const spare = (rpm: number) =>
    hull.shaft * engineAt(s.cutoff, rpm).torque -
    propellerTorque_Nm(s, rpm / 60, shipSpeed(s, rpm / 60));
  let low = 0,
    high = 460; // the preset's mechanical efficiency reaches zero near 466 rpm
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (spare(mid) > 0) low = mid;
    else high = mid;
  }
  return point(s, (low + high) / 2);
}

export function point(s: ShipSetup, rpm: number) {
  const n = rpm / 60,
    speed = shipSpeed(s, n),
    J = advance(s, n, speed);
  const thrust = thrust_N(s, n, speed),
    torque = propellerTorque_Nm(s, n, speed),
    total = resistance(s, speed);
  const delivered = 2 * Math.PI * n * torque;
  return {
    rpm,
    n,
    speed,
    knots: speed / knot,
    J,
    thrust,
    torque,
    hull_N: total - s.tow_N,
    resistance_N: total,
    held: speed === 0,
    delivered_W: delivered,
    effective_W: total * speed,
    openWater: openWaterEfficiency(J),
    hullEfficiency: (1 - s.deduction) / (1 - s.wake),
    propulsive: delivered > 0 ? (total * speed) / delivered : 0,
  };
}

// Advance ratio on a purely quadratic hull with no tow, in closed form:
// kT0 (1 − J / jT) = a J², with a = S C / (2 D² (1 − w)² (1 − t)).
export function quadraticHullAdvance(s: ShipSetup) {
  const a =
      (s.area * hull.viscous * (1 + s.foul)) /
      (2 * s.diameter ** 2 * (1 - s.wake) ** 2 * (1 - s.deduction)),
    b = propeller.kT0 / propeller.jT;
  return (-b + Math.sqrt(b * b + 4 * a * propeller.kT0)) / (2 * a);
}

const setupOf = (p: Params): ShipSetup => ({
  cutoff: p.cutoff,
  diameter: p.diameter,
  wake: p.wake,
  deduction: p.deduction,
  area: p.area,
  foul: p.foul / 100,
  tow_N: p.tow * 1000,
});

function memo<T>(size: number) {
  const store = new Map<string, T>();
  return (p: Params, make: () => T) => {
    const key = JSON.stringify(p);
    let value = store.get(key);
    if (value === undefined) {
      if (store.size >= size) store.delete(store.keys().next().value!);
      value = make();
      store.set(key, value);
    }
    return value;
  };
}
const states = memo<ReturnType<typeof build>>(6);
const state = (p: Params) => states(p, () => build(p));

function build(p: Params) {
  const s = setupOf(p);
  const now = match(s);
  const steamNow = engineAt(s.cutoff, now.rpm);
  // What the hull really asks for at half the shaft speed, against the
  // cubic law drawn through the present point.
  const half = point(s, now.rpm / 2);
  return { s, now, steamNow, half, cubicHalf_W: now.delivered_W / 8 };
}

const fixed = (v: number, digits = 1) => v.toFixed(digits);

export const marinePropellerLoad: Bench = {
  id: "marine-propeller-load",
  name: "Marine engine and propeller",
  family: "Power systems",
  question:
    "Why can a cubic propeller power curve not tell you how fast the ship will go?",
  summary:
    "Let the triple-expansion engine find its shaft speed against a propeller that is pushing a hull. Then foul the hull or take a tow and watch the advance ratio, the power curve and the ship speed all move.",
  source: {
    label: "US Naval Academy · EN400 Resistance and Powering of Ships",
    url: "https://www.usna.edu/NAOE/_files/documents/Courses/EN400/02.07_Chapter_7.pdf",
  },
  related: "marine",
  limits: [
    "The propeller's straight-line KT and KQ are assumed, not a published series. Cavitation, pitch setting, astern running and relative rotative efficiency are left out.",
    "The hull is an assumed 40 m form: a constant viscous coefficient of 0.0045 plus a wave term of 0.5 Fn⁴. Wake and thrust deduction are held constant, though on a ship both change with speed and loading.",
    "The shaft passes an assumed 97% of engine torque. Engine torque is the preset's steady value, with boiler pressure held and no torque ripple.",
    "Only steady running is solved. Acceleration, shallow water, wind and seaway are left out.",
  ],
  controls: [
    {
      title: "Engine",
      items: [control("cutoff", "Admission cut-off", 52, 15, 90, "%")],
    },
    {
      title: "Propeller",
      items: [
        control("diameter", "Propeller diameter", 2.3, 1.8, 3, "m", 0.05),
        control("wake", "Wake fraction", 0.2, 0, 0.4, "", 0.01),
        control("deduction", "Thrust deduction", 0.15, 0, 0.3, "", 0.01),
      ],
    },
    {
      title: "Hull",
      items: [
        control("area", "Wetted surface", 420, 250, 700, "m²", 10),
        control("foul", "Fouling, added friction", 0, 0, 100, "%", 5),
        control("tow", "Tow rope pull", 0, 0, 30, "kN"),
      ],
    },
  ],
  solve(p) {
    const { now, steamNow, half, cubicHalf_W } = state(p);
    const flow = steamNow.steam!.mass;
    return {
      readings: [
        { label: "Ship speed", value: now.knots, unit: "kn", digits: 2 },
        { label: "Shaft speed", value: now.rpm, unit: "rpm", digits: 1 },
        { label: "Advance ratio J", value: now.J, unit: "", digits: 3 },
        { label: "Propeller thrust", value: now.thrust / 1000, unit: "kN" },
        {
          label: "Hull resistance",
          value: now.hull_N / 1000,
          unit: "kN",
          digits: 2,
        },
        {
          label: "Shaft torque at the propeller",
          value: now.torque / 1000,
          unit: "kN·m",
          digits: 2,
        },
        {
          label: "Delivered power",
          value: now.delivered_W / 1000,
          unit: "kW",
          digits: 1,
        },
        {
          label: "Effective power, hull and tow",
          value: now.effective_W / 1000,
          unit: "kW",
          digits: 1,
        },
        {
          label: "Open-water efficiency",
          value: now.openWater * 100,
          unit: "%",
          digits: 1,
        },
        {
          label: "Propulsive efficiency",
          value: now.propulsive * 100,
          unit: "%",
          digits: 1,
        },
        {
          label: "Power at half shaft speed, this hull",
          value: half.delivered_W / 1000,
          unit: "kW",
          digits: 2,
        },
        {
          label: "Power at half shaft speed, cubic law",
          value: cubicHalf_W / 1000,
          unit: "kW",
          digits: 2,
        },
        { label: "Steam flow", value: flow, unit: "kg/s", digits: 3 },
      ],
      warning: now.held
        ? "The tow is heavier than the propeller's pull at rest. The ship makes no headway."
        : now.rpm > limit_rpm
          ? `The engine runs past its ${limit_rpm} rpm limit. This propeller is too small for it.`
          : undefined,
    };
  },
  plots(p) {
    const { s, now } = state(p);
    const top = Math.max(220, 20 * Math.ceil((1.1 * now.rpm) / 20));
    const speeds = Array.from({ length: top / 2 + 1 }, (_, i) => 2 * i);
    const ceiling = 1.6 * Math.max(now.delivered_W, 1);
    const knots = Array.from({ length: 141 }, (_, i) => i / 10);
    const pull = 1.5 * (1 - s.deduction) * thrust_N(s, now.n, 0);
    const ratios = Array.from({ length: 101 }, (_, i) => i / 100);
    return [
      {
        title: "Power the propeller takes",
        axis: "Shaft (rpm)",
        unit: "kW",
        lines: [
          {
            label: "This hull",
            points: speeds.map((x) => ({
              x,
              y:
                Math.min(ceiling, power_W(s, x / 60, shipSpeed(s, x / 60))) /
                1000,
            })),
          },
          {
            label: "Cubic law",
            points: speeds.map((x) => ({
              x,
              y: Math.min(ceiling, now.delivered_W * (x / now.rpm) ** 3) / 1000,
            })),
          },
          {
            label: "Engine",
            points: speeds.map((x) => ({
              x,
              y:
                Math.max(
                  0,
                  Math.min(
                    ceiling,
                    hull.shaft * engineAt(s.cutoff, x).torque * x * rpmRad,
                  ),
                ) / 1000,
            })),
          },
        ],
        marker: { x: now.rpm, label: "Match" },
      },
      {
        title: "Thrust and resistance at this shaft speed",
        axis: "Ship speed (kn)",
        unit: "kN",
        lines: [
          {
            label: "Net thrust",
            points: knots.map((x) => ({
              x,
              y:
                Math.max(0, (1 - s.deduction) * thrust_N(s, now.n, x * knot)) /
                1000,
            })),
          },
          {
            label: "Hull and tow",
            points: knots.map((x) => ({
              x,
              y: Math.min(pull, resistance(s, x * knot)) / 1000,
            })),
          },
        ],
        marker: { x: now.knots, label: "Ship speed" },
      },
      {
        title: "Propeller in open water (assumed)",
        axis: "J",
        unit: "",
        lines: [
          { label: "KT", points: ratios.map((x) => ({ x, y: kT(x) })) },
          {
            label: "10 KQ",
            points: ratios.map((x) => ({ x, y: 10 * kQ(x) })),
          },
          {
            label: "Efficiency",
            points: ratios.map((x) => ({ x, y: openWaterEfficiency(x) })),
          },
        ],
        marker: { x: now.J, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const { s, now } = state(p);
    const turns = Math.max(1, Math.round(now.rpm / 30));
    const angle = 2 * Math.PI * phase * turns;
    const shaft = -12,
      hubX = -66,
      radius = 5.5 * s.diameter;
    // Stern to the left, bow to the right. Water passes right to left.
    const outline: Vec[] = [
      [-58, 26],
      [90, 26],
      [84, 10],
      [72, -22],
      [60, -28],
      [-40, -28],
      [-52, -20],
      [-58, -6],
    ];
    // A blade seen from the side swings between full height and edge-on.
    const blade = (turn: number): Shape => {
      const reach = radius * Math.cos(turn),
        chord = 1 + 2.6 * Math.abs(Math.sin(turn));
      return polygon(
        [
          [hubX, shaft],
          [hubX - chord, shaft + reach * 0.6],
          [hubX, shaft + reach],
          [hubX + chord, shaft + reach * 0.6],
        ],
        { fill: "accent" },
      );
    };
    const cylinders = [
      { x: -24, bore: 7, label: "HP" },
      { x: -8, bore: 11, label: "IP" },
      { x: 13, bore: 16, label: "LP" },
    ];
    const scale = 20 / Math.max(now.thrust, now.resistance_N, 1);
    const shapes: Shape[] = [
      rect(-100, -60, 200, 74, { fill: "fluid", opacity: 0.16 }),
      line(
        [
          [-100, 14],
          [100, 14],
        ],
        { stroke: "fluid", width: 0.8 },
      ),
      // Funnel, wheelhouse and hull.
      rect(34, 26, 9, 13, { fill: "dark", stroke: "metal", width: 0.8 }),
      rect(52, 26, 16, 8, { fill: "dark", stroke: "metal", width: 0.8 }),
      polygon(outline, { fill: "dark", stroke: "metal", width: 1.2 }),
      rect(-82, shaft - 15, 3.5, 32, { fill: "metal" }),
      // Swept disc edge-on, shaft line and thrust block.
      line(
        [
          [hubX, shaft - radius],
          [hubX, shaft + radius],
        ],
        { stroke: "muted", dash: true, width: 0.6 },
      ),
      line(
        [
          [hubX, shaft],
          [28, shaft],
        ],
        { stroke: "metal", width: 1.6 },
      ),
      rect(-44, shaft - 3, 5, 6, { fill: "metal" }),
      ...cylinders.flatMap(({ x, bore, label }, i): Shape[] => {
        const turn = angle + (i * 2 * Math.PI) / 3;
        const pin: Vec = [x + 3 * Math.sin(turn), shaft + 3 * Math.cos(turn)];
        const head = 3 + 3 * Math.cos(turn);
        return [
          rect(x - bore / 2, -1, bore, 22, {
            fill: "dark",
            stroke: "metal",
            width: 0.8,
          }),
          rect(x - bore / 2 + 0.6, head + 2, bore - 1.2, 18.4 - head, {
            fill: i === 0 ? "hot" : i === 1 ? "gas" : "cool",
            opacity: 0.55,
          }),
          rect(x - bore / 2 + 0.6, head, bore - 1.2, 2, { fill: "accent" }),
          line([[x, head], pin], { stroke: "metal", width: 1 }),
          line([[x, shaft], pin], { stroke: "accent", width: 1.4 }),
          text([x, 29], label, "muted", 4),
        ];
      }),
      blade(angle),
      blade(angle + (2 * Math.PI) / 3),
      blade(angle + (4 * Math.PI) / 3),
      circle([hubX, shaft], 2, { fill: "metal" }),
      text(
        [hubX, shaft - radius - 6],
        "D " + fixed(s.diameter, 2) + " m",
        "muted",
        4,
      ),
      // Forces on the ship.
      arrow([-36, -21], [-36 + scale * now.thrust, -21], "force"),
      text(
        [-12, -22.5],
        "thrust " + fixed(now.thrust / 1000) + " kN",
        "force",
        4.5,
        "start",
      ),
      arrow([98, -6], [98 - Math.max(2, scale * now.hull_N), -6], "hot"),
      text([98, -14], "hull", "hot", 4.5, "end"),
      text([98, -20], fixed(now.hull_N / 1000) + " kN", "hot", 4.5, "end"),
      text(
        [0, 50],
        fixed(now.knots, 2) + " kn at " + fixed(now.rpm, 0) + " rpm",
        "fluid",
        6,
      ),
      text([-70, 50], "J = " + fixed(now.J, 3), "accent", 5),
    ];
    if (s.tow_N > 0)
      shapes.push(
        arrow([-58, 20], [-58 - Math.max(6, scale * s.tow_N), 19], "hot"),
        text(
          [-62, 26],
          "tow " + fixed(s.tow_N / 1000, 0) + " kN",
          "hot",
          4.5,
          "end",
        ),
      );
    if (now.speed > 0) {
      const lanes = Math.max(1, Math.round(now.knots / 2.5));
      shapes.push(
        ...tracers(
          [
            [98, -37],
            [-42, -37],
            [-56, shaft],
            [-98, shaft],
          ],
          9,
          phase * lanes,
        ),
        ...tracers(
          [
            [98, -50],
            [-98, -50],
          ],
          8,
          phase * lanes,
        ),
      );
    }
    return shapes;
  },
  checks(p) {
    const { s, now, steamNow, half, cubicHalf_W } = state(p);
    // A hull with twice the resistance at every speed, matched afresh.
    const rough = match({
      ...s,
      area: 2 * s.area,
      tow_N: 2 * s.tow_N,
    });
    const coefficient = (m: typeof now) => m.delivered_W / m.n ** 3;
    const guess = (now.knots * rough.rpm) / now.rpm;
    // The same propeller on a purely quadratic hull with no tow.
    const plain = { ...s, tow_N: 0, waves: false };
    const one = point(plain, 60),
      two = point(plain, 120);
    const closed = quadraticHullAdvance(plain);
    let margin = 1;
    for (let i = 1; i < 100; i++)
      margin = Math.min(
        margin,
        idealEfficiency(i / 100) - openWaterEfficiency(i / 100),
      );
    const shaft_W = hull.shaft * steamNow.power;
    const chain = now.delivered_W * now.openWater * now.hullEfficiency;
    return [
      check(
        "A cubic propeller power curve at fixed coefficient alone cannot predict ship speed",
        now.held ? rough.held : rough.J < now.J && rough.knots < guess,
        now.held
          ? "The ship is held at zero speed, where the cubic law has no speed to offer."
          : `Doubling the resistance moves J from ${fixed(now.J, 3)} to ${fixed(rough.J, 3)} and P / n³ from ${fixed(coefficient(now) / 1000, 2)} to ${fixed(coefficient(rough) / 1000, 2)} kW·s³. Speed in step with the shaft would be ${fixed(guess, 2)} kn. The matched ship makes ${fixed(rough.knots, 2)} kn. At half shaft speed this hull takes ${fixed(half.delivered_W / 1000, 2)} kW where the cubic law says ${fixed(cubicHalf_W / 1000, 2)} kW.`,
      ),
      check(
        "At the match, thrust equals resistance divided by (1 − t)",
        now.held
          ? (1 - s.deduction) * now.thrust <= now.resistance_N
          : near(now.thrust, now.resistance_N / (1 - s.deduction), 1e-7),
        now.held
          ? `Held: ${fixed(((1 - s.deduction) * now.thrust) / 1000, 2)} kN of net thrust against a ${fixed(s.tow_N / 1000, 2)} kN tow.`
          : `Thrust ${fixed(now.thrust / 1000, 3)} kN against ${fixed(now.resistance_N / 1000, 3)} / ${fixed(1 - s.deduction, 2)} = ${fixed(now.resistance_N / (1 - s.deduction) / 1000, 3)} kN.`,
      ),
      check(
        "Engine torque through the shaft equals propeller torque",
        near(hull.shaft * steamNow.torque, now.torque, 1e-7),
        `Engine ${fixed(steamNow.torque, 1)} N·m × ${hull.shaft} = ${fixed(hull.shaft * steamNow.torque, 1)} N·m against ρ n² D⁵ KQ = ${fixed(now.torque, 1)} N·m.`,
      ),
      check(
        "Delivered power is 2π n Q, and effective power is that times the open-water and hull efficiencies",
        near(now.delivered_W, shaft_W, 1e-7) &&
          near(now.effective_W, chain, 1e-7, 1e-6),
        `2π n Q = ${fixed(now.delivered_W / 1000, 3)} kW against ${fixed(shaft_W / 1000, 3)} kW from the engine. R V = ${fixed(now.effective_W / 1000, 3)} kW against ${fixed(now.delivered_W / 1000, 3)} × ${fixed(now.openWater, 4)} × ${fixed(now.hullEfficiency, 4)} = ${fixed(chain / 1000, 3)} kW.`,
      ),
      check(
        "With the advance ratio fixed, doubling shaft speed multiplies propeller power by eight",
        near(one.J, two.J, 1e-9) &&
          near(one.J, closed, 1e-9) &&
          near(two.delivered_W, 8 * one.delivered_W, 1e-9),
        `Without waves or tow the hull holds J at ${fixed(one.J, 5)} (closed form ${fixed(closed, 5)}) and power rises ${fixed(two.delivered_W / one.delivered_W, 4)} times from 60 to 120 rpm. On the hull as set it rises ${fixed(point(s, 120).delivered_W / point(s, 60).delivered_W, 3)} times.`,
      ),
      check(
        "The assumed propeller never beats an ideal actuator disc",
        margin > 0 &&
          (now.J <= 0 || now.openWater < idealEfficiency(now.J)) &&
          kQ(propeller.jT) > 0,
        `Now ${fixed(100 * now.openWater, 1)}% against ${fixed(100 * idealEfficiency(now.J), 1)}% ideal. The smallest margin over J = 0.01–0.99 is ${fixed(100 * margin, 2)} points.`,
      ),
    ];
  },
  predict: {
    question:
      "Put a 15 kN tow on the rope. Does the cubic law still predict the power at half shaft speed?",
    choices: [
      { id: "close", label: "Yes, within 10%" },
      { id: "low", label: "No, it predicts too little" },
      { id: "high", label: "No, it predicts too much" },
    ],
    test: { label: "Add a 15 kN tow", apply: (p) => ({ ...p, tow: 15 }) },
    unready: (p) =>
      p.tow > 5
        ? "A tow is already on the rope. Set the tow rope pull to 0 to try a prediction."
        : undefined,
    answer(before, after) {
      const read = (q: Params) => {
        const out = marinePropellerLoad.solve(q);
        return {
          hull: reading(out, "Power at half shaft speed, this hull"),
          cube: reading(out, "Power at half shaft speed, cubic law"),
          speed: reading(out, "Ship speed"),
        };
      };
      const a = read(before),
        b = read(after),
        error = (b.cube - b.hull) / b.hull;
      const id = Math.abs(error) < 0.1 ? "close" : error < 0 ? "low" : "high";
      const gap = (x: { hull: number; cube: number }) =>
        `${x.hull.toFixed(1)} kW needed against ${x.cube.toFixed(1)} kW from the cubic law`;
      return {
        id,
        explain: [
          `Free running at half shaft speed: ${gap(a)}. With the tow: ${gap(b)}.`,
          "Hull resistance grows roughly with the square of speed, so the power it absorbs follows the cube of shaft speed.",
          id === "low"
            ? "A tow rope pulls about as hard at any speed, so at half speed it still needs nearly the full force, and the power falls much less than the cube."
            : id === "close"
              ? "Here the tow is small next to the hull's own resistance, so the cube still holds."
              : "Here the power falls faster than the cube, so the law overstates it.",
          `At this admission the ship slows from ${a.speed.toFixed(2)} to ${b.speed.toFixed(2)} kn.`,
        ].join(" "),
      };
    },
  },
};

export { state as marineLoad };
