import { evaluate } from "../../bench";
import { defaults, getMachine } from "../../catalog";
import { clamp, rpmRad } from "../../common";
import { arrow, circle, line, polar, rect, text } from "../shapes";
import {
  check,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
  type Vec,
} from "../types";

// Assumed vehicle and electrical constants. None describes a real car.
export const car = {
  wheel_m: 0.3,
  gear: 6, // motor turns per wheel turn, ideal and lossless
  rolling: 0.01, // rolling resistance coefficient
  dragArea_m2: 0.65, // drag coefficient × frontal area
  air_kg_m3: 1.2,
  g: 9.80665,
  inverter: 0.97, // each way
  ocv_V: 400, // constant open-circuit voltage, equal to the preset's DC bus
  startCharge: 0.6,
};

const machine = getMachine("pmsm");
const base = defaults(machine);
const detail = (r: ReturnType<typeof evaluate>, name: string) =>
  r.details.find((d) => d[0] === name)![1];

// The standard preset exposes motoring in its controls. The same current
// controller accepts signed commands here and enforces both limits.
export function pmAt(command_pct: number, rpm: number) {
  const r = evaluate(machine, { ...base, throttle: command_pct }, rpm);
  const drive = r.field!.drive!;
  const w = rpm * rpmRad;
  return {
    command_pct: (100 * drive.iq_A) / drive.limit_A,
    torque_Nm: r.torque,
    input_W: r.input,
    // Itemised from the reported current rather than from the input.
    copper_W: 1.5 * r.current ** 2 * detail(r, "Resistance"),
    drag_W: detail(r, "Mechanical loss"),
    shaft_W: r.torque * w,
    phase_V: drive.phase_V,
    limit_V: drive.limit_V,
    blocked: drive.unavailable,
  };
}
export type MotorPoint = ReturnType<typeof pmAt>;

// Torque per percent of command where neither drag nor the voltage limit
// act. The solver's torque is linear in command with a speed-only drag.
const torquePerPercent = pmAt(100, 0).torque_Nm / 100;

// The nearest shaft torque the motor can deliver at this speed.
export function pmDeliver(request_Nm: number, rpm: number): MotorPoint {
  const idle = pmAt(0, rpm);
  const command = clamp(
    (request_Nm - idle.torque_Nm) / torquePerPercent,
    -100,
    100,
  );
  if (request_Nm >= 0) return command > 0 ? pmAt(command, rpm) : idle;
  // Braking. Bearing and windage drag alone may already exceed the request.
  if (command >= 0) return idle;
  const point = pmAt(command, rpm);
  // At a crawl the winding loss exceeds the recovered power. Braking
  // electrically would then drain the battery, so the motor coasts.
  return point.input_W < 0 ? point : idle;
}

// Battery current for a terminal power, positive on discharge:
// (OCV − I·R)·I = P.
export function batteryCurrent(terminal_W: number, R: number, ocv = car.ocv_V) {
  if (!(R > 0)) return terminal_W / ocv;
  return (
    (ocv - Math.sqrt(Math.max(0, ocv * ocv - 4 * R * terminal_W))) / (2 * R)
  );
}

export const roadLoad_N = (mass_kg: number, v: number) =>
  v > 0
    ? car.rolling * mass_kg * car.g +
      0.5 * car.air_kg_m3 * car.dragArea_m2 * v * v
    : 0;

export type Cycle = {
  mass_kg: number;
  cruise_m_s: number;
  accel_m_s2: number;
  decel_m_s2: number;
  hold_s: number;
  share: number; // fraction of the braking force asked of the motor
  resistance_ohm: number;
  capacity_Wh: number;
};

const motorRpm = (v: number) => ((v / car.wheel_m) * car.gear) / rpmRad;
const toShaft = car.wheel_m / car.gear; // wheel force to motor torque
const rest = pmAt(0, 0);

// Accelerate, cruise and brake to rest. Forces are evaluated at the mean
// speed of each step, which makes force × distance equal the change in
// kinetic energy exactly.
export function driveCycle(c: Cycle, resolution = 600) {
  const nominal =
    c.cruise_m_s / c.accel_m_s2 + c.hold_s + c.cruise_m_s / c.decel_m_s2;
  const dt0 = nominal / resolution;
  const sum = {
    drawn_J: 0, // chemical energy leaving the cells
    returned_J: 0, // chemical energy put back
    charge_C: 0, // net charge taken from the cells
    wheel_J: 0, // net work at the wheels from the motor
    road_J: 0,
    friction_J: 0,
    copper_J: 0,
    drag_J: 0,
    inverter_J: 0,
    battery_J: 0,
    distance_m: 0,
    kinetic_J: 0, // at the moment braking starts
    brakingReturn_J: 0,
    peak_W: 0,
  };
  const trace = [
    { t: 0, v: 0, battery_W: 0, friction_W: 0, charge: car.startCharge },
  ];
  let t = 0,
    v = 0,
    held = 0,
    limited = false,
    phase: "accelerate" | "cruise" | "brake" = "accelerate";
  let brakeStart = 0;
  for (let n = 0; n < 40 * resolution; n++) {
    if (phase === "accelerate" && v >= c.cruise_m_s)
      phase = c.hold_s > 0 ? "cruise" : "brake";
    if (phase === "cruise" && held >= c.hold_s - 1e-9) phase = "brake";
    if (phase === "brake" && !sum.kinetic_J) {
      sum.kinetic_J = 0.5 * c.mass_kg * v * v;
      brakeStart = t;
    }
    if (phase === "brake" && v <= 0) break;
    const want =
      phase === "accelerate"
        ? c.accel_m_s2
        : phase === "brake"
          ? -c.decel_m_s2
          : 0;
    let dt = phase === "cruise" ? Math.min(dt0, c.hold_s - held) : dt0;
    let a = want,
      mean = v,
      point = rest,
      friction_N = 0,
      road_N = 0;
    // Settle the step's mean speed, which shifts when the motor cannot
    // meet the request.
    for (let pass = 0; pass < 8; pass++) {
      if (phase === "accelerate" && a > 0)
        dt = Math.min(dt0, (c.cruise_m_s - v) / a);
      if (phase === "brake" && a < 0) dt = Math.min(dt0, v / -a);
      mean = v + (a * dt) / 2;
      road_N = roadLoad_N(c.mass_kg, mean);
      const rpm = motorRpm(mean);
      if (phase === "brake") {
        const braking_N = Math.max(0, c.mass_kg * c.decel_m_s2 - road_N);
        const request = -c.share * braking_N * toShaft;
        point = request < 0 ? pmDeliver(request, rpm) : pmAt(0, rpm);
        friction_N = Math.max(0, braking_N + point.torque_Nm / toShaft);
      } else {
        point = pmDeliver((c.mass_kg * want + road_N) * toShaft, rpm);
        friction_N = 0;
      }
      const next =
        (point.torque_Nm / toShaft - road_N - friction_N) / c.mass_kg;
      const settled = Math.abs(next - a) < 1e-12;
      a = next;
      if (settled) break;
    }
    if (phase === "accelerate" && a < want - 1e-9) limited = true;
    if (phase === "accelerate" && !(a > 1e-6)) {
      // The motor cannot reach the cruise speed. Cruise from here.
      limited = true;
      phase = c.hold_s > 0 ? "cruise" : "brake";
      continue;
    }
    const dc_W =
      point.input_W >= 0
        ? point.input_W / car.inverter
        : point.input_W * car.inverter;
    const amps = batteryCurrent(dc_W, c.resistance_ohm);
    const chemical_W = car.ocv_V * amps;
    if (chemical_W >= 0) sum.drawn_J += chemical_W * dt;
    else {
      sum.returned_J -= chemical_W * dt;
      if (phase === "brake") sum.brakingReturn_J -= chemical_W * dt;
    }
    sum.charge_C += amps * dt;
    sum.wheel_J += point.shaft_W * dt;
    sum.road_J += road_N * mean * dt;
    sum.friction_J += friction_N * mean * dt;
    sum.copper_J += point.copper_W * dt;
    sum.drag_J += point.drag_W * dt;
    sum.inverter_J += (dc_W - point.input_W) * dt;
    sum.battery_J += amps * amps * c.resistance_ohm * dt;
    sum.distance_m += mean * dt;
    sum.peak_W = Math.max(sum.peak_W, Math.abs(dc_W));
    t += dt;
    v = v + a * dt;
    if (phase === "accelerate" && c.cruise_m_s - v < 1e-12) v = c.cruise_m_s;
    if (v < 1e-12) v = 0;
    if (phase === "cruise") held += dt;
    trace.push({
      t,
      v,
      battery_W: dc_W,
      friction_W: friction_N * mean,
      charge:
        car.startCharge - (sum.charge_C * car.ocv_V) / (c.capacity_Wh * 3600),
    });
  }
  return {
    ...sum,
    trace,
    limited,
    brakeStart,
    duration_s: t,
    endSpeed: v,
    endCharge: trace.at(-1)!.charge,
    net_J: sum.drawn_J - sum.returned_J,
  };
}
export type Run = ReturnType<typeof driveCycle>;

// Linear interpolation of a trace at a time.
function sample(run: Run, t: number) {
  const rows = run.trace;
  let a = 0,
    b = rows.length - 1;
  while (b - a > 1) {
    const mid = (a + b) >> 1;
    if (rows[mid].t <= t) a = mid;
    else b = mid;
  }
  const l = rows[a],
    r = rows[b];
  const u = r.t > l.t ? clamp((t - l.t) / (r.t - l.t)) : 0;
  const mix = (k: "v" | "battery_W" | "friction_W" | "charge") =>
    l[k] + u * (r[k] - l[k]);
  return {
    v: mix("v"),
    // Power is constant over a step and stored at its end.
    battery_W: t <= 0 ? 0 : r.battery_W,
    friction_W: t <= 0 ? 0 : r.friction_W,
    charge: mix("charge"),
  };
}

function remember<T>(build: (p: Params) => T) {
  let key = "",
    value: T;
  return (p: Params) => {
    const next = JSON.stringify(p);
    if (next !== key) {
      value = build(p);
      key = next;
    }
    return value;
  };
}

const cycleOf = (p: Params): Cycle => ({
  mass_kg: p.mass,
  cruise_m_s: p.cruise / 3.6,
  accel_m_s2: p.accel,
  decel_m_s2: p.brake,
  hold_s: p.hold,
  share: p.regen / 100,
  resistance_ohm: p.res,
  capacity_Wh: p.capacity * 1000,
});

const state = remember((p: Params) => {
  const cycle = cycleOf(p);
  return {
    cycle,
    regen: driveCycle(cycle),
    friction: driveCycle({ ...cycle, share: 0 }),
  };
});

const shares = Array.from({ length: 41 }, (_, i) => i * 2.5);
const sweep = remember((p: Params) =>
  shares.map((x) => ({
    x,
    ...driveCycle({ ...cycleOf(p), share: x / 100 }, 150),
  })),
);

// A gentle cycle the motor can follow exactly, for the kinematic check.
let gentleRun: Run | undefined;
const gentle: Cycle = {
  mass_kg: 1400,
  cruise_m_s: 12,
  accel_m_s2: 1,
  decel_m_s2: 1.5,
  hold_s: 10,
  share: 1,
  resistance_ohm: 0.15,
  capacity_Wh: 1500,
};

const Wh = (joules: number) => joules / 3600;
const fixed = (v: number, digits = 0) => v.toFixed(digits);

export const hybridAssistRegen: Bench = {
  id: "hybrid-assist-regen",
  name: "Electric assist and regeneration",
  family: "Power systems",
  question:
    "How much of a stop’s kinetic energy can the motor put back in the battery, and where does the rest go?",
  summary:
    "Drive one accelerate, cruise and brake cycle. Move the regenerative share from 0 to 100% and compare the battery energy with friction braking. Then raise the battery resistance.",
  source: {
    label:
      "US DOE Alternative Fuels Data Center · How hybrid electric cars work",
    url: "https://afdc.energy.gov/vehicles/how-do-hybrid-electric-cars-work",
  },
  related: "pmsm",
  limits: [
    "The vehicle, gear ratio, road load, 97% inverter efficiency and constant 400 V open-circuit voltage are assumed. No engine is modelled, so the motor carries the whole cycle.",
    "Regeneration asks the PM motor for negative current. Its controller limits current and phase voltage. At very low speed the motor coasts if electrical braking would draw battery power.",
    "The motor’s voltage limit uses the fixed 400 V bus even while the battery terminal voltage sags or rises.",
    "Battery charge acceptance, temperature, tyre grip, brake blending between axles and winding heating are left out.",
  ],
  controls: [
    {
      title: "Drive cycle",
      items: [
        control("cruise", "Cruise speed", 60, 30, 90, "km/h", 5),
        control("accel", "Acceleration", 1.2, 0.5, 2.5, "m/s²", 0.1),
        control("hold", "Cruise time", 20, 0, 60, "s"),
        control("brake", "Braking rate", 2, 0.5, 4, "m/s²", 0.1),
      ],
    },
    {
      title: "Braking",
      items: [control("regen", "Regenerative share", 100, 0, 100, "%", 5)],
    },
    {
      title: "Vehicle and battery",
      items: [
        control("mass", "Vehicle mass", 1400, 900, 2200, "kg", 50),
        control("res", "Battery resistance", 0.15, 0.02, 0.5, "Ω", 0.01),
        control("capacity", "Battery capacity", 1.5, 0.5, 5, "kWh", 0.1),
      ],
    },
  ],
  solve(p) {
    const { regen, friction } = state(p);
    return {
      readings: [
        {
          label: "Battery energy used with regeneration",
          value: Wh(regen.net_J),
          unit: "Wh",
          digits: 1,
        },
        {
          label: "Battery energy used with friction brakes",
          value: Wh(friction.net_J),
          unit: "Wh",
          digits: 1,
        },
        {
          label: "Saved by regeneration",
          value:
            friction.net_J > 0 ? 100 * (1 - regen.net_J / friction.net_J) : 0,
          unit: "%",
          digits: 1,
        },
        {
          label: "Kinetic energy when braking starts",
          value: Wh(regen.kinetic_J),
          unit: "Wh",
          digits: 1,
        },
        {
          label: "Returned to the battery",
          value: Wh(regen.brakingReturn_J),
          unit: "Wh",
          digits: 1,
        },
        {
          label: "Share of kinetic energy returned",
          value:
            regen.kinetic_J > 0
              ? (100 * regen.brakingReturn_J) / regen.kinetic_J
              : 0,
          unit: "%",
          digits: 1,
        },
        {
          label: "Friction brake heat",
          value: Wh(regen.friction_J),
          unit: "Wh",
          digits: 1,
        },
        {
          label: "Rolling and air resistance",
          value: Wh(regen.road_J),
          unit: "Wh",
          digits: 1,
        },
        {
          label: "Motor winding loss",
          value: Wh(regen.copper_J),
          unit: "Wh",
          digits: 2,
        },
        {
          label: "Motor drag loss",
          value: Wh(regen.drag_J),
          unit: "Wh",
          digits: 2,
        },
        {
          label: "Inverter loss",
          value: Wh(regen.inverter_J),
          unit: "Wh",
          digits: 2,
        },
        {
          label: "Battery resistive loss",
          value: Wh(regen.battery_J),
          unit: "Wh",
          digits: 2,
        },
        {
          label: "State of charge at the end",
          value: 100 * regen.endCharge,
          unit: "%",
          digits: 2,
        },
        {
          label: "Peak battery terminal power",
          value: regen.peak_W / 1000,
          unit: "kW",
          digits: 1,
        },
      ],
      warning: regen.limited
        ? "Motor limited: the car accelerates more slowly than requested"
        : undefined,
    };
  },
  plots(p) {
    const { regen, friction } = state(p);
    const span = Math.max(regen.duration_s, friction.duration_s);
    const times = Array.from({ length: 121 }, (_, i) => (span * i) / 120);
    const rows = sweep(p);
    return [
      {
        title: "Battery terminal power",
        axis: "Time (s)",
        unit: "kW",
        lines: [
          {
            label: "Regen",
            points: times.map((x) => ({
              x,
              y: sample(regen, x).battery_W / 1000,
            })),
          },
          {
            label: "Friction",
            points: times.map((x) => ({
              x,
              y: sample(friction, x).battery_W / 1000,
            })),
          },
        ],
        marker: { x: regen.brakeStart, label: "Braking starts" },
      },
      {
        title: "State of charge",
        axis: "Time (s)",
        unit: "%",
        lines: [
          {
            label: "Regen",
            points: times.map((x) => ({
              x,
              y: 100 * sample(regen, x).charge,
            })),
          },
          {
            label: "Friction",
            points: times.map((x) => ({
              x,
              y: 100 * sample(friction, x).charge,
            })),
          },
        ],
        marker: { x: regen.brakeStart, label: "Braking starts" },
      },
      {
        title: "Cycle energy against regenerative share",
        axis: "Share (%)",
        unit: "Wh",
        lines: [
          {
            label: "Battery",
            points: rows.map((r) => ({ x: r.x, y: Wh(r.net_J) })),
          },
          {
            label: "Returned",
            points: rows.map((r) => ({ x: r.x, y: Wh(r.brakingReturn_J) })),
          },
          {
            label: "Brakes",
            points: rows.map((r) => ({ x: r.x, y: Wh(r.friction_J) })),
          },
        ],
        marker: { x: p.regen, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const { regen } = state(p);
    const t = phase * regen.duration_s;
    const now = sample(regen, t);
    const travelled = regen.trace.reduce(
      (s, row, i, rows) =>
        row.t <= t && i
          ? s + ((row.v + rows[i - 1].v) / 2) * (row.t - rows[i - 1].t)
          : s,
      0,
    );
    const progress = regen.distance_m > 0 ? travelled / regen.distance_m : 0;
    const road = -40;
    const wheels: Vec[] = [
      [-46, road + 7],
      [-4, road + 7],
    ];
    const spin = -2 * Math.PI * 6 * progress;
    const scroll = (progress * 12) % 1;
    const power = now.battery_W / 1000;
    const braking = t >= regen.brakeStart && now.v > 0;
    // Speed profile strip across the top.
    const strip = (time: number, speed: number): Vec => [
      -88 + (176 * time) / regen.duration_s,
      30 + (20 * speed) / Math.max(1, p.cruise / 3.6),
    ];
    const shapes: Shape[] = [
      line(
        [
          [-88, 30],
          [88, 30],
        ],
        { stroke: "muted", width: 0.5 },
      ),
      line(
        regen.trace
          .filter((_, i) => i % 4 === 0 || i === regen.trace.length - 1)
          .map((row) => strip(row.t, row.v)),
        { stroke: "metal", width: 1.2 },
      ),
      line(
        [strip(regen.brakeStart, 0), strip(regen.brakeStart, p.cruise / 3.6)],
        { stroke: "muted", dash: true, width: 0.6 },
      ),
      circle(strip(t, now.v), 1.8, { fill: "accent" }),
      text([-88, 54], "speed over the cycle", "muted", 4, "start"),
      text(
        [strip(regen.brakeStart, 0)[0] + 2, 24],
        "braking",
        "muted",
        4,
        "start",
      ),
      // Road with marks that scroll a whole number of gaps per loop.
      line(
        [
          [-100, road],
          [100, road],
        ],
        { stroke: "metal", width: 1 },
      ),
      ...Array.from({ length: 9 }, (_, i) => {
        const x = 100 - ((i + scroll) * 200) / 8;
        return line(
          [
            [x, road - 4],
            [x + 8, road - 4],
          ],
          { stroke: "muted", width: 1 },
        );
      }),
      // Body, battery under the floor and motor on the front axle.
      line(
        [
          [-62, road + 9],
          [-62, road + 20],
          [-44, road + 22],
          [-34, road + 32],
          [-10, road + 32],
          [2, road + 22],
          [12, road + 20],
          [12, road + 9],
          [-62, road + 9],
        ],
        { stroke: "metal", width: 1.4 },
      ),
      rect(-38, road + 10, 26, 8, { fill: "dark", stroke: "metal" }),
      rect(-38, road + 10, 26 * clamp(now.charge), 8, {
        fill: now.battery_W < 0 ? "good" : "fluid",
        opacity: 0.8,
      }),
      ...wheels.flatMap((at, i): Shape[] => [
        circle(at, 7, {
          fill: "dark",
          stroke: braking && now.friction_W > 1 ? "hot" : "metal",
          width: braking && now.friction_W > 1 ? 2.2 : 1.4,
        }),
        line([polar(6, spin, at), polar(6, spin + Math.PI, at)], {
          stroke: "metal",
          width: 0.8,
        }),
        ...(i === 1 ? [circle(at, 3.2, { fill: "accent" })] : []),
      ]),
      text(
        [-25, road + 36],
        fixed(100 * now.charge, 1) + "% charge",
        "fluid",
        4.5,
      ),
      text([22, road + 26], fixed(now.v * 3.6) + " km/h", "accent", 6, "start"),
      text(
        [22, road + 17],
        power >= 0
          ? "battery gives " + fixed(power, 1) + " kW"
          : "battery takes " + fixed(-power, 1) + " kW",
        power < 0 ? "good" : "force",
        4.5,
        "start",
      ),
      text(
        [22, road + 9],
        "brake discs take " + fixed(now.friction_W / 1000, 1) + " kW",
        now.friction_W > 1 ? "hot" : "muted",
        4.5,
        "start",
      ),
    ];
    // Power flows between the battery and the motor.
    if (Math.abs(power) > 0.05)
      shapes.push(
        power > 0
          ? arrow([-12, road + 14], [-6, road + 9], "force")
          : arrow([-6, road + 9], [-12, road + 14], "good"),
      );
    return shapes;
  },
  checks(p) {
    const { regen, friction, cycle } = state(p);
    const fromCharge =
      (car.startCharge - regen.endCharge) * cycle.capacity_Wh * 3600;
    const losses =
      regen.copper_J + regen.drag_J + regen.inverter_J + regen.battery_J;
    const motoring = pmAt(50, 3000),
      generating = pmAt(-50, 3000);
    const w = 3000 * rpmRad;
    // Winding loss from the peak phase current, drag from the solver's
    // viscous coefficient of 0.012 N·m·s.
    const itemised = (m: MotorPoint) =>
      m.torque_Nm * w + m.copper_W + 0.012 * w * w;
    gentleRun ??= driveCycle(gentle);
    const kinematic =
      gentle.cruise_m_s ** 2 / (2 * gentle.accel_m_s2) +
      gentle.cruise_m_s * gentle.hold_s +
      gentle.cruise_m_s ** 2 / (2 * gentle.decel_m_s2);
    return [
      check(
        "Energy drawn from the battery minus energy returned equals wheel work plus motor, inverter and battery resistive losses, and regeneration returns less than the kinetic energy removed",
        near(fromCharge, regen.wheel_J + losses, 1e-9, 1e-6) &&
          near(regen.net_J, fromCharge, 1e-9, 1e-6) &&
          regen.brakingReturn_J < regen.kinetic_J,
        `${fixed(Wh(fromCharge), 3)} Wh from the change in charge against ${fixed(Wh(regen.wheel_J), 3)} Wh at the wheels plus ${fixed(Wh(losses), 3)} Wh of losses. ${fixed(Wh(regen.brakingReturn_J), 2)} Wh returned from ${fixed(Wh(regen.kinetic_J), 2)} Wh of kinetic energy.`,
      ),
      check(
        "Net wheel work ends as road resistance and brake heat once the car is at rest",
        regen.endSpeed === 0 &&
          near(regen.wheel_J, regen.road_J + regen.friction_J, 1e-9, 1e-6),
        `${fixed(Wh(regen.wheel_J), 3)} Wh at the wheels against ${fixed(Wh(regen.road_J), 3)} Wh to the road plus ${fixed(Wh(regen.friction_J), 3)} Wh in the brakes.`,
      ),
      check(
        "The motor’s electrical power equals shaft power plus winding and drag loss, motoring and generating",
        near(motoring.input_W, itemised(motoring), 1e-9) &&
          near(generating.input_W, itemised(generating), 1e-9) &&
          generating.input_W < 0 &&
          generating.phase_V <= generating.limit_V,
        `At 3,000 rpm and ±50% command: ${fixed(motoring.input_W)} W against ${fixed(itemised(motoring))} W, and ${fixed(generating.input_W)} W against ${fixed(itemised(generating))} W.`,
      ),
      check(
        "Regeneration never costs more battery energy than friction braking",
        regen.net_J <= friction.net_J + 1e-6 && friction.returned_J === 0,
        `${fixed(Wh(regen.net_J), 2)} Wh with regeneration and ${fixed(Wh(friction.net_J), 2)} Wh without.`,
      ),
      check(
        "A cycle the motor can follow covers the distance of constant acceleration (fixed 1,400 kg test cycle)",
        !gentleRun.limited && near(gentleRun.distance_m, kinematic, 1e-9),
        `${fixed(gentleRun.distance_m, 3)} m integrated against ${fixed(kinematic, 3)} m from v²/2a + v·t + v²/2d.`,
      ),
    ];
  },
};

export { state as hybridState, sample as hybridSample };
