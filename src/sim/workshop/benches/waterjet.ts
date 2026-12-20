import { rad, rpmRad } from "../../common";
import { line, polygon, rect, rotate, text, tracers } from "../shapes";
import {
  check,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
  type Vec,
} from "../types";

// A synthetic jet unit, sized like a small-craft drive of about 200 kW.
// Nothing here is a HamiltonJet figure: every constant below is assumed.
const rho = 1025, // kg/m³, sea water
  g = 9.80665,
  knot = 1852 / 3600, // m/s
  ratedRpm = 2400,
  shutoffHead_m = 50, // pump head at zero flow and rated speed
  droop = 68, // m per (m³/s)²: H = 50·s² − 68·Q²
  nozzleLoss = 0.03, // fraction of jet velocity head lost in the nozzle
  inletLoss = 0.2, // fraction of ram head lost in the intake duct
  lift_m = 0.6, // nozzle height above the waterline
  // Reverse deflector: the intercepted flow leaves as two streams 35° either
  // side of dead ahead, keeping 85% of the jet speed. The ducts are fixed to
  // the hull and do not swing with the steering nozzle.
  reverseAngle = 35 * rad,
  reverseKeep = 0.85;

export type JetSetup = {
  rpm: number;
  ship_m_s: number;
  steer_rad: number; // positive throws the jet to starboard
  deflector: number; // fraction of the jet intercepted, 0 to 1
  nozzle_m: number; // nozzle diameter
  efficiency: number; // pump hydraulic efficiency, fraction
};

export type Stream = { name: string; flow_kg_s: number; velocity: Vec };

// Flow where the pump curve meets what the duct demands:
//   H_pump = H0·s² − b·Q²
//   H_duct = (1 + ζn)·Vj²/2g + lift − (1 − ζi)·Vs²/2g,  Vj = Q / A
export function jetFlow(setup: JetSetup) {
  const s = setup.rpm / ratedRpm;
  const area = (Math.PI * setup.nozzle_m ** 2) / 4;
  const ram_m = ((1 - inletLoss) * setup.ship_m_s ** 2) / (2 * g);
  const perFlow2 = (1 + nozzleLoss) / (2 * g * area * area);
  const flow = Math.sqrt(
    Math.max(0, shutoffHead_m * s * s - lift_m + ram_m) / (droop + perFlow2),
  );
  const head_m = shutoffHead_m * s * s - droop * flow * flow;
  const demand_m = flow > 0 ? perFlow2 * flow * flow + lift_m - ram_m : head_m;
  const hydraulic_W = rho * g * flow * head_m;
  // A stopped or overrun impeller takes no shaft power in this model.
  const shaft_W =
    setup.rpm > 0 ? Math.max(0, hydraulic_W) / setup.efficiency : 0;
  return {
    flow_m3_s: flow,
    flow_kg_s: rho * flow,
    jet_m_s: flow / area,
    head_m,
    demand_m,
    hydraulic_W,
    shaft_W,
    torque_Nm: setup.rpm > 0 ? shaft_W / (setup.rpm * rpmRad) : 0,
  };
}

// Every stream that crosses the hull, in ship axes: x ahead, y to port.
// Inlet flow is negative, outlet flows positive.
export function jetStreams(setup: JetSetup): Stream[] {
  const { flow_kg_s, jet_m_s } = jetFlow(setup);
  const f = Math.min(1, Math.max(0, setup.deflector));
  const back = reverseKeep * jet_m_s;
  return [
    { name: "inlet", flow_kg_s: -flow_kg_s, velocity: [-setup.ship_m_s, 0] },
    {
      name: "astern jet",
      flow_kg_s: (1 - f) * flow_kg_s,
      velocity: [
        -jet_m_s * Math.cos(setup.steer_rad),
        -jet_m_s * Math.sin(setup.steer_rad),
      ],
    },
    ...[1, -1].map((side) => ({
      name: side > 0 ? "reversed to port" : "reversed to starboard",
      flow_kg_s: (f / 2) * flow_kg_s,
      velocity: [
        back * Math.cos(reverseAngle),
        side * back * Math.sin(reverseAngle),
      ] as Vec,
    })),
  ];
}

export function jetPoint(setup: JetSetup) {
  const pump = jetFlow(setup);
  const streams = jetStreams(setup);
  // Force on the hull is the momentum flux in minus the momentum flux out.
  // Subtracting from zero never leaves a negative zero in a reading.
  const axial_N =
    0 - streams.reduce((F, s) => F + s.flow_kg_s * s.velocity[0], 0);
  const side_N =
    0 - streams.reduce((F, s) => F + s.flow_kg_s * s.velocity[1], 0);
  const thrust_W = axial_N * setup.ship_m_s;
  return {
    ...pump,
    streams,
    axial_N,
    side_N,
    gross_N: pump.flow_kg_s * pump.jet_m_s,
    inlet_N: pump.flow_kg_s * setup.ship_m_s,
    thrust_W,
    efficiency: pump.shaft_W > 0 ? thrust_W / pump.shaft_W : 0,
  };
}

// Axial thrust written out by hand, as a second route to the stream sum.
export function axialClosedForm(setup: JetSetup) {
  const { flow_kg_s, jet_m_s } = jetFlow(setup);
  const f = Math.min(1, Math.max(0, setup.deflector));
  return (
    flow_kg_s *
    ((1 - f) * jet_m_s * Math.cos(setup.steer_rad) -
      f * reverseKeep * jet_m_s * Math.cos(reverseAngle) -
      setup.ship_m_s)
  );
}

// Deflector position that brings axial thrust to zero, clamped to 0…1.
// At rest with the nozzle centred this is 1 / (1 + 0.85·cos 35°) = 0.5895.
export function neutralDeflector(setup: JetSetup) {
  const { jet_m_s } = jetFlow(setup);
  if (!(jet_m_s > 0)) return 0;
  const c = Math.cos(setup.steer_rad);
  return Math.min(
    1,
    Math.max(
      0,
      (jet_m_s * c - setup.ship_m_s) /
        (jet_m_s * (c + reverseKeep * Math.cos(reverseAngle))),
    ),
  );
}

const setupOf = (p: Params): JetSetup => ({
  rpm: p.rpm,
  ship_m_s: p.ship * knot,
  steer_rad: p.steer * rad,
  deflector: p.bucket / 100,
  nozzle_m: p.nozzle / 1000,
  efficiency: p.eta / 100,
});

const kN = (x: number) => (x / 1000).toFixed(2) + " kN";

export const waterjet: Bench = {
  id: "waterjet",
  name: "Marine waterjet",
  family: "Propulsion",
  question:
    "How can a waterjet hold a boat still, or back it up, while its impeller keeps spinning the same way?",
  summary:
    "Swing the steering nozzle, then lower the reverse deflector until the forward and backward streams cancel. The pump keeps drawing power the whole time.",
  source: {
    label: "HamiltonJet · HJ series waterjets",
    url: "https://www.hamiltonjet.com/waterjets/hj-series",
  },
  limits: [
    "The pump curve, duct losses and deflector geometry are assumed, not taken from a HamiltonJet unit. Use the numbers for the bookkeeping, not for sizing.",
    "The deflector is taken to intercept a fraction of the jet in proportion to its travel, to split it evenly to both sides and never to back-pressure the nozzle.",
    "Intake drag on the hull, the boundary layer the intake swallows, cavitation and air drawn in at speed are left out.",
    "A stopped or overrun impeller takes no shaft power here. A real one has idle losses and can windmill.",
  ],
  controls: [
    {
      title: "Helm",
      items: [
        control("rpm", "Impeller speed", 2400, 0, 3000, "rpm", 50),
        control("ship", "Boat speed", 25, 0, 40, "kn"),
        control("steer", "Nozzle angle", 0, -30, 30, "°"),
        control("bucket", "Deflector lowered", 0, 0, 100, "%"),
      ],
    },
    {
      title: "Jet unit",
      items: [
        control("nozzle", "Nozzle diameter", 160, 130, 200, "mm", 5),
        control("eta", "Pump efficiency", 88, 70, 92, "%"),
      ],
    },
  ],
  solve(p) {
    const setup = setupOf(p);
    const point = jetPoint(setup);
    const neutral = neutralDeflector(setup);
    const nearNeutral =
      point.shaft_W > 0 && Math.abs(point.axial_N) < 0.02 * point.gross_N;
    return {
      readings: [
        {
          label: "Net thrust ahead",
          value: point.axial_N / 1000,
          unit: "kN",
          digits: 2,
        },
        {
          label: "Side force at the stern",
          value: point.side_N / 1000,
          unit: "kN",
          digits: 2,
        },
        {
          label: "Shaft power",
          value: point.shaft_W / 1000,
          unit: "kW",
          digits: 1,
        },
        {
          label: "Flow through the unit",
          value: point.flow_m3_s,
          unit: "m³/s",
          digits: 3,
        },
        { label: "Jet speed", value: point.jet_m_s, unit: "m/s", digits: 2 },
        {
          label: "Jet momentum flux",
          value: point.gross_N / 1000,
          unit: "kN",
          digits: 2,
        },
        {
          label: "Inlet momentum flux",
          value: point.inlet_N / 1000,
          unit: "kN",
          digits: 2,
        },
        { label: "Pump head", value: point.head_m, unit: "m", digits: 2 },
        {
          label: "Thrust power",
          value: point.thrust_W / 1000,
          unit: "kW",
          digits: 1,
        },
        {
          label: "Shaft to thrust efficiency",
          value: 100 * point.efficiency,
          unit: "%",
          digits: 1,
        },
        {
          label: "Deflector position for zero thrust",
          value: 100 * neutral,
          unit: "%",
          digits: 1,
        },
      ],
      warning: nearNeutral
        ? `Neutral: almost no thrust ahead or astern, yet the pump draws ${(point.shaft_W / 1000).toFixed(0)} kW.`
        : p.rpm > 0 && point.head_m < 0
          ? "The boat is pushing water through the pump. The unit makes drag, not thrust."
          : undefined,
    };
  },
  plots(p) {
    const setup = setupOf(p);
    const travel = Array.from({ length: 51 }, (_, i) => i * 2);
    const byTravel = travel.map((x) =>
      jetPoint({ ...setup, deflector: x / 100 }),
    );
    const knots = Array.from({ length: 41 }, (_, i) => i);
    const bySpeed = knots.map((x) =>
      jetPoint({ ...setup, ship_m_s: x * knot }),
    );
    const speeds = Array.from({ length: 61 }, (_, i) => i * 50);
    const byRpm = speeds.map((x) => jetPoint({ ...setup, rpm: x }));
    return [
      {
        title: "Force against deflector position",
        axis: "Deflector lowered (%)",
        unit: "kN",
        lines: [
          {
            label: "Ahead",
            points: byTravel.map((r, i) => ({
              x: travel[i],
              y: r.axial_N / 1000,
            })),
          },
          {
            label: "Side",
            points: byTravel.map((r, i) => ({
              x: travel[i],
              y: r.side_N / 1000,
            })),
          },
        ],
        marker: { x: p.bucket, label: "Now" },
      },
      {
        title: "Momentum against boat speed",
        axis: "Boat speed (kn)",
        unit: "kN",
        lines: [
          {
            label: "Net ahead",
            points: bySpeed.map((r, i) => ({
              x: knots[i],
              y: r.axial_N / 1000,
            })),
          },
          {
            label: "Jet",
            points: bySpeed.map((r, i) => ({
              x: knots[i],
              y: r.gross_N / 1000,
            })),
          },
          {
            label: "Inlet",
            points: bySpeed.map((r, i) => ({
              x: knots[i],
              y: r.inlet_N / 1000,
            })),
          },
        ],
        marker: { x: p.ship, label: "Now" },
      },
      {
        title: "Power against impeller speed",
        axis: "Impeller speed (rpm)",
        unit: "kW",
        lines: [
          {
            label: "Shaft",
            points: byRpm.map((r, i) => ({
              x: speeds[i],
              y: r.shaft_W / 1000,
            })),
          },
          {
            label: "Thrust",
            points: byRpm.map((r, i) => ({
              x: speeds[i],
              y: r.thrust_W / 1000,
            })),
          },
        ],
        marker: { x: p.rpm, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const setup = setupOf(p);
    const point = jetPoint(setup);
    const f = setup.deflector;
    const running = point.flow_m3_s > 0;
    const pivot: Vec = [-12, 0];
    const turned = (points: Vec[]) => rotate(points, setup.steer_rad, pivot);
    const [exit] = turned([[pivot[0] - 16, 0]]);
    const [far] = turned([[pivot[0] - 90, 0]]);
    // The deflector halves close in from both sides behind the nozzle.
    const gap = 5.5 * (1 - f) + 14 * Math.max(0, 1 - f / 0.1);
    const shell = (side: number): Vec[] => [
      [-34, side * gap],
      [-39, side * (gap + 5)],
      [-39, side * (gap + 11)],
      [-34, side * (gap + 16)],
    ];
    const reversed = (side: number): Vec[] => [
      [-36, side * (gap + 8)],
      [-28, side * (gap + 13)],
      [
        -28 + 34 * Math.cos(reverseAngle),
        side * (gap + 13 + 34 * Math.sin(reverseAngle)),
      ],
    ];
    const inside: Vec[] = [[66, 0], [pivot[0], 0], exit];
    const beat = Math.max(1, Math.round(point.jet_m_s / 8));
    const turns = Math.round(p.rpm / 400);
    const shapes: Shape[] = [
      // Hull seen from above, bow to the right.
      rect(-10, -30, 106, 60, { fill: "dark", opacity: 0.55 }),
      line([
        [96, 30],
        [-10, 30],
        [-10, -30],
        [96, -30],
      ]),
      // Duct from the intake under the hull to the transom.
      rect(-10, -8, 78, 16, { fill: "fluid", opacity: 0.25, stroke: "metal" }),
      text([94, 10.5], "intake under the hull", "muted", 4, "end"),
      // Impeller: blade edges sweep across the duct as the shaft turns.
      ...Array.from({ length: 4 }, (_, i) => {
        const y = -8 + 16 * (((i + phase * turns) / 4) % 1);
        return line(
          [
            [22, y],
            [30, y],
          ],
          { stroke: "accent", width: 1.8 },
        );
      }),
      line(
        [
          [22, -8],
          [22, 8],
        ],
        { stroke: "accent", width: 0.8 },
      ),
      line(
        [
          [30, -8],
          [30, 8],
        ],
        { stroke: "accent", width: 0.8 },
      ),
      line(
        [
          [30, 0],
          [92, 0],
        ],
        { stroke: "metal", width: 1.6 },
      ),
      text([26, -14.5], p.rpm.toFixed(0) + " rpm", "accent", 4.5),
      // Steering nozzle on its pivot.
      polygon(
        turned([
          [pivot[0] + 2, 8],
          [pivot[0] - 16, 5],
          [pivot[0] - 16, -5],
          [pivot[0] + 2, -8],
        ]),
        { fill: "fluid", opacity: 0.3, stroke: "metal", width: 1.4 },
      ),
      // Reverse deflector halves.
      ...[1, -1].map((side) =>
        line(shell(side), { stroke: f > 0 ? "accent" : "metal", width: 2.2 }),
      ),
      text([-41, -52], "reverse deflector " + p.bucket + "%", "muted", 4),
      text([-7, 11.5], "nozzle " + p.steer + "°", "muted", 4, "start"),
    ];
    if (running) {
      // The jet that passes astern, and the two streams turned forward.
      if (f < 1)
        shapes.push(
          line([exit, far], {
            stroke: "fluid",
            width: 9 * (1 - f) + 1,
            opacity: 0.45,
          }),
          ...tracers([exit, far], 6, phase * beat),
        );
      if (f > 0)
        for (const side of [1, -1])
          shapes.push(
            line(reversed(side), {
              stroke: "fluid",
              width: 4.5 * f + 0.8,
              opacity: 0.45,
            }),
            ...tracers(reversed(side), 4, phase * beat),
          );
      shapes.push(...tracers(inside, 7, phase * beat));
    }
    // Water passing the hull at boat speed.
    const pass = Math.round(setup.ship_m_s / 3);
    if (pass > 0)
      shapes.push(
        ...tracers(
          [
            [96, -38],
            [-10, -38],
          ],
          6,
          phase * pass,
          "cool",
          0.9,
        ),
      );
    shapes.push(
      text(
        [94, -45],
        p.ship > 0
          ? `water passes at ${setup.ship_m_s.toFixed(1)} m/s`
          : "boat at rest",
        "cool",
        4,
        "end",
      ),
    );
    // Net force on the hull, axial and sideways (3 scene units per kN).
    const along = Math.max(-40, Math.min(46, (3 * point.axial_N) / 1000));
    const across = Math.max(-19, Math.min(19, (3 * point.side_N) / 1000));
    const axial =
      Math.abs(point.axial_N) < 5
        ? "no thrust ahead or astern"
        : kN(Math.abs(point.axial_N)) +
          (point.axial_N > 0 ? " ahead" : " astern");
    shapes.push(
      {
        type: "arrow",
        from: [50 - along / 2, -20],
        to: [50 + along / 2, -20],
        tone: "force",
      },
      text([50, -28], axial, "force", 4.5),
      {
        type: "arrow",
        from: [24, 20 - across / 2],
        to: [24, 20 + across / 2],
        tone: "force",
      },
      text(
        [29, 18.5],
        Math.abs(point.side_N) < 5
          ? "no side force"
          : kN(Math.abs(point.side_N)) +
              (point.side_N > 0 ? " to port" : " to starboard"),
        "force",
        4,
        "start",
      ),
      text(
        [0, 50],
        `${axial}, ${(point.shaft_W / 1000).toFixed(0)} kW at the shaft`,
        "force",
        5.5,
      ),
    );
    return shapes;
  },
  checks(p) {
    const setup = setupOf(p);
    const point = jetPoint(setup);
    // The survey's case at fixed inputs: rated speed, boat at rest, nozzle
    // centred, with this bench's nozzle and pump settings.
    const rest = { ...setup, rpm: ratedRpm, ship_m_s: 0, steer_rad: 0 };
    const neutral = jetPoint({ ...rest, deflector: neutralDeflector(rest) });
    const ahead = jetPoint({ ...rest, deflector: 0 });
    const out = point.streams.slice(1).reduce((sum, s) => sum + s.flow_kg_s, 0);
    const closed = axialClosedForm(setup);
    const mirrored = jetPoint({ ...setup, steer_rad: -setup.steer_rad });
    return [
      check(
        "Account for momentum at the inlet and all outlets. At neutral, net axial thrust can vanish while the pump still draws power",
        Math.abs(neutral.axial_N) < 1e-9 * ahead.gross_N &&
          neutral.shaft_W > 0 &&
          ahead.axial_N > 0,
        `At ${ratedRpm} rpm and rest, ${(100 * neutralDeflector(rest)).toFixed(2)}% deflector sends ${kN(neutral.streams[1].flow_kg_s * neutral.jet_m_s)} astern and turns the rest forward: net ${Math.abs(neutral.axial_N).toFixed(6)} N for ${(neutral.shaft_W / 1000).toFixed(1)} kW at the shaft. Raised, the same flow gives ${kN(ahead.axial_N)}.`,
      ),
      check(
        "Mass in equals mass out, and the sum over the streams matches thrust written out by hand",
        near(out, point.flow_kg_s, 1e-12, 1e-9) &&
          near(point.axial_N, closed, 1e-9, 1e-6),
        `${point.flow_kg_s.toFixed(1)} kg/s in and ${out.toFixed(1)} kg/s out. Stream sum ${point.axial_N.toFixed(2)} N against ${closed.toFixed(2)} N.`,
      ),
      check(
        "The pump head equals the head the nozzle, lift and intake demand",
        near(point.head_m, point.demand_m, 1e-9, 1e-9),
        `Pump ${point.head_m.toFixed(3)} m against duct ${point.demand_m.toFixed(3)} m at ${point.flow_m3_s.toFixed(4)} m³/s.`,
      ),
      check(
        "Mirroring the nozzle angle mirrors the side force and leaves the thrust ahead unchanged",
        near(mirrored.side_N, -point.side_N, 1e-9, 1e-6) &&
          near(mirrored.axial_N, point.axial_N, 1e-9, 1e-6),
        `Side ${point.side_N.toFixed(1)} N and ${mirrored.side_N.toFixed(1)} N; ahead ${point.axial_N.toFixed(1)} N both ways.`,
      ),
      check(
        "Thrust power never exceeds shaft power",
        point.thrust_W <= point.shaft_W,
        `${(point.thrust_W / 1000).toFixed(1)} kW of thrust power from ${(point.shaft_W / 1000).toFixed(1)} kW at the shaft.`,
      ),
    ];
  },
};

export { setupOf as jetSetup };
