import { rad, rpmRad } from "../../common";
import {
  arrow,
  circle,
  line,
  polar,
  polygon,
  rect,
  rotate,
  sector,
  text,
} from "../shapes";
import {
  check,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
  type Tone,
  type Vec,
} from "../types";

// Kinematic ideal: rigid parts, incompressible oil, no leakage or friction.
export type SwashSetup = {
  pistons: number;
  bore_m: number;
  pitchCircle_m: number; // diameter of the circle of piston axes
  angle_rad: number; // swashplate tilt, signed through neutral
  rpm: number;
  pressure_Pa: number; // load pressure on whichever port delivers
};

const boreArea = (s: SwashSetup) => (Math.PI * s.bore_m ** 2) / 4;

// Signed: a negative tilt gives a negative stroke.
export const pistonStroke = (s: SwashSetup) =>
  s.pitchCircle_m * Math.tan(s.angle_rad);

// Volume moved from port B to port A per turn, in m³.
export const swashDisplacement = (s: SwashSetup) =>
  s.pistons * boreArea(s) * pistonStroke(s);

// Piston k sits at angle φ around the shaft. φ = 0 is where a positive
// tilt leaves the piston furthest out of its bore. It then moves inward
// over port A until φ = π and outward over port B.
const pistonAngle = (s: SwashSetup, theta: number, k: number) =>
  theta + (2 * Math.PI * k) / s.pistons;

// How far a piston has moved into its bore.
export const pistonTravel = (s: SwashSetup, phi: number) =>
  (pistonStroke(s) / 2) * (1 - Math.cos(phi));

// Where a piston's axis meets the plate, along the shaft. The plate is the
// plane through the shaft whose normal is tilted by the swash angle, so a
// point (x, y) lies on it when x cos(tilt) = y sin(tilt). The piston's
// axis is at height y = −pitch radius × cos φ.
export function slipperPosition(s: SwashSetup, phi: number) {
  const y = -(s.pitchCircle_m / 2) * Math.cos(phi);
  return (y * Math.sin(s.angle_rad)) / Math.cos(s.angle_rad);
}

// Velocity into the bore, the derivative of the travel.
const pistonSpeed = (s: SwashSetup, phi: number) =>
  (pistonStroke(s) / 2) * s.rpm * rpmRad * Math.sin(phi);

// Flow leaving port A at shaft angle θ: the pistons over that port.
export function portAFlow(s: SwashSetup, theta: number) {
  let sum = 0;
  for (let k = 0; k < s.pistons; k++) {
    const phi = pistonAngle(s, theta, k);
    if (Math.sin(phi) > 0) sum += pistonSpeed(s, phi);
  }
  return boreArea(s) * sum;
}

// Flow entering port B at the same instant: the remaining pistons.
export function portBFlow(s: SwashSetup, theta: number) {
  let sum = 0;
  for (let k = 0; k < s.pistons; k++) {
    const phi = pistonAngle(s, theta, k);
    if (Math.sin(phi) <= 0) sum -= pistonSpeed(s, phi);
  }
  return boreArea(s) * sum;
}

// Shaft torque from statics. Each piston on the pressure side pushes on
// the tilted plate with force pressure × area. The plate pushes back with
// a side force of that times tan(tilt), acting at a lever arm of
// pitch radius × sin φ about the shaft.
export function swashTorque(s: SwashSetup, theta: number) {
  const force = s.pressure_Pa * boreArea(s);
  const side = force * Math.tan(Math.abs(s.angle_rad));
  const loaded = s.angle_rad >= 0 ? 1 : -1; // which half carries pressure
  let sum = 0;
  for (let k = 0; k < s.pistons; k++) {
    const arm =
      (s.pitchCircle_m / 2) * Math.sin(pistonAngle(s, theta, k)) * loaded;
    if (arm > 0) sum += side * arm;
  }
  return sum;
}

// Peak-to-peak flow swing over the mean, from summing the sines of the
// pistons over one port. With an even count the opposite pistons change
// ports together. With an odd count they alternate, which doubles the
// ripple frequency and roughly quarters its size.
export function rippleClosedForm(pistons: number) {
  const even = pistons % 2 === 0;
  const step = Math.PI / (even ? pistons : 2 * pistons);
  return step * Math.tan(step / 2);
}

const samples = 3600;
const overTurn = (f: (theta: number) => number) => {
  let sum = 0,
    low = Infinity,
    high = -Infinity;
  for (let i = 0; i < samples; i++) {
    const v = f((2 * Math.PI * (i + 0.5)) / samples);
    sum += v;
    low = Math.min(low, v);
    high = Math.max(high, v);
  }
  return { mean: sum / samples, low, high };
};

// Ripple found by scanning the summed piston flows, for any count.
export function rippleScanned(pistons: number) {
  const unit: SwashSetup = {
    pistons,
    bore_m: 1,
    pitchCircle_m: 1,
    angle_rad: 0.2,
    rpm: 60,
    pressure_Pa: 0,
  };
  // The extremes fall on multiples of π / (2 × pistons), so sample those
  // angles exactly and a few between them.
  const n = 80 * pistons;
  let sum = 0,
    low = Infinity,
    high = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = portAFlow(unit, (2 * Math.PI * i) / n);
    sum += v;
    low = Math.min(low, v);
    high = Math.max(high, v);
  }
  return (high - low) / (sum / n);
}

export function swashPoint(s: SwashSetup) {
  const displacement = swashDisplacement(s);
  const flow = (displacement * s.rpm) / 60; // out of port A, m³/s
  const torque_Nm = (s.pressure_Pa * Math.abs(displacement)) / (2 * Math.PI);
  return {
    stroke_m: pistonStroke(s),
    displacement,
    flow,
    torque_Nm,
    shaft_W: torque_Nm * s.rpm * rpmRad,
    ripple: displacement !== 0 ? rippleClosedForm(s.pistons) : 0,
    rippleHz:
      displacement !== 0
        ? ((s.pistons % 2 ? 2 : 1) * s.pistons * Math.abs(s.rpm)) / 60
        : 0,
    pistonSpeed: (Math.abs(pistonStroke(s)) / 2) * Math.abs(s.rpm) * rpmRad,
  };
}

const bar = 1e5,
  litresPerMinute = 60000;

export const swashSetup = (p: Params): SwashSetup => ({
  pistons: p.pistons,
  bore_m: p.bore / 1000,
  pitchCircle_m: p.circle / 1000,
  angle_rad: p.angle * rad,
  rpm: p.speed,
  pressure_Pa: p.pressure * bar,
});

// Share of the mean flow carried at each shaft angle, for a piston count.
const rippleTrace = (pistons: number, degrees: number) => {
  let sum = 0;
  for (let k = 0; k < pistons; k++)
    sum += Math.max(0, Math.sin(degrees * rad + (2 * Math.PI * k) / pistons));
  return (100 * sum * Math.PI) / pistons;
};

export const swashplatePump: Bench = {
  id: "swashplate-pump",
  name: "Axial piston pump",
  family: "Pumps",
  question:
    "How does tilting a plate change the flow from a pump whose shaft speed stays the same?",
  summary:
    "Tilt the swashplate through neutral and watch stroke and port flow shrink, vanish and reverse together. Then change the piston count and compare the ripple.",
  source: {
    label:
      "Danfoss · Series 42 Axial Piston Closed Circuit Pumps, service manual",
    url: "https://assets.danfoss.com/documents/latest/149120/AX152886481696en-000501.pdf#page=9",
  },
  limits: [
    "This is the kinematic ideal. Leakage to the case, oil compressibility and friction are left out, so real flow is lower and falls as pressure rises.",
    "Each piston changes port exactly at the end of its stroke. Real valve plates add relief grooves and timing that reshape the ripple.",
    "The load pressure is taken to oppose whichever port delivers. The dimensions are illustrative, not those of a catalogue pump.",
  ],
  controls: [
    {
      title: "Duty",
      items: [
        control("angle", "Swashplate angle", 12, -18, 18, "°", 0.5),
        control("speed", "Shaft speed", 1500, 0, 3000, "rpm", 50),
        control("pressure", "Load pressure", 200, 0, 350, "bar", 10),
      ],
    },
    {
      title: "Rotating group",
      items: [
        control("pistons", "Pistons", 9, 5, 11, "", 1),
        control("bore", "Piston diameter", 17, 10, 30, "mm", 1),
        control("circle", "Pitch-circle diameter", 70, 50, 120, "mm", 5),
      ],
    },
  ],
  solve(p) {
    const r = swashPoint(swashSetup(p));
    return {
      readings: [
        {
          label: "Flow out of port A",
          value: r.flow * litresPerMinute,
          unit: "L/min",
          digits: 2,
        },
        {
          label: "Displacement",
          value: r.displacement * 1e6,
          unit: "cm³/rev",
          digits: 2,
        },
        {
          label: "Piston stroke",
          value: r.stroke_m * 1000,
          unit: "mm",
          digits: 2,
        },
        {
          label: "Flow ripple, peak to peak",
          value: r.ripple * 100,
          unit: "%",
          digits: 2,
        },
        { label: "Ripple frequency", value: r.rippleHz, unit: "Hz", digits: 0 },
        { label: "Shaft torque", value: r.torque_Nm, unit: "N·m", digits: 1 },
        {
          label: "Shaft power",
          value: r.shaft_W / 1000,
          unit: "kW",
          digits: 2,
        },
        {
          label: "Peak piston speed",
          value: r.pistonSpeed,
          unit: "m/s",
          digits: 2,
        },
      ],
      warning:
        p.angle === 0
          ? "Swashplate at neutral. The pistons do not stroke, so nothing is delivered."
          : p.speed === 0
            ? "Shaft at rest. Nothing is delivered."
            : undefined,
    };
  },
  plots(p) {
    const setup = swashSetup(p);
    const now = swashPoint(setup);
    const turn = Array.from({ length: 361 }, (_, i) => i);
    const tilts = Array.from({ length: 73 }, (_, i) => -18 + i * 0.5);
    const quarter = Array.from({ length: 361 }, (_, i) => i * 0.25);
    const one = { ...setup, pistons: 1 };
    return [
      {
        title: "Flow out of port A over one turn",
        axis: "Shaft angle (°)",
        unit: "L/min",
        lines: [
          {
            label: "All pistons",
            points: turn.map((x) => ({
              x,
              y: portAFlow(setup, x * rad) * litresPerMinute,
            })),
          },
          {
            label: "One piston",
            points: turn.map((x) => ({
              x,
              y: portAFlow(one, x * rad) * litresPerMinute,
            })),
          },
          {
            label: "Mean",
            points: turn.map((x) => ({ x, y: now.flow * litresPerMinute })),
          },
        ],
      },
      {
        title: "Mean flow against swashplate angle",
        axis: "Swashplate angle (°)",
        unit: "L/min",
        lines: [
          {
            label: "Out of port A",
            points: tilts.map((x) => ({
              x,
              y:
                swashPoint({ ...setup, angle_rad: x * rad }).flow *
                litresPerMinute,
            })),
          },
        ],
        marker: { x: p.angle, label: "Now" },
      },
      {
        title: "Port flow as a share of its mean",
        axis: "Shaft angle (°)",
        unit: "%",
        lines: [p.pistons, p.pistons - 1].map((count) => ({
          label: count + " pistons",
          points: quarter.map((x) => ({ x, y: rippleTrace(count, x) })),
        })),
      },
    ];
  },
  draw(p, phase) {
    const s = swashSetup(p);
    const r = swashPoint(s);
    const z = p.pistons;
    const tilt = Math.tan(s.angle_rad);
    const pitchR = 12 + 0.1 * p.circle, // drawn pitch radius
      half = 1 + 0.1 * p.bore, // drawn piston half-width
      barrel = pitchR + half + 4;
    const turns = p.speed > 0 ? Math.max(1, Math.round(p.speed / 750)) : 0;
    const turned = 2 * Math.PI * phase * turns;
    const plateX = -62,
      face = -44, // barrel end facing the plate
      valve = 8, // barrel end on the valve plate
      length = 30; // drawn piston length
    // Viewed from the side, a piston at height y meets the plate at
    // plateX + y × tan(tilt). Rising pistons are pushed in when the tilt
    // is positive.
    const pistons = Array.from({ length: z }, (_, k) => {
      // From the top, towards us. A quarter pitch of offset keeps near and
      // far pistons from hiding each other at the start.
      const a = turned + (2 * Math.PI * (k + 0.25)) / z;
      const inward = -Math.sin(a) * tilt * (turns ? 1 : 0);
      const tone: Tone =
        inward > 1e-9 ? "hot" : inward < -1e-9 ? "cool" : "fluid";
      return { y: pitchR * Math.cos(a), front: Math.sin(a) >= 0, a, tone };
    });
    const delivering = r.flow !== 0;
    const toneA: Tone = !delivering ? "fluid" : r.flow > 0 ? "hot" : "cool",
      toneB: Tone = !delivering ? "fluid" : r.flow > 0 ? "cool" : "hot";
    const end: Vec = [66, 0];
    const shapes: Shape[] = [
      // Shaft, with a mark that goes round with it.
      rect(-96, -2.5, 96 + valve, 5, { fill: "metal" }),
      circle([-90, 2.2 * Math.cos(turned)], 1, { fill: "dark" }),
      // Cylinder block, valve plate and end cap with its two ports.
      rect(face, -barrel, valve - face, 2 * barrel, {
        fill: "dark",
        stroke: "metal",
      }),
      rect(valve, -barrel - 2, 3, 2 * barrel + 4, { fill: "metal" }),
      rect(valve + 3, -barrel - 2, 11, 2 * barrel + 4, {
        fill: "dark",
        stroke: "metal",
      }),
      rect(valve + 5, barrel + 2, 7, 44 - barrel, {
        fill: toneA,
        opacity: 0.55,
      }),
      rect(valve + 5, -46, 7, 44 - barrel, { fill: toneB, opacity: 0.55 }),
      text([valve + 16, 39], "A", toneA === "fluid" ? "muted" : toneA, 6),
      text([valve + 16, -44], "B", toneB === "fluid" ? "muted" : toneB, 6),
    ];
    // Back pistons first, so the near ones draw over them.
    for (const piston of [...pistons].sort(
      (a, b) => Number(a.front) - Number(b.front),
    )) {
      const x = plateX + piston.y * tilt;
      const opacity = piston.front ? 1 : 0.5;
      shapes.push(
        rect(x + length, piston.y - half, valve - x - length, 2 * half, {
          fill: piston.tone,
          opacity: 0.7 * opacity,
        }),
        rect(x + 2, piston.y - half, length - 2, 2 * half, {
          fill: "metal",
          stroke: "dark",
          width: 0.4,
          opacity,
        }),
        circle([x + 1.4, piston.y], 1.6, { fill: "accent", opacity }),
      );
    }
    shapes.push(
      // Neutral position and the tilted plate.
      line(
        [
          [plateX, -36],
          [plateX, 36],
        ],
        { stroke: "muted", dash: true, width: 0.5 },
      ),
      polygon(
        rotate(
          [
            [plateX - 4, -31],
            [plateX, -31],
            [plateX, 31],
            [plateX - 4, 31],
          ],
          -s.angle_rad,
          [plateX, 0],
        ),
        { fill: "accent" },
      ),
      text(
        [plateX, 41],
        (p.angle > 0 ? "+" : "") + p.angle.toFixed(1) + "°",
        "accent",
        5.5,
      ),
      text([plateX, -45], "swashplate", "muted", 4.5),
      text([-92, -9], p.speed.toFixed(0) + " rpm", "muted", 4.5, "start"),
      text(
        [(face + valve) / 2, -barrel - 9],
        "stroke " + Math.abs(r.stroke_m * 1000).toFixed(1) + " mm",
        "muted",
        4.5,
      ),
      // End view of the valve plate with its two kidney ports.
      circle(end, barrel, { fill: "dark", stroke: "metal" }),
      sector(end, pitchR - half, pitchR + half, 0.6 * Math.PI, 1.4 * Math.PI, {
        fill: toneA,
        opacity: 0.45,
      }),
      sector(end, pitchR - half, pitchR + half, -0.4 * Math.PI, 0.4 * Math.PI, {
        fill: toneB,
        opacity: 0.45,
      }),
      ...pistons.map((piston) =>
        circle(polar(pitchR, Math.PI / 2 - piston.a, end), half, {
          fill: piston.tone,
          stroke: "metal",
          width: 0.5,
        }),
      ),
      circle(end, 2.5, { fill: "metal" }),
      text([end[0] - 7, -2], "A", toneA === "fluid" ? "muted" : toneA, 6),
      text([end[0] + 7, -2], "B", toneB === "fluid" ? "muted" : toneB, 6),
      text([end[0], -barrel - 9], "valve plate, end view", "muted", 4.5),
      text(
        [-97, 51],
        !delivering
          ? p.angle === 0
            ? "neutral: no stroke, no flow"
            : "shaft at rest"
          : `port ${r.flow > 0 ? "A" : "B"} delivers ${Math.abs(r.flow * litresPerMinute).toFixed(1)} L/min`,
        delivering ? "hot" : "muted",
        6,
        "start",
      ),
    );
    if (delivering) {
      const out = r.flow > 0;
      shapes.push(
        arrow(
          [valve + 8.5, out ? barrel + 4 : 46],
          [valve + 8.5, out ? 46 : barrel + 4],
          toneA,
        ),
        arrow(
          [valve + 8.5, out ? -46 : -barrel - 4],
          [valve + 8.5, out ? -barrel - 4 : -46],
          toneB,
        ),
      );
    }
    return shapes;
  },
  checks(p) {
    const setup = swashSetup(p);
    const point = swashPoint(setup);
    // The survey's check, at fixed tilts with this rotating group.
    const forward = { ...setup, rpm: 1500, angle_rad: 12 * rad },
      mirrored = { ...forward, angle_rad: -12 * rad },
      neutral = { ...forward, angle_rad: 0 };
    const ahead = overTurn((theta) => portAFlow(forward, theta)).mean,
      behind = overTurn((theta) => portAFlow(mirrored, theta)).mean,
      idle = overTurn((theta) => Math.abs(portAFlow(neutral, theta))).high;
    const scanA = overTurn((theta) => portAFlow(setup, theta));
    const gap = overTurn((theta) =>
      Math.abs(portAFlow(setup, theta) - portBFlow(setup, theta)),
    ).high;
    const work =
      2 * Math.PI * overTurn((theta) => swashTorque(setup, theta)).mean;
    const travel = overTurn((theta) => slipperPosition(forward, theta));
    const odd = rippleScanned(9),
      below = rippleScanned(8),
      above = rippleScanned(10);
    const scanned = rippleScanned(setup.pistons);
    return [
      check(
        "Ideal displacement vanishes at neutral. Tilting the other way reverses flow with the shaft still turning forward.",
        swashDisplacement(neutral) === 0 &&
          idle === 0 &&
          ahead > 0 &&
          near(behind, -ahead, 1e-12) &&
          mirrored.rpm === forward.rpm,
        `At 1,500 rpm port A gives ${(ahead * litresPerMinute).toFixed(2)} L/min at +12°, ${(idle * litresPerMinute).toFixed(2)} at 0° and ${(behind * litresPerMinute).toFixed(2)} at −12°.`,
      ),
      check(
        "Piston flows summed over a turn equal pistons × bore area × stroke × turns per second",
        near(scanA.mean, point.flow, 1e-5, 1e-15),
        `Summed ${(scanA.mean * litresPerMinute).toFixed(4)} L/min against closed form ${(point.flow * litresPerMinute).toFixed(4)} L/min.`,
      ),
      check(
        "At +12° the plate moves each slipper through the pitch-circle diameter × tan(tilt)",
        near(travel.high - travel.low, pistonStroke(forward), 1e-5),
        `Slipper range over a turn ${((travel.high - travel.low) * 1000).toFixed(3)} mm against stroke ${(pistonStroke(forward) * 1000).toFixed(3)} mm.`,
      ),
      check(
        "What port A delivers, port B takes in at every instant",
        gap <=
          1e-12 * Math.max(Math.abs(scanA.high), Math.abs(scanA.low)) + 1e-18,
        `The two port flows never differ by more than ${(gap * litresPerMinute).toExponential(1)} L/min over a turn.`,
      ),
      check(
        "Side forces on the plate do pressure × displacement of work per turn",
        near(
          work,
          setup.pressure_Pa * Math.abs(point.displacement),
          1e-5,
          1e-9,
        ),
        `Torque integral ${work.toFixed(2)} J against ${(setup.pressure_Pa * Math.abs(point.displacement)).toFixed(2)} J, a mean of ${point.torque_Nm.toFixed(2)} N·m.`,
      ),
      check(
        "Nine pistons ripple less than eight or ten",
        odd < below && odd < above,
        `Peak to peak ${(100 * below).toFixed(2)}% with 8, ${(100 * odd).toFixed(2)}% with 9 and ${(100 * above).toFixed(2)}% with 10.`,
      ),
      check(
        "The scanned ripple for this piston count matches the sum of sines in closed form",
        near(scanned, rippleClosedForm(setup.pistons), 1e-4),
        `Scanned ${(100 * scanned).toFixed(3)}% against ${(100 * rippleClosedForm(setup.pistons)).toFixed(3)}%.`,
      ),
    ];
  },
};
