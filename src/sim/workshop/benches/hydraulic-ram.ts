import { clamp } from "../../common";
import { circle, line, polygon, rect, text, tracers } from "../shapes";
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

const rho = 1000,
  g = 9.80665;
// Assumed speed of a pressure wave in the drive pipe. It is lower than in
// open water because the pipe wall stretches, and it varies with the pipe.
export const waveSpeed = 1000; // m/s

export type RamSetup = {
  fall_m: number; // source surface above the ram
  lift_m: number; // delivery point above the ram
  efficiency: number; // delivered flow × lift over inlet flow × fall
  pipe_m: number; // drive pipe length
  bore_m: number; // drive pipe inner diameter
  loss: number; // assumed head loss of pipe and open waste valve, in velocity heads
};

// The sizing rule on the source page: delivered flow equals efficiency ×
// supply flow × fall ÷ lift, where the supply flow is everything that
// enters the drive pipe.
export const deliveredShare = (
  efficiency: number,
  fall_m: number,
  lift_m: number,
) => (efficiency * fall_m) / lift_m;

// One beat of a rigid water column, in two strokes.
//
// 1. Waste valve open. The fall accelerates the column against a loss of
//    `loss` velocity heads: L dv/dt = g H (1 − v²/v∞²), so
//    v = v∞ tanh(t/τ) with v∞ = √(2 g H / loss) and τ = L v∞ / (g H).
// 2. Waste valve shut at velocity vc. The column now pushes into the
//    delivery head and slows at g (h − H) / L until it stops.
//
// The velocity at which the valve shuts is not a free choice here. It is
// solved so that the beat has the efficiency that was set: with
// y = (vc / v∞)², efficiency = y h / ((h − H) × −ln(1 − y) + y H).
export function ramCycle(s: RamSetup) {
  const area = (Math.PI * s.bore_m ** 2) / 4;
  const terminal = Math.sqrt((2 * g * s.fall_m) / s.loss);
  const tau = (s.pipe_m * terminal) / (g * s.fall_m);
  const head = s.lift_m - s.fall_m; // what the column pushes against
  const target = (s.lift_m - s.efficiency * s.fall_m) / (s.efficiency * head);
  // −ln(1 − y) / y rises from 1 at y = 0 without bound as y nears 1.
  let low = 0,
    high = 1;
  for (let i = 0; i < 80; i++) {
    const y = (low + high) / 2;
    if (-Math.log1p(-y) / y < target) low = y;
    else high = y;
  }
  const y = (low + high) / 2;
  const closing = Math.sqrt(y) * terminal;
  const accelerate_s = tau * Math.atanh(Math.sqrt(y));
  const deliver_s = (closing * s.pipe_m) / (g * head);
  const waste_m3 =
    ((area * s.pipe_m * terminal ** 2) / (2 * g * s.fall_m)) * -Math.log1p(-y);
  const delivered_m3 = (area * s.pipe_m * closing ** 2) / (2 * g * head);
  return {
    area,
    terminal,
    tau,
    closing,
    accelerate_s,
    deliver_s,
    period_s: accelerate_s + deliver_s,
    waste_m3,
    delivered_m3,
    kinetic_J: 0.5 * rho * area * s.pipe_m * closing ** 2,
  };
}

type Cycle = ReturnType<typeof ramCycle>;

// Velocity in the drive pipe at time t into a beat.
export function columnVelocity(s: RamSetup, c: Cycle, t: number) {
  if (t <= c.accelerate_s) return c.terminal * Math.tanh(t / c.tau);
  const slowing = (g * (s.lift_m - s.fall_m)) / s.pipe_m;
  return Math.max(0, c.closing - slowing * (t - c.accelerate_s));
}

export function ramPoint(s: RamSetup) {
  const c = ramCycle(s);
  const inlet = (c.waste_m3 + c.delivered_m3) / c.period_s; // m³/s
  const delivered = c.delivered_m3 / c.period_s;
  const waste = c.waste_m3 / c.period_s;
  const pulse_Pa = rho * waveSpeed * c.closing;
  const delivery_Pa = rho * g * s.lift_m;
  return {
    cycle: c,
    inlet,
    delivered,
    waste,
    share: delivered / inlet,
    beats: 60 / c.period_s, // per minute
    useful_W: rho * g * delivered * s.lift_m,
    supply_W: rho * g * inlet * s.fall_m,
    pulse_Pa,
    delivery_Pa,
    // Even an instant closure must raise the pressure to the delivery head.
    opens: pulse_Pa >= delivery_Pa,
  };
}

const litresPerMinute = 60000;

const setupOf = (p: Params): RamSetup => ({
  fall_m: p.fall,
  lift_m: p.lift,
  efficiency: p.eta / 100,
  pipe_m: p.pipe,
  bore_m: p.bore / 1000,
  loss: p.loss,
});

// The drawing gives the short delivery stroke more room than its share of
// the beat. Returns the stage and progress through it.
function stage(beat: number) {
  if (beat < 0.6) return { name: "speeding", part: beat / 0.6 };
  if (beat < 0.85) return { name: "delivering", part: (beat - 0.6) / 0.25 };
  return { name: "resetting", part: (beat - 0.85) / 0.15 };
}

export const hydraulicRam: Bench = {
  id: "hydraulic-ram",
  name: "Hydraulic ram",
  family: "Pumps",
  question:
    "How can a stream lift some of its own water above its source with no other power?",
  summary:
    "Follow one beat: the waste valve slams shut, the pressure pulse opens the delivery valve, and a little water goes up. Then raise the lift and see where the rest of the water goes.",
  source: {
    label: "NC State Extension · Hydraulic Ram Pumps",
    url: "https://content.ces.ncsu.edu/hydraulic-ram-pumps",
  },
  limits: [
    "Efficiency is a setting, not a prediction. The bench solves for the valve-closing velocity that gives it. A real ram's efficiency depends on valve weight, stroke and tuning.",
    "The water column is rigid and the delivery head is steady, so the pressure pulse appears as a flat step. Real pulses ring at the pipe's wave speed, which is assumed to be 1,000 m/s for the opening test.",
    "The loss coefficient is assumed and stays constant. Valve travel time, recoil, the snifter valve and losses in the delivery pipe are left out.",
  ],
  controls: [
    {
      title: "Site",
      items: [
        control("fall", "Supply fall", 2, 0.5, 5, "m", 0.5),
        control("lift", "Delivery lift", 20, 6, 60, "m", 1),
        control("eta", "Efficiency", 60, 30, 85, "%", 1),
      ],
    },
    {
      title: "Ram",
      items: [
        control("pipe", "Drive pipe length", 12, 6, 40, "m", 1),
        control("bore", "Drive pipe bore", 50, 25, 100, "mm", 5),
        control("loss", "Pipe and valve loss", 10, 4, 40, "heads", 1),
      ],
    },
  ],
  solve(p) {
    const r = ramPoint(setupOf(p));
    return {
      readings: [
        {
          label: "Delivered to the tank",
          value: r.delivered * litresPerMinute,
          unit: "L/min",
          digits: 2,
        },
        {
          label: "Share of inlet flow delivered",
          value: r.share * 100,
          unit: "%",
          digits: 2,
        },
        {
          label: "Spilled at the waste valve",
          value: r.waste * litresPerMinute,
          unit: "L/min",
          digits: 1,
        },
        {
          label: "Inlet flow from the source",
          value: r.inlet * litresPerMinute,
          unit: "L/min",
          digits: 1,
        },
        { label: "Beats", value: r.beats, unit: "per min", digits: 1 },
        {
          label: "Velocity when the valve shuts",
          value: r.cycle.closing,
          unit: "m/s",
          digits: 2,
        },
        {
          label: "Delivery stroke",
          value: r.cycle.deliver_s * 1000,
          unit: "ms",
          digits: 0,
        },
        {
          label: "Pressure at the ram while delivering",
          value: r.delivery_Pa / 1000,
          unit: "kPa",
          digits: 0,
        },
        {
          label: "Pulse from an instant closure",
          value: r.pulse_Pa / 1000,
          unit: "kPa",
          digits: 0,
        },
        {
          label: "Power lifting water",
          value: r.useful_W,
          unit: "W",
          digits: 1,
        },
        {
          label: "Power given up by the supply",
          value: r.supply_W,
          unit: "W",
          digits: 1,
        },
      ],
      warning: r.opens
        ? undefined
        : "Even an instant closure at this velocity could not open the delivery valve. This efficiency is out of reach at this lift.",
    };
  },
  plots(p) {
    const setup = setupOf(p);
    const r = ramPoint(setup),
      c = r.cycle;
    const times = Array.from(
      { length: 201 },
      (_, i) => (i * c.period_s * 1000) / 200,
    );
    // Volume through each valve so far in the beat.
    const spilled = (t: number) =>
      t >= c.accelerate_s
        ? c.waste_m3
        : c.area * c.terminal * c.tau * Math.log(Math.cosh(t / c.tau));
    const lifted = (t: number) => {
      if (t <= c.accelerate_s) return 0;
      const dt = Math.min(t - c.accelerate_s, c.deliver_s);
      const v = columnVelocity(setup, c, c.accelerate_s + dt);
      return (c.area * (c.closing + v) * dt) / 2;
    };
    const lifts = Array.from({ length: 55 }, (_, i) => 6 + i);
    return [
      {
        title: "Velocity in the drive pipe over one beat",
        axis: "Time (ms)",
        unit: "m/s",
        lines: [
          {
            label: "Column",
            points: times.map((x) => ({
              x,
              y: columnVelocity(setup, c, x / 1000),
            })),
          },
          {
            label: "Terminal",
            points: times.map((x) => ({ x, y: c.terminal })),
          },
        ],
        marker: { x: c.accelerate_s * 1000, label: "Waste valve shuts" },
      },
      {
        title: "Water through each valve over one beat",
        axis: "Time (ms)",
        unit: "L",
        lines: [
          {
            label: "Spilled",
            points: times.map((x) => ({ x, y: spilled(x / 1000) * 1000 })),
          },
          {
            label: "Delivered",
            points: times.map((x) => ({ x, y: lifted(x / 1000) * 1000 })),
          },
        ],
        marker: { x: c.accelerate_s * 1000, label: "Waste valve shuts" },
      },
      {
        title: "Share of the inlet flow against lift",
        axis: "Delivery lift (m)",
        unit: "%",
        lines: [
          {
            label: "Delivered",
            points: lifts.map((x) => ({
              x,
              y: 100 * ramPoint({ ...setup, lift_m: x }).share,
            })),
          },
          {
            label: "Wasted",
            points: lifts.map((x) => ({
              x,
              y: 100 * (1 - ramPoint({ ...setup, lift_m: x }).share),
            })),
          },
        ],
        marker: { x: p.lift, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const r = ramPoint(setupOf(p));
    // One to four beats per loop, starting part-way through the first.
    const beats = clamp(Math.round(r.beats / 30), 1, 4);
    const beat = (phase * beats + 0.3) % 1;
    const now = stage(beat);
    const speeding = now.name === "speeding",
      delivering = now.name === "delivering";
    // Schematic progress of the column through the beat, from 0 to 1.
    const spilledSoFar = speeding ? now.part ** 2 : 1;
    const wide = 2.4 + p.bore / 40; // drawn bore of the drive pipe
    const surface = -22 + 8 * p.fall; // source water level
    const tank = 24 + (p.lift - 6) / 4.5; // delivery tank floor
    const base = -46,
      roof = -34; // ram body
    const drive: Vec[] = [
      [-72, surface - 11],
      [-58, surface - 11],
      [0, -40],
      [14, -40],
    ];
    const riser: Vec[] = [
      [32, -28],
      [38, -28],
      [38, -14],
      [70, -14],
      [70, tank + 6],
      [76, tank + 6],
    ];
    const spill: Vec[] = [
      [48, -33],
      [50, -29],
      [56, -28],
      [62, -30],
      [64, -36],
      [64, -58],
    ];
    const lid = delivering ? roof - 0.8 : roof - 4.5; // waste valve disc
    // Water in the air vessel rises on each delivery and drains between.
    const cushion = delivering
      ? 13 + 2 * now.part
      : 15 - (2 * ((beat + 0.15) % 1)) / 0.75;
    const shapes: Shape[] = [
      // Ground line and the fall.
      line(
        [
          [-98, base],
          [60, base],
        ],
        { stroke: "muted", dash: true, width: 0.4 },
      ),
      line(
        [
          [-92, base],
          [-92, surface],
        ],
        { stroke: "muted", dash: true, width: 0.6 },
      ),
      // Source tank.
      rect(-98, surface - 14, 28, 14, { fill: "fluid", opacity: 0.4 }),
      line([
        [-98, surface + 4],
        [-98, surface - 14],
        [-70, surface - 14],
        [-70, surface + 4],
      ]),
      // Drive pipe and ram body.
      line(drive, { stroke: "dark", width: wide + 2 }),
      line(drive, { stroke: "fluid", width: wide, opacity: 0.55 }),
      rect(10, base, 50, roof - base, { fill: "dark", stroke: "metal" }),
      rect(11, base + 1, 48, roof - base - 2, {
        fill: delivering ? "hot" : "fluid",
        opacity: delivering ? 0.75 : 0.55,
      }),
      // Air vessel above the delivery valve.
      polygon(
        [
          [16, roof],
          [16, -10],
          [20, -5],
          [28, -5],
          [32, -10],
          [32, roof],
        ],
        { fill: "dark", stroke: "metal" },
      ),
      rect(17, roof, 14, cushion, { fill: "fluid", opacity: 0.55 }),
      polygon(
        [
          [17, roof + cushion],
          [17, -10.5],
          [20.5, -6],
          [27.5, -6],
          [31, -10.5],
          [31, roof + cushion],
        ],
        { fill: "gas", opacity: 0.4 },
      ),
      // Delivery pipe, with a break because the lift is not to scale.
      line(riser, { stroke: "dark", width: 4.4 }),
      line(riser, { stroke: "fluid", width: 2.4, opacity: 0.55 }),
      rect(67, 2, 6, 3, { fill: "dark" }),
      line(
        [
          [66.5, 1],
          [73.5, 3],
        ],
        { stroke: "metal", width: 0.6 },
      ),
      line(
        [
          [66.5, 4],
          [73.5, 6],
        ],
        { stroke: "metal", width: 0.6 },
      ),
      // Delivery tank.
      rect(74, tank, 23, 10, { fill: "fluid", opacity: 0.4 }),
      line([
        [74, tank + 14],
        [74, tank],
        [97, tank],
        [97, tank + 14],
      ]),
      // Delivery valve: a flap in the roof of the body.
      line(
        delivering
          ? [
              [20, roof],
              [22, roof + 5],
            ]
          : [
              [20, roof],
              [28, roof],
            ],
        { stroke: delivering ? "good" : "hot", width: 1.6 },
      ),
      // Waste valve: an opening in the roof and a disc that rises to shut it.
      rect(44, roof - 1, 8, 2, { fill: delivering ? "dark" : "fluid" }),
      line(
        [
          [48, lid],
          [48, roof + 6],
        ],
        { stroke: "accent", width: 1 },
      ),
      line(
        [
          [43, lid],
          [53, lid],
        ],
        { stroke: "accent", width: 2 },
      ),
      text(
        [-89, (base + surface - 14) / 2 - 1],
        `fall ${p.fall.toFixed(1)} m`,
        "muted",
        4.5,
        "start",
      ),
      text(
        [66, 8],
        `lift ${p.lift.toFixed(0)} m, not to scale`,
        "muted",
        4.5,
        "end",
      ),
      line(
        [
          [24, base - 1],
          [24, roof - 1],
        ],
        { stroke: "muted", dash: true, width: 0.4 },
      ),
      text([24, base - 5.5], "delivery valve", "muted", 4.5),
      text([56, -22], "waste valve", "accent", 4.5, "start"),
      text([24, -1], "air vessel", "muted", 4.5),
      text(
        [-30, -43],
        `drive pipe ${p.pipe.toFixed(0)} m`,
        "muted",
        4.5,
        "end",
      ),
      text(
        [-97, 51],
        `${(100 * r.share).toFixed(1)}% delivered · ${(100 * (1 - r.share)).toFixed(1)}% spilled`,
        "fluid",
        6,
        "start",
      ),
      text(
        [-97, 43],
        `${(r.delivered * litresPerMinute).toFixed(1)} of ${(r.inlet * litresPerMinute).toFixed(0)} L/min at ${r.beats.toFixed(0)} beats a minute`,
        "muted",
        4.5,
        "start",
      ),
      text(
        [-18, -58],
        speeding
          ? "1 · water speeds up and spills at the waste valve"
          : delivering
            ? "2 · valve slams shut: the pulse lifts water (shown slowed)"
            : "3 · the column stops and the valves reset",
        delivering ? "hot" : "muted",
        4.5,
      ),
    ];
    // Water in the drive pipe moves in step with the beat.
    const travelled = speeding
      ? 0.8 * now.part ** 2
      : delivering
        ? 0.8 + 0.2 * (1 - (1 - now.part) ** 2)
        : 1;
    shapes.push(
      ...tracers(drive, 6, travelled * 2, delivering ? "hot" : "cool", 1.1),
      // The air vessel keeps the delivery pipe flowing between beats.
      ...tracers(riser, 5, phase * beats, "cool", 0.9),
    );
    if (speeding)
      // The spill thickens as the column gathers speed.
      shapes.push(
        line(spill, {
          stroke: "fluid",
          width: 0.4 + 1.6 * now.part,
          opacity: 0.5,
        }),
        ...tracers(spill, 7, spilledSoFar * 4, "fluid", 0.4 + 0.9 * now.part),
      );
    else
      shapes.push(
        circle([64, -52], 1.3, { fill: "fluid", opacity: 1 - now.part }),
      );
    return shapes;
  },
  checks(p) {
    const setup = setupOf(p);
    const point = ramPoint(setup),
      c = point.cycle;
    // The survey's example, with this pipe and fall.
    const example = ramPoint({
      ...setup,
      efficiency: 0.6,
      lift_m: 10 * setup.fall_m,
    });
    // Integrate the acceleration stroke by Simpson's rule.
    const n = 2000,
      dt = c.accelerate_s / n;
    let spilled = 0,
      lost_J = 0;
    for (let i = 0; i <= n; i++) {
      const weight = ((i === 0 || i === n ? 1 : i % 2 ? 4 : 2) * dt) / 3;
      const v = columnVelocity(setup, c, i * dt);
      spilled += weight * c.area * v;
      lost_J += weight * 0.5 * rho * c.area * setup.loss * v ** 3;
    }
    // And the delivery stroke, where the velocity falls in a straight line.
    const m = 200,
      step = c.deliver_s / m;
    let lifted = 0;
    for (let i = 0; i < m; i++)
      lifted +=
        c.area *
        columnVelocity(setup, c, c.accelerate_s + (i + 0.5) * step) *
        step;
    const supplied_J = rho * g * setup.fall_m * (c.waste_m3 + c.delivered_m3),
      useful_J = rho * g * setup.lift_m * c.delivered_m3;
    const raised_J = rho * g * (setup.lift_m - setup.fall_m) * lifted;
    return [
      check(
        "At 60% efficiency and a lift ten times the supply fall, 6% of inlet flow reaches the tank. Account for the rest at the waste outlet.",
        near(example.share, 0.06, 1e-9) &&
          near(example.waste / example.inlet, 0.94, 1e-9) &&
          near(example.delivered + example.waste, example.inlet, 1e-12),
        `Each beat takes in ${((example.cycle.waste_m3 + example.cycle.delivered_m3) * 1000).toFixed(3)} L, lifts ${(example.cycle.delivered_m3 * 1000).toFixed(3)} L (${(100 * example.share).toFixed(2)}%) and spills ${(example.cycle.waste_m3 * 1000).toFixed(3)} L (${((100 * example.waste) / example.inlet).toFixed(2)}%).`,
      ),
      check(
        "The delivered share from the beat matches efficiency × fall ÷ lift",
        near(
          point.share,
          deliveredShare(setup.efficiency, setup.fall_m, setup.lift_m),
          1e-9,
        ),
        `${(100 * point.share).toFixed(3)}% from the two strokes against ${(100 * deliveredShare(setup.efficiency, setup.fall_m, setup.lift_m)).toFixed(3)}% from the rule.`,
      ),
      check(
        "Velocity integrated over the first stroke equals the spilled volume in closed form",
        near(spilled, c.waste_m3, 1e-8),
        `Integral ${(spilled * 1000).toFixed(4)} L against ${(c.waste_m3 * 1000).toFixed(4)} L.`,
      ),
      check(
        "Energy given up by the supply equals energy delivered plus the loss while speeding up",
        near(supplied_J, useful_J + lost_J, 1e-8),
        `${supplied_J.toFixed(2)} J = ${useful_J.toFixed(2)} J lifted + ${lost_J.toFixed(2)} J lost, each beat.`,
      ),
      check(
        "The column's kinetic energy when the valve shuts is what raises the delivered water above the source",
        near(c.kinetic_J, raised_J, 1e-6),
        `${c.kinetic_J.toFixed(3)} J in the moving column against ${raised_J.toFixed(3)} J to lift ${(lifted * 1000).toFixed(4)} L through ${(setup.lift_m - setup.fall_m).toFixed(1)} m.`,
      ),
    ];
  },
  predict: {
    question:
      "Double the drive pipe length at the same supply fall and delivery lift. How much water reaches the tank each minute?",
    choices: [
      { id: "more", label: "More water" },
      { id: "same", label: "The same amount" },
      { id: "less", label: "Less water" },
    ],
    test: {
      label: "Double the drive pipe length",
      apply: (p) => ({ ...p, pipe: Math.min(40, 2 * p.pipe) }),
    },
    unready(p) {
      if (p.pipe > 20)
        return "Shorten the drive pipe to 20 m or less so doubling it stays within the 40 m limit.";
      if (hydraulicRam.solve(p).warning)
        return "The pressure pulse cannot open the delivery valve. Lower the lift or raise the supply fall.";
    },
    answer(before, after) {
      const read = (p: Params) => {
        const out = hydraulicRam.solve(p);
        const flow = reading(out, "Delivered to the tank"),
          beats = reading(out, "Beats");
        return { flow, beats, ml: (1000 * flow) / beats };
      };
      const a = read(before),
        b = read(after);
      const id = near(a.flow, b.flow)
        ? "same"
        : b.flow > a.flow
          ? "more"
          : "less";
      return {
        id,
        explain: [
          "The longer water column takes more time to accelerate and stop. The model keeps the loss coefficient fixed.",
          `Delivery per beat goes from ${a.ml.toFixed(1)} to ${b.ml.toFixed(1)} mL and the beat rate goes from ${a.beats.toFixed(1)} to ${b.beats.toFixed(1)} per minute.`,
          id === "same"
            ? `The changes cancel. Tank delivery stays at ${b.flow.toFixed(2)} L/min.`
            : `Tank delivery ${id === "more" ? "rises" : "falls"} from ${a.flow.toFixed(2)} to ${b.flow.toFixed(2)} L/min.`,
        ].join(" "),
      };
    },
  },
};

export { setupOf as ramSetup, stage as ramStage };
