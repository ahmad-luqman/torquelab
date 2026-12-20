import { rpmRad } from "../../common";
import { circle, line, rect, text, tracers } from "../shapes";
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

// Closed-circuit hydrostatic transmission. An ideal variable-displacement
// pump turns at a held speed and feeds a fixed-displacement axial-piston
// motor. Only the pressure difference between the two lines matters; the
// low side is taken as the zero of pressure.

// Assumed motor geometry, also used for the pump at full stroke.
export const unit = {
  pistons: 7,
  bore_m: 0.014,
  pitchRadius_m: 0.028,
  tilt: (18 * Math.PI) / 180, // swashplate angle
};
const pistonArea = (Math.PI * unit.bore_m ** 2) / 4;
const stroke = 2 * unit.pitchRadius_m * Math.tan(unit.tilt);
// Volume per revolution by counting strokes: pistons × area × stroke.
export const displacement_m3 = unit.pistons * pistonArea * stroke;
const perRadian = displacement_m3 / (2 * Math.PI);
// Assumed viscous drag of the motor's rotating group, N·m per rad/s.
const viscous = 0.002;

// Torque of the ideal motor at one shaft angle, from the pistons. Piston i
// sits at s = R·tan(tilt)·(1 − cos θ) along its bore. It is open to the
// high-pressure line while it moves outwards (sin θ > 0), and oil pressure
// on it turns the block with torque Δp · area · ds/dθ.
export function pistonTorque(pressure_Pa: number, angle: number) {
  let sum = 0;
  for (let i = 0; i < unit.pistons; i++) {
    const theta = angle + (2 * Math.PI * i) / unit.pistons;
    sum += Math.max(0, Math.sin(theta));
  }
  return (
    pressure_Pa * pistonArea * unit.pitchRadius_m * Math.tan(unit.tilt) * sum
  );
}

// Work over one turn and the ripple, by stepping the shaft round.
export function turnOfPistons(pressure_Pa: number, steps = 7000) {
  let work = 0,
    low = Infinity,
    high = -Infinity;
  for (let i = 0; i < steps; i++) {
    const torque = pistonTorque(pressure_Pa, (2 * Math.PI * (i + 0.5)) / steps);
    work += (torque * 2 * Math.PI) / steps;
    low = Math.min(low, torque);
    high = Math.max(high, torque);
  }
  return { work_J: work, low_Nm: low, high_Nm: high };
}

export type Transmission = {
  pump_rpm: number;
  stroke: number; // pump displacement as a fraction of the motor's, −1…1
  load_Nm: number; // passive: it resists motion either way and holds at rest
  leak: number; // motor leakage, m³/s per Pa (laminar)
  friction: number; // motor friction torque as a fraction of ideal torque
  relief_Pa: number;
  drag?: number; // viscous drag, N·m per rad/s. Defaults to the assumed value.
};

export function transmissionPoint(m: Transmission) {
  const way = Math.sign(m.stroke);
  const b = m.drag ?? viscous;
  const pumpFlow = Math.abs(m.stroke) * perRadian * m.pump_rpm * rpmRad;
  const grip = (1 - m.friction) * perRadian; // net N·m per Pa while turning
  // Turning: (1 − f)·d·Δp = T_load + b·ω and Q = d·ω + k·Δp.
  let speed =
    (pumpFlow - (m.leak * m.load_Nm) / grip) /
    (perRadian + (m.leak * b) / grip);
  let pressure = (m.load_Nm + b * speed) / grip;
  if (!(speed > 0)) {
    // Not enough flow to hold the pressure the load needs: it all leaks.
    speed = 0;
    pressure = m.leak > 0 ? Math.min(pumpFlow / m.leak, m.load_Nm / grip) : 0;
  }
  let relief = false;
  if (pressure > m.relief_Pa) {
    // The relief valve holds the pressure and passes the surplus flow.
    relief = true;
    pressure = m.relief_Pa;
    speed = b > 0 ? Math.max(0, (grip * pressure - m.load_Nm) / b) : 0;
    speed = Math.min(
      speed,
      Math.max(0, (pumpFlow - m.leak * pressure) / perRadian),
    );
  }
  const swept = perRadian * speed,
    leakFlow = m.leak * pressure;
  const reliefFlow = Math.max(0, pumpFlow - swept - leakFlow);
  const ideal_Nm = perRadian * pressure;
  const friction_Nm = speed > 0 ? m.friction * ideal_Nm + b * speed : 0;
  // At rest the motor passes on what pressure provides, up to the load.
  const shaft_Nm =
    speed > 0 ? ideal_Nm - friction_Nm : Math.min(grip * pressure, m.load_Nm);
  const hydraulic_W = pressure * (swept + leakFlow);
  const shaft_W = shaft_Nm * speed;
  const pump_Nm = pressure * Math.abs(m.stroke) * perRadian;
  const pump_W = pump_Nm * m.pump_rpm * rpmRad;
  return {
    rpm: (way * speed) / rpmRad + 0,
    ideal_rpm: m.stroke * m.pump_rpm + 0,
    pressure_Pa: way * pressure + 0, // positive when line A is the high side
    relief,
    stalled: speed === 0 && pumpFlow > 0,
    pumpFlow,
    swept,
    leakFlow,
    reliefFlow,
    ideal_Nm: way * ideal_Nm + 0,
    shaft_Nm: way * shaft_Nm + 0,
    friction_Nm,
    hydraulic_W,
    shaft_W,
    leak_W: pressure * leakFlow,
    friction_W: friction_Nm * speed,
    relief_W: pressure * reliefFlow,
    pump_Nm,
    pump_W,
    volumetric: swept + leakFlow > 0 ? swept / (swept + leakFlow) : 0,
    mechanical: speed > 0 && ideal_Nm > 0 ? shaft_Nm / ideal_Nm : 0,
    motor: hydraulic_W > 0 ? shaft_W / hydraulic_W : 0,
    overall: pump_W > 0 ? shaft_W / pump_W : 0,
  };
}

const L_min = 60000; // m³/s to L/min
const bar = 1e5;

const setupOf = (p: Params): Transmission => ({
  pump_rpm: p.input,
  stroke: p.stroke / 100,
  load_Nm: p.load,
  leak: p.leak / L_min / (100 * bar),
  friction: p.friction / 100,
  relief_Pa: p.relief * bar,
});

function state(p: Params) {
  const setup = setupOf(p);
  return { setup, point: transmissionPoint(setup) };
}

// Side view of an axial-piston unit. The block turns about a horizontal
// shaft; each piston's shoe follows the tilted plate.
function pistonUnit(
  at: Vec,
  facing: 1 | -1, // which way the plate lies from the block
  tilt: number, // tangent of the drawn plate angle
  angle: number,
): Shape[] {
  const [cx, cy] = at;
  const plate = cx + facing * 15;
  const reach = (y: number) => plate + facing * tilt * y;
  const shapes: Shape[] = [
    line(
      [
        [cx - facing * 10, cy],
        [cx + facing * 34, cy],
      ],
      { stroke: "metal", width: 3 },
    ),
    rect(cx - 10, cy - 17, 20, 34, { fill: "dark", stroke: "metal" }),
  ];
  for (let i = 0; i < unit.pistons; i++) {
    const theta = angle + (2 * Math.PI * i) / unit.pistons;
    const y = cy + 13 * Math.cos(theta);
    shapes.push(
      line(
        [
          [cx - facing * 4, y],
          [reach(y - cy) - facing * 1.2, y],
        ],
        {
          stroke: "accent",
          width: 3,
          opacity: Math.sin(theta) >= 0 ? 1 : 0.4,
        },
      ),
    );
  }
  shapes.push(
    line(
      [
        [reach(-20), cy - 20],
        [reach(20), cy + 20],
      ],
      { stroke: "metal", width: 2.4 },
    ),
  );
  return shapes;
}

export const hydraulicMotor: Bench = {
  id: "hydraulic-motor",
  name: "Hydraulic motor on a hydrostatic drive",
  family: "Motors and drives",
  question:
    "If pump stroke sets the speed of a hydraulic motor and the load sets its pressure, where do leakage and friction each take their share?",
  summary:
    "Sweep the pump stroke through neutral into reverse at a held input speed and watch the motor follow. Then raise the load: pressure climbs, leakage steals speed, friction steals torque, and at last the relief valve opens.",
  source: {
    label: "MathWorks · Fixed-Displacement Motor (IL)",
    url: "https://www.mathworks.com/help/hydro/ref/fixeddisplacementmotoril.html",
  },
  limits: [
    "The pump is ideal: no leakage, no friction and no charge circuit. Every loss shown belongs to the motor or the relief valve.",
    "Motor leakage is laminar and friction is a fixed share of ideal torque plus a small viscous term. The coefficients are assumed, not taken from a catalogue.",
    "The oil is incompressible and the lines are lossless, so there is no pressure ripple, no delay and no line drop.",
    "The load is passive: it resists motion either way and never drives the motor, so overrunning and braking are not shown.",
  ],
  controls: [
    {
      title: "Pump",
      items: [
        control("stroke", "Pump displacement", 60, -100, 100, "%"),
        control("input", "Input speed", 1500, 500, 3000, "rpm", 50),
      ],
    },
    {
      title: "Motor and load",
      items: [
        control("load", "Load torque", 40, 0, 80, "N·m"),
        control("leak", "Leakage per 100 bar", 0.6, 0, 3, "L/min", 0.05),
        control("friction", "Friction share of torque", 6, 0, 20, "%", 0.5),
      ],
    },
    {
      title: "Circuit",
      items: [
        control("relief", "Relief valve setting", 250, 100, 350, "bar", 5),
      ],
    },
  ],
  solve(p) {
    const { point } = state(p);
    return {
      readings: [
        { label: "Motor speed", value: point.rpm, unit: "rpm", digits: 0 },
        {
          label: "Speed with no leakage",
          value: point.ideal_rpm,
          unit: "rpm",
          digits: 0,
        },
        {
          label: "Pressure drop",
          value: point.pressure_Pa / bar,
          unit: "bar",
          digits: 1,
        },
        {
          label: "Ideal torque, Δp × volume",
          value: point.ideal_Nm,
          unit: "N·m",
          digits: 2,
        },
        {
          label: "Shaft torque",
          value: point.shaft_Nm,
          unit: "N·m",
          digits: 2,
        },
        { label: "Shaft power", value: point.shaft_W, unit: "W", digits: 0 },
        {
          label: "Leakage",
          value: point.leakFlow * L_min,
          unit: "L/min",
          digits: 2,
        },
        {
          label: "Volumetric efficiency",
          value: point.volumetric * 100,
          unit: "%",
        },
        {
          label: "Mechanical efficiency",
          value: point.mechanical * 100,
          unit: "%",
        },
        { label: "Motor efficiency", value: point.motor * 100, unit: "%" },
        {
          label: "Pump flow",
          value: point.pumpFlow * L_min,
          unit: "L/min",
          digits: 2,
        },
        {
          label: "Relief valve flow",
          value: point.reliefFlow * L_min,
          unit: "L/min",
          digits: 2,
        },
        {
          label: "Pump shaft torque",
          value: point.pump_Nm,
          unit: "N·m",
          digits: 2,
        },
        {
          label: "Shaft out over shaft in",
          value: point.overall * 100,
          unit: "%",
        },
      ],
      warning: point.relief
        ? "The relief valve is open. The load needs more pressure than it allows."
        : p.stroke === 0
          ? "Pump at neutral. No flow, so the motor stands still."
          : point.stalled
            ? "All the pump flow leaks away before the pressure can move the load."
            : undefined,
    };
  },
  plots(p) {
    const { setup } = state(p);
    const strokes = Array.from({ length: 81 }, (_, i) => -100 + i * 2.5);
    const sweep = strokes.map((x) => ({
      x,
      ...transmissionPoint({ ...setup, stroke: x / 100 }),
    }));
    const loads = Array.from({ length: 81 }, (_, i) => i);
    const loaded = loads.map((x) => ({
      x,
      ...transmissionPoint({ ...setup, load_Nm: x }),
    }));
    return [
      {
        title: "Motor speed against pump displacement",
        axis: "Pump displacement (%)",
        unit: "rpm",
        lines: [
          { label: "Motor", points: sweep.map((r) => ({ x: r.x, y: r.rpm })) },
          {
            label: "No leakage",
            points: sweep.map((r) => ({ x: r.x, y: r.ideal_rpm })),
          },
        ],
        marker: { x: p.stroke, label: "Now" },
      },
      {
        title: "Motor efficiency against load",
        axis: "Load torque (N·m)",
        unit: "%",
        lines: [
          {
            label: "Volumetric",
            points: loaded.map((r) => ({ x: r.x, y: 100 * r.volumetric })),
          },
          {
            label: "Mechanical",
            points: loaded.map((r) => ({ x: r.x, y: 100 * r.mechanical })),
          },
          {
            label: "Both",
            points: loaded.map((r) => ({ x: r.x, y: 100 * r.motor })),
          },
        ],
        marker: { x: p.load, label: "Now" },
      },
      {
        title: "Pressure drop against load",
        axis: "Load torque (N·m)",
        unit: "bar",
        lines: [
          {
            label: "Across the motor",
            points: loaded.map((r) => ({
              x: r.x,
              y: Math.abs(r.pressure_Pa) / bar,
            })),
          },
          {
            label: "Relief setting",
            points: loaded.map((r) => ({ x: r.x, y: p.relief })),
          },
        ],
        marker: { x: p.load, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const { point } = state(p);
    const forward = p.stroke >= 0;
    const moving = point.swept > 0;
    // The pump turns twice per loop at 1,500 rpm. The motor block advances
    // a whole number of piston pitches so the loop closes.
    const pumpSteps = Math.round((unit.pistons * 2 * p.input) / 1500);
    const motorSteps = Math.round((pumpSteps * point.rpm) / p.input);
    const turn = (steps: number) =>
      (2 * Math.PI * phase * steps) / unit.pistons + 0.4;
    const high: Tone = "hot",
      low: Tone = "cool";
    const upper: Vec[] = [
      [-50, 10],
      [-42, 10],
      [-42, 30],
      [42, 30],
      [42, 10],
      [50, 10],
    ];
    const lower = upper.map(([x, y]): Vec => [x, -y]);
    const pressed = Math.abs(point.pressure_Pa) > 0;
    const shapes: Shape[] = [
      line(upper, { stroke: "dark", width: 5 }),
      line(lower, { stroke: "dark", width: 5 }),
      line(upper, {
        stroke: pressed ? (forward ? high : low) : "muted",
        width: 2.2,
        opacity: 0.7,
      }),
      line(lower, {
        stroke: pressed ? (forward ? low : high) : "muted",
        width: 2.2,
        opacity: 0.7,
      }),
      ...pistonUnit([-60, 0], -1, 0.34 * (p.stroke / 100), turn(pumpSteps)),
      ...pistonUnit([60, 0], 1, -0.34, -turn(motorSteps)),
      // Relief valve between the lines: a ball on a seat.
      line(
        [
          [0, 30],
          [0, 9],
        ],
        { stroke: "dark", width: 4 },
      ),
      line(
        [
          [0, -9],
          [0, -30],
        ],
        { stroke: "dark", width: 4 },
      ),
      rect(-6, -9, 12, 18, { fill: "dark", stroke: "metal" }),
      circle([0, point.relief ? (forward ? -3 : 3) : forward ? 3 : -3], 3, {
        fill: point.relief ? "hot" : "metal",
      }),
      text(
        [8, -1.5],
        point.relief ? "relief open" : `relief ${p.relief} bar`,
        point.relief ? "hot" : "muted",
        4,
        "start",
      ),
    ];
    // Oil in the loop. Dots move a whole number of spacings per loop.
    const rate = Math.round((6 * point.swept) / (perRadian * 3000 * rpmRad));
    const flowSteps = moving ? Math.max(1, rate) : 0;
    if (flowSteps) {
      const out = forward ? upper : [...lower];
      const back = forward ? [...lower].reverse() : [...upper].reverse();
      shapes.push(
        ...tracers(out, 9, phase * flowSteps, "fluid", 1.2),
        ...tracers(back, 9, phase * flowSteps, "fluid", 1.2),
      );
    }
    if (point.relief && point.reliefFlow > 0) {
      const through: Vec[] = forward
        ? [
            [0, 30],
            [0, -30],
          ]
        : [
            [0, -30],
            [0, 30],
          ];
      shapes.push(...tracers(through, 4, phase * 2, "hot", 1.1));
    }
    // Leakage runs from the motor case to the drain.
    const drain: Vec[] = [
      [60, -17],
      [60, -31],
      [84, -31],
    ];
    shapes.push(line(drain, { stroke: "dark", width: 3 }));
    if (point.leakFlow > 0)
      shapes.push(...tracers(drain, 4, phase, "fluid", 0.9));
    shapes.push(
      text(
        [72, -39],
        `leak ${(point.leakFlow * L_min).toFixed(2)} L/min`,
        "fluid",
        4,
      ),
      text(
        [0, forward ? 35 : -39],
        `${(Math.abs(point.pressure_Pa) / bar).toFixed(0)} bar`,
        pressed ? high : "muted",
        5,
      ),
      text([0, forward ? -39 : 35], "low side", low, 4),
      text([-66, 50], `pump ${p.input} rpm`, "muted", 4.5),
      text([-66, 43], `stroke ${p.stroke}%`, "muted", 4.5),
      text([66, 50], `motor ${point.rpm.toFixed(0)} rpm`, "accent", 4.5),
      text(
        [66, 43],
        `${point.shaft_Nm.toFixed(1)} N·m to the load`,
        "accent",
        4.5,
      ),
      text([-76, -28], "swashplate", "muted", 4),
      text(
        [0, -54],
        point.relief
          ? "The load holds the pressure at the relief setting."
          : moving
            ? `${(100 * point.volumetric).toFixed(1)}% of the oil turns the motor and ${(100 * point.mechanical).toFixed(1)}% of its torque reaches the shaft.`
            : "No oil passes through the motor.",
        "muted",
        4,
      ),
    );
    return shapes;
  },
  checks(p) {
    const { setup, point } = state(p);
    const pressure = Math.abs(point.pressure_Pa) || 100 * bar;
    const turn = turnOfPistons(pressure);
    const counted = pressure * displacement_m3;
    const losses = point.shaft_W + point.leak_W + point.friction_W;
    const scale = Math.max(1, point.pump_W);
    const mirrored = transmissionPoint({ ...setup, stroke: -setup.stroke });
    // Loss-free reference at a light fixed load, clear of the relief valve.
    const ideal = (fraction: number) =>
      transmissionPoint({
        ...setup,
        stroke: fraction,
        load_Nm: 10,
        leak: 0,
        friction: 0,
        drag: 0,
        relief_Pa: 350 * bar,
      });
    const half = ideal(0.5),
      full = ideal(1),
      neutral = transmissionPoint({ ...setup, stroke: 0 });
    return [
      check(
        "For an ideal motor, pressure drop times volume per revolution equals shaft work per turn. Subtract leakage and friction separately.",
        near(turn.work_J, counted, 1e-6) &&
          near(point.hydraulic_W, losses, 1e-9, 1e-9 * scale),
        `At ${(pressure / bar).toFixed(1)} bar the piston torques add up to ${turn.work_J.toFixed(2)} J over a turn, and Δp × ${(displacement_m3 * 1e6).toFixed(2)} cm³ is ${counted.toFixed(2)} J. Now: ${point.hydraulic_W.toFixed(0)} W of oil power = shaft ${point.shaft_W.toFixed(0)} W + leakage ${point.leak_W.toFixed(0)} W + friction ${point.friction_W.toFixed(0)} W.`,
      ),
      check(
        "Leakage takes speed and friction takes torque: motor efficiency is the product of the two shares",
        near(point.motor, point.volumetric * point.mechanical, 1e-9, 1e-12),
        `${(100 * point.motor).toFixed(2)}% from power. ${(100 * point.volumetric).toFixed(2)}% of the flow × ${(100 * point.mechanical).toFixed(2)}% of the torque = ${(100 * point.volumetric * point.mechanical).toFixed(2)}%.`,
      ),
      check(
        "Every litre the pump delivers goes through the motor, past it or over the relief valve",
        near(
          point.pumpFlow,
          point.swept + point.leakFlow + point.reliefFlow,
          1e-9,
          1e-15,
        ) &&
          near(
            point.pump_W,
            point.hydraulic_W + point.relief_W,
            1e-9,
            1e-9 * scale,
          ),
        `${(point.pumpFlow * L_min).toFixed(3)} L/min = ${(point.swept * L_min).toFixed(3)} + ${(point.leakFlow * L_min).toFixed(3)} + ${(point.reliefFlow * L_min).toFixed(3)} L/min. Pump shaft power ${point.pump_W.toFixed(0)} W = motor ${point.hydraulic_W.toFixed(0)} W + relief ${point.relief_W.toFixed(0)} W.`,
      ),
      check(
        "Mirroring the pump displacement mirrors speed, pressure and torque",
        near(mirrored.rpm, -point.rpm, 1e-12, 1e-12) &&
          near(mirrored.pressure_Pa, -point.pressure_Pa, 1e-12, 1e-9) &&
          near(mirrored.shaft_Nm, -point.shaft_Nm, 1e-12, 1e-12),
        `${point.rpm.toFixed(1)} rpm at ${p.stroke}% and ${mirrored.rpm.toFixed(1)} rpm at ${-p.stroke}%.`,
      ),
      check(
        "With no losses the speed ratio equals the displacement ratio, through neutral",
        near(half.rpm, 0.5 * setup.pump_rpm, 1e-9) &&
          near(full.rpm, setup.pump_rpm, 1e-9) &&
          neutral.rpm === 0 &&
          neutral.pumpFlow === 0 &&
          near(full.shaft_Nm, 10, 1e-9) &&
          near(full.pump_W, full.shaft_W, 1e-9),
        `At ${setup.pump_rpm} rpm in: ${half.rpm.toFixed(1)} rpm at half displacement, ${full.rpm.toFixed(1)} rpm at full and ${neutral.rpm.toFixed(1)} rpm at neutral. Power in ${full.pump_W.toFixed(1)} W, out ${full.shaft_W.toFixed(1)} W.`,
      ),
    ];
  },
};

export { state as driveState };
