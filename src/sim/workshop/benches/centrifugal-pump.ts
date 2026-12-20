import { defaults, getMachine } from "../../catalog";
import { rpmRad } from "../../common";
import { motor } from "../../electric";
import { circle, line, polar, rect, text, tracers } from "../shapes";
import {
  check,
  choice,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
  type Vec,
} from "../types";

// Synthetic curves from docs/FUTURE-MACHINES.md. Flow q is in L/s and
// head in metres of water. s is the speed ratio to 1,440 rpm.
const referenceRpm = 1440,
  shutoffHead_m = 16,
  droop = 0.04, // m per (L/s)²
  rho = 1000,
  g = 9.80665,
  referenceFlow = 10; // L/s, where the efficiency control is defined

export type PumpSetup = {
  rpm: number;
  lift_m: number;
  pipe: number; // m per (L/s)²
  valve: number; // m per (L/s)², added by the throttling valve
  efficiency: number; // fraction, at 10 L/s and 1,440 rpm
  shutoff: number; // fraction of that shaft power drawn at zero flow
};

const pumpHead = (s: number, q: number) =>
  shutoffHead_m * s * s - droop * q * q;
const watts = (q: number, head_m: number) => rho * g * (q / 1000) * head_m;

// Shaft power follows the affinity laws: P = s³ · P_ref(q / s). The
// reference curve rises linearly from the shutoff power, which keeps the
// torque s² · P_ref / ω_ref finite and zero at standstill.
function referenceShaft_W(setup: PumpSetup, similarFlow: number) {
  const rated =
    watts(referenceFlow, pumpHead(1, referenceFlow)) / setup.efficiency;
  const idle = setup.shutoff * rated;
  return idle + ((rated - idle) * similarFlow) / referenceFlow;
}

export function pumpPoint(setup: PumpSetup) {
  const s = setup.rpm / referenceRpm;
  // An ideal check valve holds the column when the pump cannot lift it.
  const flow = Math.sqrt(
    Math.max(0, shutoffHead_m * s * s - setup.lift_m) /
      (droop + setup.pipe + setup.valve),
  );
  const head_m = pumpHead(s, flow);
  const similar = s > 0 ? flow / s : 0;
  const torque_Nm =
    (s * s * referenceShaft_W(setup, similar)) / (referenceRpm * rpmRad);
  const shaft_W = torque_Nm * setup.rpm * rpmRad;
  const hydraulic_W = watts(flow, head_m);
  return {
    flow,
    head_m,
    hydraulic_W,
    shaft_W,
    torque_Nm,
    lift_W: watts(flow, flow > 0 ? setup.lift_m : 0),
    pipe_W: watts(flow, setup.pipe * flow * flow),
    valve_W: watts(flow, setup.valve * flow * flow),
    efficiency: shaft_W > 0 ? hydraulic_W / shaft_W : 0,
  };
}

// The speed that delivers the same flow with the valve fully open.
export function equalDeliveryRpm(setup: PumpSetup, flow: number) {
  return (
    referenceRpm *
    Math.sqrt(
      (setup.lift_m + (droop + setup.pipe) * flow * flow) / shutoffHead_m,
    )
  );
}

const machine = getMachine("induction");
const nameplateHz = 50;
// Constant volts per hertz keeps the air-gap flux at its 50 Hz value.
function motorAt(hz: number, rpm: number) {
  const base = defaults(machine);
  return motor(
    machine,
    { ...base, freq: hz, throttle: (base.throttle * hz) / nameplateHz },
    rpm,
    base.ambient,
  );
}

// Free shaft on the stable side of breakdown: scan down from synchronous
// speed to the first balance of motor and pump torque, then bisect.
export function coupledSpeed(setup: Omit<PumpSetup, "rpm">, hz: number) {
  const sync = (60 * hz) / defaults(machine).pairs;
  const net = (rpm: number) =>
    motorAt(hz, rpm).torque - pumpPoint({ ...setup, rpm }).torque_Nm;
  let high = sync,
    low = sync;
  for (let i = 1; i <= 400; i++) {
    low = sync * (1 - i / 400);
    if (net(low) >= 0) break;
    high = low;
  }
  if (net(low) < 0) return 0; // The motor cannot carry this pump at all.
  for (let i = 0; i < 50; i++) {
    const mid = (low + high) / 2;
    if (net(mid) >= 0) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

const setupOf = (p: Params): Omit<PumpSetup, "rpm"> => ({
  lift_m: p.lift,
  pipe: p.pipe,
  valve: p.valve,
  efficiency: p.eta / 100,
  shutoff: p.shutoff / 100,
});

function state(p: Params) {
  const base = setupOf(p);
  const coupled = p.drive === 1;
  const rpm = coupled ? coupledSpeed(base, p.freq) : p.speed;
  const setup = { ...base, rpm };
  const point = pumpPoint(setup);
  const open = { ...setup, valve: 0 };
  const slowRpm = equalDeliveryRpm(setup, point.flow);
  const slow = pumpPoint({ ...open, rpm: slowRpm });
  const electric = coupled ? motorAt(p.freq, rpm) : undefined;
  return { setup, point, slowRpm, slow, electric, coupled, rpm };
}

export const centrifugalPump: Bench = {
  id: "centrifugal-pump",
  name: "Centrifugal pump",
  family: "Pumps",
  question:
    "For the same flow, how much power could you save by slowing a pump instead of partly closing a valve?",
  summary:
    "Raise the tank, close the valve or slow the impeller and watch the pump and pipe curves cross at a new point. Then let the induction motor find its own speed against the pump.",
  source: {
    label: "KSB · System characteristic curve",
    url: "https://www.ksb.com/en-global/centrifugal-pump-lexicon/article/system-characteristic-curve-1116274",
  },
  companion: "pump-calibration",
  related: "induction",
  limits: [
    "The pump and pipe curves are synthetic. Use Pump calibration to compare fitted curves with published data.",
    "Shaft power at shutoff is an assumed fraction of rated power. Real radial pumps draw roughly 30–50%.",
    "The motor comparison holds volts per hertz constant and ignores drive losses, cavitation and water hammer.",
  ],
  controls: [
    {
      title: "Drive",
      items: [
        choice("drive", "Shaft", ["Hold pump speed", "Induction motor"]),
        control("speed", "Pump speed", 1440, 0, 1800, "rpm", 10),
        control("freq", "Drive frequency", 50, 10, 60, "Hz", 0.5),
      ],
    },
    {
      title: "System",
      items: [
        control("lift", "Static lift", 4, 0, 14, "m", 0.5),
        control("valve", "Valve loss", 0, 0, 0.5, "m/(L/s)²", 0.001),
        control("pipe", "Pipe loss", 0.08, 0.02, 0.3, "m/(L/s)²", 0.01),
      ],
    },
    {
      title: "Pump",
      items: [
        control("eta", "Efficiency at 10 L/s", 70, 40, 85, "%"),
        control("shutoff", "Shaft power at shutoff", 40, 20, 70, "%"),
      ],
    },
  ],
  solve(p) {
    const { point, slowRpm, slow, electric, rpm, coupled } = state(p);
    const readings = [
      { label: "Pump speed", value: rpm, unit: "rpm", digits: 0 },
      { label: "Delivery", value: point.flow, unit: "L/s", digits: 2 },
      { label: "Pump head", value: point.head_m, unit: "m", digits: 2 },
      {
        label: "Power in the water",
        value: point.hydraulic_W,
        unit: "W",
        digits: 0,
      },
      {
        label: "Lost in the valve",
        value: point.valve_W,
        unit: "W",
        digits: 0,
      },
      { label: "Shaft power", value: point.shaft_W, unit: "W", digits: 0 },
      { label: "Shaft torque", value: point.torque_Nm, unit: "N·m", digits: 2 },
      { label: "Pump efficiency", value: point.efficiency * 100, unit: "%" },
      {
        label: "Same flow, valve open",
        value: slowRpm,
        unit: "rpm",
        digits: 0,
      },
      {
        label: "Water power at that speed",
        value: slow.hydraulic_W,
        unit: "W",
        digits: 0,
      },
      {
        label: "Shaft power at that speed",
        value: slow.shaft_W,
        unit: "W",
        digits: 0,
      },
    ];
    if (electric)
      readings.push(
        {
          label: "Motor slip",
          value: electric.field!.slip * 100,
          unit: "%",
          digits: 2,
        },
        {
          label: "Electrical input",
          value: electric.input,
          unit: "W",
          digits: 0,
        },
        {
          label: "Wire to water",
          value:
            electric.input > 0 ? (100 * point.hydraulic_W) / electric.input : 0,
          unit: "%",
        },
        {
          label: "Air-gap flux",
          value: electric.field!.flux,
          unit: "Wb",
          digits: 3,
        },
      );
    return {
      readings,
      warning:
        coupled && rpm === 0
          ? "The motor cannot start this pump"
          : point.flow === 0
            ? "No delivery. The check valve holds the column."
            : electric?.warning || undefined,
    };
  },
  plots(p) {
    const { setup, point, rpm } = state(p);
    const s = rpm / referenceRpm;
    const flows = Array.from({ length: 111 }, (_, i) => i * 0.2);
    const ceiling = Math.max(20, 1.25 * shutoffHead_m * s * s);
    const speeds = Array.from({ length: 91 }, (_, i) => i * 20);
    const sweep = speeds.map((x) => ({
      x,
      ...pumpPoint({ ...setup, rpm: x }),
    }));
    return [
      {
        title: "Pump and system curves",
        axis: "Flow (L/s)",
        unit: "m",
        lines: [
          {
            label: "Pump",
            points: flows.map((x) => ({ x, y: Math.max(0, pumpHead(s, x)) })),
          },
          {
            label: "System",
            points: flows.map((x) => ({
              x,
              y: Math.min(ceiling, p.lift + (p.pipe + p.valve) * x * x),
            })),
          },
          {
            label: "Valve open",
            points: flows.map((x) => ({
              x,
              y: Math.min(ceiling, p.lift + p.pipe * x * x),
            })),
          },
        ],
        marker: { x: point.flow, label: "Operating point" },
      },
      {
        title: "Power against pump speed",
        axis: "Pump speed (rpm)",
        unit: "W",
        lines: [
          {
            label: "Shaft",
            points: sweep.map((r) => ({ x: r.x, y: r.shaft_W })),
          },
          {
            label: "Water",
            points: sweep.map((r) => ({ x: r.x, y: r.hydraulic_W })),
          },
          {
            label: "Valve",
            points: sweep.map((r) => ({ x: r.x, y: r.valve_W })),
          },
        ],
        marker: { x: rpm, label: "Now" },
      },
      {
        title: "Motor and pump torque",
        axis: "Shaft speed (rpm)",
        unit: "N·m",
        lines: [
          {
            label: "Motor at " + p.freq + " Hz",
            points: speeds.map((x) => ({
              x,
              y: Math.max(0, motorAt(p.freq, x).torque),
            })),
          },
          {
            label: "Pump",
            points: sweep.map((r) => ({ x: r.x, y: r.torque_Nm })),
          },
        ],
        marker: { x: rpm, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const { point, rpm } = state(p);
    const top = -34 + 5.5 * p.lift; // upper tank water level
    const hub: Vec = [-52, -34];
    const turns = Math.round(rpm / 360);
    const angle = -2 * Math.PI * phase * turns;
    const route: Vec[] = [
      [-92, -46],
      [-60, -46],
      [-52, -34],
      [-52, -18],
      [20, -18],
      [20, top + 8],
      [48, top + 8],
    ];
    const shapes: Shape[] = [
      // Supply and delivery tanks.
      rect(-98, -56, 30, 20, { fill: "fluid", opacity: 0.35 }),
      line([
        [-98, -30],
        [-98, -56],
        [-68, -56],
        [-68, -30],
      ]),
      rect(44, top - 14, 46, 14, { fill: "fluid", opacity: 0.35 }),
      line([
        [44, top + 12],
        [44, top - 14],
        [90, top - 14],
        [90, top + 12],
      ]),
      line(route, { stroke: "dark", width: 5 }),
      line(route, { stroke: "fluid", width: 2.4, opacity: 0.5 }),
      // Volute and impeller.
      circle(hub, 15, { fill: "dark", stroke: "metal", width: 1.2 }),
      ...Array.from({ length: 6 }, (_, i) => {
        const a = angle + (i * Math.PI) / 3;
        return line(
          [polar(3, a, hub), polar(8, a - 0.35, hub), polar(13, a - 0.8, hub)],
          { stroke: "accent", width: 1.6 },
        );
      }),
      circle(hub, 3, { fill: "metal" }),
      // Throttling valve: the gate drops as the loss coefficient rises.
      rect(-18, -24, 10, 12, { fill: "dark", stroke: "metal" }),
      rect(
        -15,
        -12 - 10 * Math.min(1, p.valve / 0.5),
        4,
        10 * Math.min(1, p.valve / 0.5) + 1,
        {
          fill: p.valve > 0 ? "hot" : "metal",
        },
      ),
      text([-13, -8], "valve", "muted", 4),
      // Check valve flap closes when nothing is delivered.
      line(
        point.flow > 0
          ? [
              [20, -8],
              [24, -2],
            ]
          : [
              [16, -8],
              [24, -8],
            ],
        { stroke: point.flow > 0 ? "good" : "hot", width: 1.6 },
      ),
      text([22, Math.max(5, top + 17)], "check valve", "muted", 4),
      // Static lift between the two free surfaces.
      line(
        [
          [94, -36],
          [94, top],
        ],
        { stroke: "muted", dash: true },
      ),
      text([92, top + 15], p.lift.toFixed(1) + " m lift", "muted", 4.5, "end"),
      text([-52, -56], rpm.toFixed(0) + " rpm", "accent", 5),
      text(
        [0, 50],
        point.flow.toFixed(2) + " L/s at " + point.head_m.toFixed(2) + " m",
        "fluid",
        6,
      ),
    ];
    if (point.flow > 0)
      shapes.push(
        ...tracers(route, 14, phase * Math.max(1, Math.round(point.flow / 2))),
      );
    return shapes;
  },
  checks(p) {
    const { setup, point, slow, slowRpm, electric, coupled, rpm } = state(p);
    const start = referenceRpm * Math.sqrt(p.lift / shutoffHead_m);
    const below = pumpPoint({ ...setup, rpm: start * 0.999 }).flow;
    const above = pumpPoint({ ...setup, rpm: start * 1.05 + 1 }).flow;
    const still = pumpPoint({ ...setup, rpm: 0 });
    const free = { ...setup, lift_m: 0, rpm: 700 };
    const one = pumpPoint(free),
      two = pumpPoint({ ...free, rpm: 1400 });
    const system = p.lift + (p.pipe + p.valve) * point.flow ** 2;
    const results = [
      check(
        "Delivery stops when the pump’s maximum head falls below the static lift",
        below === 0 && above > 0,
        `Shutoff head equals ${p.lift} m at ${start.toFixed(0)} rpm. Just below it the flow is ${below.toFixed(2)} L/s.`,
      ),
      check(
        "The operating point lies on both curves",
        point.flow === 0 || near(point.head_m, system, 1e-9, 1e-9),
        `Pump ${point.head_m.toFixed(3)} m and system ${system.toFixed(3)} m at ${point.flow.toFixed(3)} L/s.`,
      ),
      check(
        "Water power splits into lift, pipe loss and valve loss",
        near(
          point.hydraulic_W,
          point.lift_W + point.pipe_W + point.valve_W,
          1e-9,
          1e-6,
        ),
        `${point.hydraulic_W.toFixed(1)} W = ${point.lift_W.toFixed(1)} + ${point.pipe_W.toFixed(1)} + ${point.valve_W.toFixed(1)} W.`,
      ),
      check(
        "With no static lift, doubling speed doubles flow and multiplies shaft power by eight",
        near(two.flow, 2 * one.flow, 1e-9) &&
          near(two.shaft_W, 8 * one.shaft_W, 1e-9),
        `Flow ratio ${(two.flow / one.flow).toFixed(3)}, shaft power ratio ${(two.shaft_W / one.shaft_W).toFixed(3)}.`,
      ),
      check(
        "Opening the valve and slowing down saves exactly the valve loss in the water",
        point.flow === 0 ||
          (near(slow.flow, point.flow, 1e-9) &&
            near(
              point.hydraulic_W - slow.hydraulic_W,
              point.valve_W,
              1e-9,
              1e-6,
            )),
        `${point.hydraulic_W.toFixed(0)} W throttled against ${slow.hydraulic_W.toFixed(0)} W at ${slowRpm.toFixed(0)} rpm.`,
      ),
      check(
        "Shaft torque stays finite and vanishes at standstill",
        still.torque_Nm === 0 && Number.isFinite(point.torque_Nm),
        `${still.torque_Nm} N·m at 0 rpm and ${point.torque_Nm.toFixed(2)} N·m now.`,
      ),
    ];
    if (coupled && electric && rpm > 0)
      results.push(
        check(
          "On a free shaft the motor and pump torques balance",
          Math.abs(electric.torque - point.torque_Nm) < 1e-6,
          `Motor ${electric.torque.toFixed(3)} N·m against pump ${point.torque_Nm.toFixed(3)} N·m.`,
        ),
        check(
          "Constant volts per hertz holds the air-gap flux",
          near(
            electric.field!.flux,
            motorAt(nameplateHz, 1440).field!.flux,
            1e-9,
          ),
          `${electric.field!.flux.toFixed(4)} Wb at ${p.freq} Hz.`,
        ),
        check(
          "Electrical input exceeds shaft power, which exceeds water power",
          electric.input >= point.shaft_W && point.shaft_W >= point.hydraulic_W,
          `${electric.input.toFixed(0)} W → ${point.shaft_W.toFixed(0)} W → ${point.hydraulic_W.toFixed(0)} W.`,
        ),
      );
    return results;
  },
};

export { state as pumpState };
