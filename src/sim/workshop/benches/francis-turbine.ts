import { rad, rpmRad } from "../../common";
import {
  arcPoints,
  arrow,
  circle,
  line,
  polar,
  text,
  tracers,
} from "../shapes";
import {
  check,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
  type Vec,
} from "../types";

// Fresh water and standard gravity. Both are assumed constants.
const rho = 1000,
  g = 9.80665;

// An assumed radial-inflow runner, not a surveyed machine. The inlet blade
// tips are radial, so entry is shock-free when the water's whirl equals
// the rim speed.
export const francisRunner = {
  inletRadius_m: 0.6,
  inletWidth_m: 0.15,
  outletRadius_m: 0.35,
  outletWidth_m: 0.25,
};
const inletArea =
    2 * Math.PI * francisRunner.inletRadius_m * francisRunner.inletWidth_m,
  outletArea =
    2 * Math.PI * francisRunner.outletRadius_m * francisRunner.outletWidth_m;

export type FrancisSetup = {
  head_m: number; // net head across the turbine
  rpm: number;
  gate_deg: number; // guide-vane angle from the tangent
  blade_deg: number; // runner outlet blade angle from the tangent
  passage: number; // loss coefficient on the guide-vane exit velocity head
  draft: number; // fraction of outlet through-flow kinetic energy recovered
};

// Velocity triangles for a given flow. Whirl is positive in the direction
// of rotation. Energies are per kilogram of water.
export function francisAtFlow(s: FrancisSetup, flow_m3s: number) {
  const omega = s.rpm * rpmRad;
  const u1 = omega * francisRunner.inletRadius_m,
    u2 = omega * francisRunner.outletRadius_m;
  const radial1 = flow_m3s / inletArea,
    radial2 = flow_m3s / outletArea;
  const whirl1 = radial1 / Math.tan(s.gate_deg * rad);
  // The water leaves along the blade, backwards relative to the runner.
  const whirl2 = u2 - radial2 / Math.tan(s.blade_deg * rad);
  const mass = rho * flow_m3s;
  const torque_Nm =
    mass *
    (francisRunner.inletRadius_m * whirl1 -
      francisRunner.outletRadius_m * whirl2);
  const absolute1 = Math.hypot(whirl1, radial1),
    absolute2 = Math.hypot(whirl2, radial2);
  const relative1 = Math.hypot(whirl1 - u1, radial1),
    relative2 = Math.hypot(whirl2 - u2, radial2);
  return {
    flow_m3s,
    mass,
    omega,
    u1,
    u2,
    radial1,
    radial2,
    whirl1,
    whirl2,
    absolute1,
    absolute2,
    relative1,
    relative2,
    torque_Nm,
    shaft_W: torque_Nm * omega,
    euler: u1 * whirl1 - u2 * whirl2,
    // Euler's equation rewritten in speeds alone: the drop in absolute
    // kinetic energy, the centrifugal term and the gain in relative speed.
    eulerFromSpeeds:
      (absolute1 ** 2 -
        absolute2 ** 2 +
        (u1 ** 2 - u2 ** 2) -
        (relative1 ** 2 - relative2 ** 2)) /
      2,
    // Loss terms, each an assumption of this model.
    shock: (whirl1 - u1) ** 2 / 2, // whirl mismatch at the radial inlet tips
    swirl: whirl2 ** 2 / 2, // outlet whirl, which a draft tube cannot recover
    draft: ((1 - s.draft) * radial2 ** 2) / 2,
    passage: (s.passage * absolute1 ** 2) / 2,
  };
}

// The flow that leaves the runner without whirl at this speed.
export const zeroWhirlFlow = (s: FrancisSetup) =>
  s.rpm *
  rpmRad *
  francisRunner.outletRadius_m *
  outletArea *
  Math.tan(s.blade_deg * rad);

// At a fixed head the flow settles where head = work + losses. Every term
// is quadratic in flow, and the work and shock terms combine so that
//   gH − (u₁² − u₂²)/2 = K·Q².
// The left side is the head left after the centrifugal field of the runner.
export function francisPoint(s: FrancisSetup) {
  const omega = s.rpm * rpmRad;
  const u1 = omega * francisRunner.inletRadius_m,
    u2 = omega * francisRunner.outletRadius_m;
  const a = 1 / (Math.tan(s.gate_deg * rad) * inletArea),
    c = 1 / (Math.tan(s.blade_deg * rad) * outletArea);
  const k =
    (a * a +
      c * c +
      (1 - s.draft) / outletArea ** 2 +
      s.passage * (a * a + 1 / inletArea ** 2)) /
    2;
  const driving = g * s.head_m - (u1 * u1 - u2 * u2) / 2;
  const flow_m3s = Math.sqrt(Math.max(0, driving) / k);
  const r = francisAtFlow(s, flow_m3s);
  const input_W = rho * g * flow_m3s * s.head_m;
  return {
    ...r,
    input_W,
    shock_W: r.mass * r.shock,
    swirl_W: r.mass * r.swirl,
    draft_W: r.mass * r.draft,
    passage_W: r.mass * r.passage,
    efficiency: input_W > 0 ? r.shaft_W / input_W : 0,
  };
}

// The guide-vane angle that passes the zero-whirl flow at this head, found
// by bisection because flow rises steadily as the gate opens.
export function zeroWhirlGate(s: FrancisSetup) {
  const target = zeroWhirlFlow(s);
  let low = 1,
    high = 89;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (francisPoint({ ...s, gate_deg: mid }).flow_m3s < target) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

const setupOf = (p: Params): FrancisSetup => ({
  head_m: p.head,
  rpm: p.speed,
  gate_deg: p.gate,
  blade_deg: p.blade,
  passage: p.passage,
  draft: p.draft / 100,
});

const gates = Array.from({ length: 41 }, (_, i) => 5 + i);
const vaneCount = 16,
  bladeCount = 13;

export const francisTurbine: Bench = {
  id: "francis-turbine",
  name: "Francis turbine",
  family: "Turbines and compressors",
  question:
    "Why does a Francis runner leave the water spinning when the guide vanes move away from their design opening?",
  summary:
    "Open and close the guide vanes at a fixed head and speed. Watch the outlet velocity triangle tip over as the flow moves past the one value that leaves the runner without whirl.",
  source: {
    label: "US DOE · Types of hydropower turbines",
    url: "https://www.energy.gov/cmei/water/types-hydropower-turbines",
  },
  limits: [
    "One streamline through an assumed runner: 1.2 m inlet diameter, 0.7 m outlet diameter, radial inlet blade tips. It is not a surveyed machine and has no hill chart behind it.",
    "The losses are assumptions: inlet whirl mismatch is lost as shock, outlet whirl is lost entirely, and the passage and draft-tube terms use the coefficients on the controls.",
    "The water is assumed to leave along the outlet blade angle at every flow. Slip, leakage, disc friction, cavitation and the part-load vortex rope are left out.",
  ],
  controls: [
    {
      title: "Operating point",
      items: [
        control("head", "Net head", 60, 20, 200, "m", 5),
        control("speed", "Runner speed", 375, 0, 600, "rpm", 5),
        control("gate", "Guide-vane angle", 20, 5, 45, "°", 1),
      ],
    },
    {
      title: "Runner",
      items: [control("blade", "Outlet blade angle", 32, 15, 50, "°", 1)],
    },
    {
      title: "Assumed losses",
      items: [
        control("passage", "Passage loss coefficient", 0.08, 0, 0.3, "", 0.01),
        control("draft", "Draft-tube recovery", 80, 0, 100, "%", 5),
      ],
    },
  ],
  solve(p) {
    const setup = setupOf(p);
    const r = francisPoint(setup);
    return {
      readings: [
        {
          label: "Outlet whirl",
          value: r.whirl2,
          unit: "m/s",
          digits: 2,
        },
        {
          label: "Hydraulic efficiency",
          value: r.efficiency * 100,
          unit: "%",
          digits: 1,
        },
        {
          label: "Shaft power",
          value: r.shaft_W / 1000,
          unit: "kW",
          digits: 0,
        },
        { label: "Flow", value: r.flow_m3s, unit: "m³/s", digits: 3 },
        {
          label: "Flow for zero outlet whirl",
          value: zeroWhirlFlow(setup),
          unit: "m³/s",
          digits: 3,
        },
        {
          label: "Guide-vane angle for zero whirl",
          value: zeroWhirlGate(setup),
          unit: "°",
          digits: 1,
        },
        {
          label: "Outlet swirl angle",
          value: Math.atan2(r.whirl2, r.radial2) / rad,
          unit: "°",
          digits: 1,
        },
        { label: "Inlet whirl", value: r.whirl1, unit: "m/s", digits: 2 },
        { label: "Inlet rim speed", value: r.u1, unit: "m/s", digits: 2 },
        { label: "Euler head", value: r.euler / g, unit: "m", digits: 2 },
        {
          label: "Shaft torque",
          value: r.torque_Nm / 1000,
          unit: "kN·m",
          digits: 2,
        },
        {
          label: "Lost as outlet whirl",
          value: r.swirl_W / 1000,
          unit: "kW",
          digits: 1,
        },
        {
          label: "Lost to inlet shock",
          value: r.shock_W / 1000,
          unit: "kW",
          digits: 1,
        },
        {
          label: "Lost in passages and draft tube",
          value: (r.passage_W + r.draft_W) / 1000,
          unit: "kW",
          digits: 1,
        },
      ],
      warning:
        r.flow_m3s === 0
          ? "No flow. The runner’s centrifugal field holds back this head."
          : p.speed === 0
            ? "Runner held still. It makes torque but no power."
            : r.shaft_W < 0
              ? "Past runaway. The water is taking power from the shaft."
              : undefined,
    };
  },
  plots(p) {
    const setup = setupOf(p);
    const target = zeroWhirlFlow(setup);
    const sweep = gates.map((x) => ({
      x,
      ...francisPoint({ ...setup, gate_deg: x }),
    }));
    const kW = (w: number) => w / 1000;
    return [
      {
        title: "Efficiency and flow against gate opening",
        axis: "Gate (°)",
        unit: "%",
        lines: [
          {
            label: "Efficiency",
            points: sweep.map((r) => ({
              x: r.x,
              y: Math.max(-100, r.efficiency * 100),
            })),
          },
          {
            label: "Flow / design flow",
            points: sweep.map((r) => ({
              x: r.x,
              y: target > 0 ? Math.min(300, (100 * r.flow_m3s) / target) : 0,
            })),
          },
        ],
        marker: { x: p.gate, label: "Now" },
      },
      {
        title: "Whirl against gate opening",
        axis: "Gate (°)",
        unit: "m/s",
        lines: [
          {
            label: "Outlet whirl",
            points: sweep.map((r) => ({ x: r.x, y: r.whirl2 })),
          },
          {
            label: "Inlet whirl − rim",
            points: sweep.map((r) => ({ x: r.x, y: r.whirl1 - r.u1 })),
          },
        ],
        marker: { x: p.gate, label: "Now" },
      },
      {
        title: "Where the head goes",
        axis: "Gate (°)",
        unit: "kW",
        lines: [
          {
            label: "Shaft",
            points: sweep.map((r) => ({ x: r.x, y: kW(r.shaft_W) })),
          },
          {
            label: "Whirl",
            points: sweep.map((r) => ({ x: r.x, y: kW(r.swirl_W) })),
          },
          {
            label: "Other",
            points: sweep.map((r) => ({
              x: r.x,
              y: kW(r.shock_W + r.passage_W + r.draft_W),
            })),
          },
        ],
        marker: { x: p.gate, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const r = francisPoint(setupOf(p));
    const hub: Vec = [-50, 2],
      rim = 27,
      eye = 15;
    // The runner turns counter-clockwise. Whole blade pitches per loop.
    const steps = Math.round((p.speed / 600) * 2 * bladeCount);
    const spin = (2 * Math.PI * phase * steps) / bladeCount;
    const gate = p.gate * rad;
    const sweepBack = Math.min(
      0.9,
      Math.max(0.15, (rim - eye) / 2 / (eye * Math.tan(p.blade * rad))),
    );
    const blade = (a: number) => {
      const from = polar(rim, a, hub),
        via = polar((rim + eye) / 2, a, hub),
        to = polar(eye, a - sweepBack, hub);
      return line(
        Array.from({ length: 7 }, (_, i): Vec => {
          const t = i / 6,
            k = 1 - t;
          return [
            k * k * from[0] + 2 * k * t * via[0] + t * t * to[0],
            k * k * from[1] + 2 * k * t * via[1] + t * t * to[1],
          ];
        }),
        { stroke: "accent", width: 1.3 },
      );
    };
    // Spiral casing: the section shrinks along the flow.
    const casing = Array.from({ length: 49 }, (_, i): Vec => {
      const t = i / 48;
      return polar(47 - 8 * t, -Math.PI / 2 + 2 * Math.PI * t, hub);
    });
    // A streamline from the casing through a vane gap into the eye.
    const streamline = (start: number) =>
      Array.from({ length: 15 }, (_, i): Vec => {
        const t = i / 14;
        return polar(
          41 - (41 - eye + 4) * t,
          start + 2.2 * t * (1 - t / 3),
          hub,
        );
      });
    const flowing = r.flow_m3s > 0;
    const shapes: Shape[] = [
      line([[-100, hub[1] - 47], ...casing], { stroke: "metal", width: 1.4 }),
      line(
        [
          [-100, hub[1] - 39],
          [hub[0], hub[1] - 39],
        ],
        { stroke: "metal", width: 1.4 },
      ),
      // Guide vanes pivot about their middles.
      ...Array.from({ length: vaneCount }, (_, i) => {
        const a = (2 * Math.PI * (i + 0.5)) / vaneCount;
        const at = polar(33.5, a, hub);
        // Counter-clockwise tangent, turned inwards by the gate angle.
        const along = a + Math.PI / 2 + gate;
        return line([polar(-4.2, along, at), polar(4.2, along, at)], {
          stroke: "metal",
          width: 1.6,
        });
      }),
      circle(hub, rim, { stroke: "dark", width: 0.8 }),
      ...Array.from({ length: bladeCount }, (_, i) =>
        blade(spin + (2 * Math.PI * i) / bladeCount),
      ),
      circle(hub, eye, { fill: "dark", stroke: "metal", width: 0.8 }),
    ];
    if (flowing)
      for (const start of [-1.2, 0.9, 3])
        shapes.push(
          line(streamline(start), {
            stroke: "fluid",
            width: 1.6,
            opacity: 0.3,
          }),
          ...tracers(
            streamline(start),
            4,
            phase * Math.max(1, Math.round(r.flow_m3s)),
            "fluid",
            1.1,
          ),
        );
    // Whirl left in the draft tube, seen down the axis.
    const swirl = Math.max(-1, Math.min(r.whirl2 / (r.u2 || 1), 1));
    if (Math.abs(swirl) > 0.02) {
      const end = 0.4 + 4.6 * Math.abs(swirl);
      const points = arcPoints(hub, 11, 0.4, end * Math.sign(swirl) + 0.4, 20);
      shapes.push(
        line(points.slice(0, -1), { stroke: "force", width: 1.3 }),
        arrow(points.at(-3)!, points.at(-1)!, "force"),
      );
    } else shapes.push(circle(hub, 1.6, { fill: "good" }));
    shapes.push(
      text(
        [-98, -56],
        p.gate +
          "° gate · " +
          p.speed.toFixed(0) +
          " rpm · " +
          r.flow_m3s.toFixed(2) +
          " m³/s",
        "metal",
        4.5,
        "start",
      ),
    );

    // Velocity triangles. Whirl runs to the right, through-flow downwards.
    const largest = Math.max(
      r.u1,
      Math.abs(r.whirl1),
      Math.abs(r.whirl2),
      r.radial1 * 2.2,
      r.radial2 * 2.2,
      1e-9,
    );
    const scale = 62 / largest;
    const triangle = (
      at: Vec,
      name: string,
      u: number,
      whirl: number,
      through: number,
    ) => {
      const tipU: Vec = [at[0] + u * scale, at[1]];
      const tipV: Vec = [at[0] + whirl * scale, at[1] - through * scale];
      return [
        text([at[0], at[1] + 4], name, "muted", 4.5, "start"),
        arrow(at, tipU, "accent"),
        arrow(at, tipV, "fluid"),
        arrow(tipU, tipV, "force"),
      ];
    };
    shapes.push(
      ...triangle([20, 40], "runner inlet", r.u1, r.whirl1, r.radial1),
      ...triangle([20, -8], "runner outlet", r.u2, r.whirl2, r.radial2),
      text(
        [20, -38],
        "outlet whirl " + r.whirl2.toFixed(2) + " m/s",
        "fluid",
        4.5,
        "start",
      ),
      text([20, -50], "rim speed", "accent", 4, "start"),
      text([47, -50], "water", "fluid", 4, "start"),
      text([64, -50], "relative", "force", 4, "start"),
      text(
        [98, 53],
        "η " +
          (r.efficiency * 100).toFixed(1) +
          " % · " +
          (r.shaft_W / 1000).toFixed(0) +
          " kW",
        "fluid",
        6,
        "end",
      ),
    );
    return shapes;
  },
  checks(p) {
    const setup = setupOf(p);
    const r = francisPoint(setup);
    // The design-point claims need a turning runner, so a stalled bench
    // evaluates them at 375 rpm.
    const turning = { ...setup, rpm: setup.rpm > 0 ? setup.rpm : 375 };
    const target = zeroWhirlFlow(turning);
    const design = francisAtFlow(turning, target);
    const under = francisAtFlow(turning, 0.8 * target),
      over = francisAtFlow(turning, 1.2 * target);
    // Scan flows for the least outlet whirl instead of trusting the formula.
    let quietest = 0,
      least = Number.MAX_VALUE;
    for (let i = 0; i <= 2000; i++) {
      const flow = (target * i) / 1000;
      const whirl = Math.abs(francisAtFlow(turning, flow).whirl2);
      if (whirl < least) [quietest, least] = [flow, whirl];
    }
    const momentum_W = r.shaft_W,
      speeds_W = r.mass * r.eulerFromSpeeds;
    const ledger = r.shaft_W + r.shock_W + r.swirl_W + r.draft_W + r.passage_W;
    // A gate angle that also matches the inlet: tan α = radial speed / rim speed.
    const matched = francisAtFlow(
      {
        ...turning,
        gate_deg: Math.atan2(target / inletArea, design.u1) / rad,
      },
      target,
    );
    const still = francisPoint({ ...setup, rpm: 0 });
    const kW = (w: number) => (w / 1000).toFixed(2);
    return [
      check(
        "Euler work equals the drop in angular momentum flux times angular speed; at the design point the outlet whirl is zero",
        near(momentum_W, speeds_W, 1e-9, 1e-6) &&
          near(quietest, target, 1e-9) &&
          Math.abs(design.whirl2) < 1e-9 &&
          near(design.absolute2, design.radial2, 1e-12),
        `Angular momentum route ${kW(momentum_W)} kW, velocity-triangle route ${kW(speeds_W)} kW. At ${turning.rpm} rpm a scan finds the least outlet whirl at ${quietest.toFixed(3)} m³/s, where it is ${design.whirl2.toFixed(3)} m/s.`,
      ),
      check(
        "The head supplied equals shaft work plus shock, outlet whirl, draft-tube and passage losses",
        near(r.input_W, ledger, 1e-9, 1e-6),
        `${kW(r.input_W)} kW in. ${kW(r.shaft_W)} + ${kW(r.shock_W)} + ${kW(r.swirl_W)} + ${kW(r.draft_W)} + ${kW(r.passage_W)} = ${kW(ledger)} kW.`,
      ),
      check(
        "Below the design flow the water leaves whirling with the runner, above it against the runner",
        under.whirl2 > 0 && over.whirl2 < 0,
        `Outlet whirl ${under.whirl2.toFixed(2)} m/s at 80% of the zero-whirl flow and ${over.whirl2.toFixed(2)} m/s at 120%.`,
      ),
      check(
        "With shock-free entry and whirl-free exit each kilogram does u₁² of work",
        near(matched.euler, design.u1 ** 2, 1e-9) &&
          matched.shock < 1e-9 &&
          matched.swirl < 1e-9,
        `Euler work ${matched.euler.toFixed(2)} J/kg against u₁² = ${(design.u1 ** 2).toFixed(2)} J/kg.`,
      ),
      check(
        "A runner held still makes torque but no power",
        still.shaft_W === 0 && still.torque_Nm > 0,
        `${(still.torque_Nm / 1000).toFixed(2)} kN·m and ${still.shaft_W.toFixed(0)} W at 0 rpm.`,
      ),
    ];
  },
};

export { setupOf as francisSetup, bladeCount, vaneCount };
