import { evaluate } from "../../bench";
import { defaults, getMachine } from "../../catalog";
import { rad, rpmRad } from "../../common";
import { motor } from "../../electric";
import { arcPoints, circle, line, polar, polygon, rect, text } from "../shapes";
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

// The generator is a round-rotor synchronous machine behind its
// synchronous reactance, tied to an infinite bus. The roadmap also allows
// the existing induction machine at negative slip. A synchronous machine is
// used here because only it has a phase to match before the breaker closes.
// Every constant below is assumed. None is taken from a nameplate.
export const grid = {
  line_V: 6600, // line-to-line RMS
  hz: 50,
  pairs: 1, // a two-pole rotor turns at 3,000 rpm on a 50 Hz grid
};
export const phase_V = grid.line_V / Math.sqrt(3);
export const syncRpm = (60 * grid.hz) / grid.pairs;
export const reactance_ohm = 30; // synchronous reactance per phase, assumed
export const armature_ohm = 0.35; // per phase, assumed
const windage = 0.08; // N·m·s. Friction and windage torque is windage·ω.
const core_W = 9000; // iron and exciter loss when the open-circuit EMF equals grid voltage
const mechanical = 0.97; // the steam solver's turbine mechanical efficiency

export const friction_W = (w: number) => windage * w * w;
// Iron loss follows flux squared, and flux follows the field current.
export const excitation_W = (ratio: number) => core_W * ratio * ratio;

// Phasors per phase with the grid voltage as reference. E leads V by the
// rotor angle. Current flows from the machine into the grid.
export function terminal(
  ratio: number,
  angle: number,
  Ra = armature_ohm,
  Xs = reactance_ohm,
) {
  const E = ratio * phase_V;
  const dr = E * Math.cos(angle) - phase_V,
    di = E * Math.sin(angle),
    z2 = Ra * Ra + Xs * Xs;
  // I = (E∠δ − V) / (Ra + jXs)
  const ir = (dr * Ra + di * Xs) / z2,
    ii = (di * Ra - dr * Xs) / z2;
  const current_A = Math.hypot(ir, ii);
  return {
    current_A,
    export_W: 3 * phase_V * ir, // Re(V·I*)
    reactive_var: -3 * phase_V * ii, // Im(V·I*)
    airgap_W: 3 * E * (Math.cos(angle) * ir + Math.sin(angle) * ii),
    copper_W: 3 * current_A * current_A * Ra,
  };
}

// Air-gap power is 3[E² cos θ − E·V cos(δ + θ)] / |Z| with Z = |Z|∠θ.
// It peaks where δ + θ = 180°.
export function pullOut(ratio: number, Ra = armature_ohm, Xs = reactance_ohm) {
  const E = ratio * phase_V,
    z = Math.hypot(Ra, Xs),
    theta = Math.atan2(Xs, Ra);
  return {
    angle: Math.PI - theta,
    airgap_W: (3 * (E * E * Math.cos(theta) + E * phase_V)) / z,
  };
}

// The stable rotor angle that converts a given air-gap power, or null when
// the machine cannot hold it.
export function powerAngle(
  ratio: number,
  airgap_W: number,
  Ra = armature_ohm,
  Xs = reactance_ohm,
) {
  const E = ratio * phase_V,
    z = Math.hypot(Ra, Xs),
    theta = Math.atan2(Xs, Ra);
  if (!(E > 0) || airgap_W > pullOut(ratio, Ra, Xs).airgap_W) return null;
  const c = (E * E * Math.cos(theta) - (airgap_W * z) / 3) / (E * phase_V);
  return Math.acos(Math.max(-1, Math.min(1, c))) - theta;
}

// Voltage across one open breaker pole when the machine EMF sits at a
// phase angle to the grid.
export const breakerGap_V = (ratio: number, angle: number) =>
  Math.hypot(
    ratio * phase_V * Math.cos(angle) - phase_V,
    ratio * phase_V * Math.sin(angle),
  );

export function generatorPoint(ratio: number, shaft_W: number, rpm = syncRpm) {
  const w = rpm * rpmRad;
  const friction = friction_W(w),
    core = excitation_W(ratio);
  const airgap_W = shaft_W - friction - core;
  const limit = pullOut(ratio);
  const angle = powerAngle(ratio, airgap_W);
  const inStep = angle !== null;
  // Out of step the rotor slips poles and protection opens the breaker.
  // Nothing is exported and the surplus accelerates the shaft.
  const t = inStep
    ? terminal(ratio, angle)
    : { current_A: 0, export_W: 0, reactive_var: 0, airgap_W: 0, copper_W: 0 };
  return {
    ...t,
    inStep,
    angle: inStep ? angle : limit.angle,
    friction_W: friction,
    core_W: core,
    losses_W: friction + core + t.copper_W,
    surplus_W: inStep ? 0 : airgap_W,
    limit_W: terminal(ratio, limit.angle).export_W,
    limitAngle: limit.angle,
  };
}

const turbineMachine = getMachine("steam-turbine");
const turbineBase = defaults(turbineMachine);
export const rotorInertia = turbineBase.inertia; // kg·m², the preset's value

// The existing steam turbine preset at a given steam flow and shaft speed.
export function turbineShaft(flow_kg_s: number, back_kPa: number, rpm: number) {
  const r = evaluate(
    turbineMachine,
    { ...turbineBase, steamFlow: flow_kg_s, backP: back_kPa },
    rpm,
  );
  return {
    torque_Nm: r.torque,
    shaft_W: r.power,
    boiler_W: r.steam!.boiler,
    indicated_W: r.steam!.indicated,
  };
}

// The existing induction preset either side of its synchronous speed.
const inductionMachine = getMachine("induction");
export function inductionAt(rpm: number) {
  const base = defaults(inductionMachine);
  const r = motor(inductionMachine, base, rpm, base.ambient);
  return { input_W: r.input, torque_Nm: r.torque, slip: r.field!.slip };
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

const state = remember((p: Params) => {
  const open = p.breaker === 1;
  const ratio = p.excite / 100;
  const rpm = syncRpm + (open ? p.offset : 0);
  const w = rpm * rpmRad;
  const full = turbineShaft(p.flow, p.backP, rpm);
  const closing = p.angle * rad;
  const slip_Hz = (grid.pairs * (rpm - syncRpm)) / 60;
  if (!open)
    return {
      open,
      ratio,
      rpm,
      closing,
      slip_Hz,
      flow: p.flow,
      turbine: full,
      point: generatorPoint(ratio, full.shaft_W, rpm),
    };
  // With the breaker open the governor throttles steam until the turbine
  // only covers friction, windage and core loss at the set speed.
  const idle_W = friction_W(w) + excitation_W(ratio);
  const flow = full.shaft_W > 0 ? (p.flow * idle_W) / full.shaft_W : 0;
  const held = turbineShaft(flow, p.backP, rpm);
  return {
    open,
    ratio,
    rpm,
    closing,
    slip_Hz,
    flow,
    turbine: held,
    point: {
      ...generatorPoint(ratio, held.shaft_W, rpm),
      // No stator current flows through an open breaker.
      ...{ current_A: 0, export_W: 0, reactive_var: 0, copper_W: 0 },
      angle: closing,
      inStep: true,
      surplus_W: 0,
      losses_W: idle_W,
    },
  };
});

const flows = Array.from({ length: 49 }, (_, i) => i / 30);
const angles = Array.from({ length: 181 }, (_, i) => -180 + 2 * i);
const curves = remember((p: Params) => {
  const ratio = p.excite / 100;
  return flows.map((x) => {
    const shaft_W = turbineShaft(x, p.backP, syncRpm).shaft_W;
    return { x, shaft_W, ...generatorPoint(ratio, shaft_W) };
  });
});

const kW = (watts: number) => watts / 1000;
const degrees = (angle: number) => angle / rad;
const fixed = (v: number, digits = 0) => v.toFixed(digits);

export const turbineGenerator: Bench = {
  id: "turbine-generator",
  name: "Turbine and generator",
  family: "Power systems",
  question:
    "How much of a steam turbine’s shaft power reaches the grid, and what must match before the generator breaker may close?",
  summary:
    "Open the breaker and bring speed, phase and voltage into line on the synchroscope. Close it, then add steam and watch the rotor angle grow until the field can no longer hold it.",
  source: {
    label: "MIT OpenCourseWare 6.685 · Electric Machines course notes",
    url: "https://ocw.mit.edu/courses/6-685-electric-machines-fall-2013/pages/course-notes/",
  },
  related: "steam-turbine",
  limits: [
    "The generator is an assumed round-rotor synchronous machine behind a constant reactance on an infinite 6.6 kV, 50 Hz bus. Its reactance, resistance and loss constants are assumed, not taken from a nameplate.",
    "Only steady states are solved. The swing of the rotor after closing, damper windings, saturation and the governor’s dynamics are left out.",
    "The closing jolt uses the steady synchronous reactance. A real machine’s smaller subtransient reactance makes the first surge several times larger.",
    "Past pull-out the bench reports a tripped breaker and the surplus shaft power. It does not follow the overspeed that follows.",
    "The induction machine appears only in a check, at its own preset size. It is not scaled to this turbine.",
  ],
  controls: [
    {
      title: "Turbine",
      items: [
        control("flow", "Steam flow", 1, 0.1, 1.6, "kg/s", 0.05),
        control("backP", "Condenser pressure", 12, 6, 40, "kPa"),
      ],
    },
    {
      title: "Generator",
      items: [
        choice("breaker", "Breaker", ["Closed on the grid", "Open"]),
        control("excite", "Field excitation", 100, 50, 200, "% of grid V", 5),
      ],
    },
    {
      title: "Before closing",
      items: [
        control("offset", "Speed above the grid", 6, -60, 60, "rpm"),
        control("angle", "Phase at closing", 20, -180, 180, "°", 5),
      ],
    },
  ],
  solve(p) {
    const s = state(p);
    const { point, turbine } = s;
    if (s.open) {
      const jolt = terminal(s.ratio, s.closing);
      const w = s.rpm * rpmRad,
        ws = syncRpm * rpmRad;
      const ready =
        Math.abs(s.slip_Hz) <= 0.1 &&
        Math.abs(p.angle) <= 10 &&
        Math.abs(s.ratio - 1) <= 0.05;
      return {
        readings: [
          { label: "Terminal export", value: 0, unit: "kW", digits: 0 },
          { label: "Shaft speed", value: s.rpm, unit: "rpm", digits: 0 },
          {
            label: "Speed mismatch",
            value: s.rpm - syncRpm,
            unit: "rpm",
            digits: 0,
          },
          {
            label: "Slip frequency",
            value: s.slip_Hz,
            unit: "Hz",
            digits: 3,
          },
          {
            label: "Phase drift",
            value: 360 * s.slip_Hz,
            unit: "°/s",
            digits: 1,
          },
          {
            label: "Phase mismatch at closing",
            value: p.angle,
            unit: "°",
            digits: 0,
          },
          {
            label: "Voltage mismatch",
            value: 100 * (s.ratio - 1),
            unit: "%",
            digits: 0,
          },
          {
            label: "Voltage across each breaker pole",
            value: breakerGap_V(s.ratio, s.closing) / 1000,
            unit: "kV",
            digits: 3,
          },
          {
            label: "Power jolt if closed now",
            value: kW(jolt.airgap_W),
            unit: "kW",
            digits: 0,
          },
          {
            label: "Current surge if closed now",
            value: jolt.current_A,
            unit: "A",
            digits: 1,
          },
          {
            label: "Kinetic energy to remove",
            value: (0.5 * rotorInertia * (w * w - ws * ws)) / 1000,
            unit: "kJ",
            digits: 1,
          },
          {
            label: "No-load loss carried by steam",
            value: kW(turbine.shaft_W),
            unit: "kW",
            digits: 2,
          },
          {
            label: "Steam to hold this speed",
            value: s.flow * 1000,
            unit: "g/s",
            digits: 1,
          },
        ],
        warning: ready
          ? undefined
          : "Outside the assumed closing window of 0.1 Hz, 10° and 5% voltage",
      };
    }
    const apparent = Math.hypot(point.export_W, point.reactive_var);
    return {
      readings: [
        {
          label: "Terminal export",
          value: kW(point.export_W),
          unit: "kW",
          digits: 1,
        },
        {
          label: "Turbine shaft power",
          value: kW(turbine.shaft_W),
          unit: "kW",
          digits: 1,
        },
        {
          label: "Generator losses",
          value: kW(point.losses_W),
          unit: "kW",
          digits: 2,
        },
        {
          label: "Armature copper loss",
          value: kW(point.copper_W),
          unit: "kW",
          digits: 2,
        },
        {
          label: "Friction and windage",
          value: kW(point.friction_W),
          unit: "kW",
          digits: 2,
        },
        {
          label: "Core and exciter loss",
          value: kW(point.core_W),
          unit: "kW",
          digits: 2,
        },
        {
          label: "Generator efficiency",
          value:
            turbine.shaft_W > 0 ? (100 * point.export_W) / turbine.shaft_W : 0,
          unit: "%",
          digits: 2,
        },
        {
          label: "Rotor power angle",
          value: degrees(point.angle),
          unit: "°",
          digits: 1,
        },
        {
          label: "Pull-out export",
          value: kW(point.limit_W),
          unit: "kW",
          digits: 0,
        },
        {
          label: "Stator current",
          value: point.current_A,
          unit: "A",
          digits: 1,
        },
        {
          label: "Reactive power to the grid",
          value: point.reactive_var / 1000,
          unit: "kvar",
          digits: 0,
        },
        {
          label: "Power factor",
          value: apparent > 0 ? Math.abs(point.export_W) / apparent : 0,
          unit: "",
          digits: 3,
        },
        {
          label: "Surplus accelerating the rotor",
          value: kW(point.surplus_W),
          unit: "kW",
          digits: 1,
        },
        {
          label: "Boiler heat reaching the grid",
          value:
            turbine.boiler_W > 0
              ? (100 * point.export_W) / turbine.boiler_W
              : 0,
          unit: "%",
          digits: 2,
        },
      ],
      warning: !point.inStep
        ? "Out of step: shaft power exceeds what this field can hold, so the breaker trips"
        : point.export_W < 0
          ? "Motoring: the grid is driving the turbine"
          : undefined,
    };
  },
  plots(p) {
    const s = state(p);
    const sweep = curves(p);
    const converted = s.open
      ? 0
      : s.turbine.shaft_W - s.point.friction_W - s.point.core_W;
    return [
      {
        title: "Power against rotor angle",
        axis: "Angle (°)",
        unit: "kW",
        lines: [
          {
            label: "Export",
            points: angles.map((x) => ({
              x,
              y: kW(terminal(s.ratio, x * rad).export_W),
            })),
          },
          {
            label: "Air gap",
            points: angles.map((x) => ({
              x,
              y: kW(terminal(s.ratio, x * rad).airgap_W),
            })),
          },
          {
            label: "Net shaft",
            points: angles.map((x) => ({ x, y: kW(converted) })),
          },
        ],
        marker: {
          x: degrees(s.point.angle),
          label: s.open ? "Phase at closing" : "Operating point",
        },
      },
      {
        title: "Export against steam flow, breaker closed",
        axis: "Flow (kg/s)",
        unit: "kW",
        lines: [
          {
            label: "Shaft",
            points: sweep.map((r) => ({ x: r.x, y: kW(r.shaft_W) })),
          },
          {
            label: "Export",
            points: sweep.map((r) => ({ x: r.x, y: kW(r.export_W) })),
          },
          {
            label: "Losses",
            points: sweep.map((r) => ({ x: r.x, y: kW(r.losses_W) })),
          },
        ],
        marker: { x: p.flow, label: "Steam flow" },
      },
      {
        title: "Voltage across the open breaker",
        axis: "Phase mismatch (°)",
        unit: "kV",
        lines: [
          {
            label: "This excitation",
            points: angles.map((x) => ({
              x,
              y: breakerGap_V(s.ratio, x * rad) / 1000,
            })),
          },
          {
            label: "Matched",
            points: angles.map((x) => ({
              x,
              y: breakerGap_V(1, x * rad) / 1000,
            })),
          },
        ],
        marker: { x: p.angle, label: "Phase at closing" },
      },
    ];
  },
  draw(p, phase) {
    const s = state(p);
    const { point } = s;
    const tripped = !s.open && !point.inStep;
    const live = !s.open && point.inStep;
    const turns = 3; // drawn shaft turns per loop
    // The rotor drifts past the grid once per loop for every 6 rpm of
    // mismatch, which is 0.1 Hz on a two-pole machine.
    const drift = s.open
      ? Math.sign(p.offset) * Math.ceil(Math.abs(p.offset) / 6)
      : 0;
    const gridAngle = Math.PI / 2 + 2 * Math.PI * turns * phase;
    const lead = point.angle + 2 * Math.PI * drift * phase;
    const rotorAngle = gridAngle + lead;
    const hub: Vec = [14, -8],
      dial: Vec = [70, 30];
    const scroll = (phase * turns * 2) % 1;
    const shapes: Shape[] = [
      // Turbine casing widens toward the exhaust.
      polygon(
        [
          [-90, 0],
          [-52, 10],
          [-52, -26],
          [-90, -16],
        ],
        { fill: "dark", stroke: "metal" },
      ),
      // Steam inlet and exhaust to the condenser.
      line(
        [
          [-96, 22],
          [-96, -8],
          [-90, -8],
        ],
        { stroke: "hot", width: 2.4 },
      ),
      line(
        [
          [-58, -26],
          [-58, -40],
        ],
        { stroke: "cool", width: 4 },
      ),
      rect(-74, -52, 32, 12, { fill: "cool", opacity: 0.3, stroke: "metal" }),
      text([-58, -48], "condenser", "muted", 4),
      // Shaft and coupling.
      rect(-52, -10, 42, 4, { fill: "metal" }),
      rect(-34, -12, 5, 8, { fill: "dark", stroke: "metal" }),
      // Stator.
      circle(hub, 25, { fill: "dark", stroke: "metal", width: 1.6 }),
      circle(hub, 17, { stroke: "muted", width: 0.6 }),
    ];
    // Moving blades scroll across four rows while the shaft turns.
    for (let row = 0; row < 4; row++) {
      const x = -84 + row * 9,
        half = 7 + ((x + 90) * 10) / 38;
      for (let k = -4; k < 4; k++) {
        const y = -8 + (k + scroll) * 5;
        if (Math.abs(y + 8) < half - 1.5)
          shapes.push(
            line(
              [
                [x - 1.2, y - 1.6],
                [x + 1.2, y + 1.6],
              ],
              { stroke: "accent", width: 1.1 },
            ),
          );
      }
    }
    // Grid field on the stator, present only when the breaker is closed.
    if (live)
      for (const a of [gridAngle, gridAngle + Math.PI])
        shapes.push(
          line(arcPoints(hub, 21, a - 0.5, a + 0.5, 8), {
            stroke: "field",
            width: 3,
          }),
        );
    // Two-pole rotor. Its axis leads the grid field by the power angle.
    shapes.push(
      polygon(
        [
          polar(15, rotorAngle - 0.3, hub),
          polar(15, rotorAngle + 0.3, hub),
          polar(15, rotorAngle + Math.PI - 0.3, hub),
          polar(15, rotorAngle + Math.PI + 0.3, hub),
        ],
        { fill: "accent" },
      ),
      circle(polar(11, rotorAngle, hub), 1.6, { fill: "dark" }),
      circle(hub, 2.5, { fill: "metal" }),
      // Breaker and bus.
      line(
        [
          [39, -8],
          [52, -8],
        ],
        { stroke: "metal", width: 1.6 },
      ),
      line(
        s.open || tripped
          ? [
              [52, -8],
              [62, -1],
            ]
          : [
              [52, -8],
              [64, -8],
            ],
        { stroke: s.open || tripped ? "hot" : "good", width: 1.8 },
      ),
      circle([52, -8], 1.3, { fill: "metal" }),
      circle([64, -8], 1.3, { fill: "metal" }),
      line(
        [
          [64, -8],
          [84, -8],
        ],
        { stroke: "metal", width: 1.6 },
      ),
      ...[-16, -8, 0].map((y) =>
        line(
          [
            [84, y - 3],
            [84, y + 3],
          ],
          { stroke: "field", width: 2.2 },
        ),
      ),
      line(
        [
          [84, -19],
          [84, 3],
        ],
        { stroke: "field", width: 0.8 },
      ),
      text(
        [58, -19],
        s.open ? "open" : tripped ? "tripped" : "closed",
        "muted",
        4,
      ),
      text([86, -26], "6.6 kV 50 Hz", "field", 4, "end"),
      // Synchroscope: the grid phasor points up, the machine EMF is drawn
      // against it.
      circle(dial, 15, { fill: "dark", stroke: "metal" }),
      line([polar(15, Math.PI / 2, dial), polar(12, Math.PI / 2, dial)], {
        stroke: "field",
        width: 1.4,
      }),
      line([dial, polar(11, Math.PI / 2, dial)], { stroke: "field", width: 1 }),
      line(
        [dial, polar(Math.min(13, 11 * s.ratio), Math.PI / 2 + lead, dial)],
        { stroke: "accent", width: 1.6 },
      ),
      circle(dial, 1.2, { fill: "metal" }),
      text(
        [dial[0], dial[1] + 19],
        s.open ? "phase mismatch" : "rotor angle",
        "muted",
        4,
      ),
      text(
        [dial[0], dial[1] - 23],
        s.open
          ? `closes at ${fixed(p.angle)}°, drifts ${fixed(360 * s.slip_Hz)}°/s`
          : fixed(degrees(point.angle), 1) + "° ahead",
        "accent",
        4.5,
      ),
      text(
        [-71, 16],
        `${fixed(s.flow, s.open ? 3 : 2)} kg/s steam`,
        "hot",
        4.5,
      ),
      text([-71, -34], fixed(s.rpm) + " rpm", "accent", 4.5, "end"),
      text(
        [-31, 5],
        fixed(kW(s.turbine.shaft_W), s.open ? 1 : 0) + " kW shaft",
        "force",
        4.5,
      ),
      text(
        [14, -42],
        fixed(kW(point.losses_W), 1) + " kW lost as heat",
        "hot",
        4.5,
      ),
      text(
        [-10, 50],
        s.open
          ? "Breaker open: nothing exported"
          : tripped
            ? "Out of step: breaker tripped"
            : fixed(kW(point.export_W)) + " kW to the grid",
        s.open || tripped ? "hot" : "good",
        6,
      ),
    );
    // Power flows along the bus only when the breaker is closed.
    if (live) {
      const dots = Math.max(1, Math.round(Math.abs(kW(point.export_W)) / 200));
      const direction = point.export_W >= 0 ? 1 : -1;
      for (let k = 0; k < 4; k++) {
        const u = ((((k + direction * phase * dots) / 4) % 1) + 1) % 1;
        shapes.push(circle([40 + 43 * u, -8], 1.2, { fill: "force" }));
      }
    }
    return shapes;
  },
  checks(p) {
    const s = state(p);
    const { point, turbine } = s;
    const below = inductionAt(1440),
      level = inductionAt(1500),
      above = inductionAt(1560);
    const balance = turbine.shaft_W - point.losses_W - point.surplus_W;
    // A lossless stator has the textbook sine curve.
    const probe = point.angle === 0 ? 30 * rad : point.angle;
    const ideal = terminal(s.ratio, probe, 0).export_W;
    const sine =
      (3 * s.ratio * phase_V * phase_V * Math.sin(probe)) / reactance_ohm;
    let peak = 0,
      peakAngle = 0;
    for (let i = 0; i <= 3600; i++) {
      const a = (i * Math.PI) / 3600,
        y = terminal(s.ratio, a).airgap_W;
      if (y > peak) [peak, peakAngle] = [y, a];
    }
    const limit = pullOut(s.ratio);
    const gap = breakerGap_V(1, s.closing),
      chord = 2 * phase_V * Math.abs(Math.sin(s.closing / 2));
    const results = [
      check(
        "Terminal export equals shaft power minus generator losses",
        near(point.export_W, balance, 1e-9, 1e-6),
        `Phasor export ${fixed(kW(point.export_W), 3)} kW against ${fixed(kW(turbine.shaft_W), 3)} − ${fixed(kW(point.losses_W), 3)}${point.surplus_W ? " − " + fixed(kW(point.surplus_W), 3) + " surplus" : ""} = ${fixed(kW(balance), 3)} kW.`,
      ),
      check(
        "With the existing induction model the machine exports only above synchronous speed (negative slip)",
        below.input_W > 0 &&
          Math.abs(level.input_W) < 1e-6 &&
          above.input_W < 0 &&
          above.slip < 0 &&
          above.torque_Nm < 0,
        `Induction preset at 1,440, 1,500 and 1,560 rpm takes ${fixed(below.input_W)}, ${fixed(level.input_W)} and ${fixed(above.input_W)} W from the grid. Slip is ${fixed(100 * above.slip)}% when it exports.`,
      ),
      check(
        "Without armature resistance the export follows 3·E·V·sin δ / X",
        near(ideal, sine, 1e-9, 1e-6),
        `${fixed(kW(ideal), 3)} kW from phasors and ${fixed(kW(sine), 3)} kW from the sine law at ${fixed(degrees(probe), 1)}°.`,
      ),
      check(
        "Pull-out sits where the rotor angle plus the impedance angle reaches 180°",
        near(peak, limit.airgap_W, 1e-6) &&
          Math.abs(peakAngle - limit.angle) < 2e-3,
        `Scanned peak ${fixed(kW(peak), 2)} kW at ${fixed(degrees(peakAngle), 2)}°. Closed form ${fixed(kW(limit.airgap_W), 2)} kW at ${fixed(degrees(limit.angle), 2)}°.`,
      ),
      check(
        "With matched voltages the breaker sees 2·V·sin(φ/2)",
        near(gap, chord, 1e-9, 1e-6),
        `${fixed(gap, 1)} V from phasors and ${fixed(chord, 1)} V from the chord at ${fixed(p.angle)}°.`,
      ),
      check(
        "Turbine shaft power is 97% of the steam enthalpy drop",
        near(turbine.shaft_W, mechanical * turbine.indicated_W, 1e-9, 1e-6),
        `${fixed(kW(turbine.shaft_W), 3)} kW from torque × speed and ${fixed(kW(mechanical * turbine.indicated_W), 3)} kW from flow × Δh × 0.97.`,
      ),
    ];
    if (s.open)
      results.push(
        check(
          "With the breaker open the throttled turbine carries only the no-load loss",
          near(turbine.shaft_W, point.friction_W + point.core_W, 1e-9, 1e-6),
          `Turbine ${fixed(kW(turbine.shaft_W), 3)} kW at ${fixed(s.flow * 1000, 2)} g/s against ${fixed(kW(point.friction_W + point.core_W), 3)} kW of friction and core loss.`,
        ),
      );
    return results;
  },
};

export { state as generatorState };
