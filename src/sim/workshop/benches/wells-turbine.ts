import { rad, rpmRad } from "../../common";
import { arrow, line, polygon, rect, text } from "../shapes";
import {
  check,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
  type Vec,
} from "../types";

// Air is treated as incompressible at an assumed 1.2 kg/m³.
const rho = 1.2;

// An assumed rotor, not a surveyed machine: 1.2 m tip diameter with a
// 0.72 m hub. Forces are taken at the mean radius.
export const wellsRotor = { tip_m: 0.6, hub_m: 0.36 };
const annulus = Math.PI * (wellsRotor.tip_m ** 2 - wellsRotor.hub_m ** 2),
  meanRadius = (wellsRotor.tip_m + wellsRotor.hub_m) / 2;

// An assumed symmetric aerofoil, not a recalled NACA polar. Lift is an odd
// function of the angle of attack and drag an even one. Below stall the
// lift is linear and the drag is parabolic in lift. Past stall the force
// normal to the chord is held at its stall value, and the leading-edge
// suction that pulls the blade forwards decays over a few degrees until
// only skin friction is left along the chord.
const liftSlope = 5.7, // per radian
  dragRise = 0.02, // added drag per unit of lift coefficient squared
  suctionDecay = 3 * rad;
export function aerofoil(alpha: number, stall: number, cd0: number) {
  const attached = (a: number) => {
    const cl = liftSlope * a;
    return { cl, cd: cd0 + dragRise * cl * cl };
  };
  if (Math.abs(alpha) <= stall) return { ...attached(alpha), stalled: false };
  const edge = attached(stall);
  const normalAtStall = edge.cl * Math.cos(stall) + edge.cd * Math.sin(stall),
    suctionAtStall = edge.cl * Math.sin(stall) - edge.cd * Math.cos(stall);
  const kept = Math.exp(-(Math.abs(alpha) - stall) / suctionDecay);
  const normal = Math.sign(alpha) * normalAtStall,
    suction = kept * suctionAtStall - (1 - kept) * cd0;
  return {
    cl: normal * Math.cos(alpha) + suction * Math.sin(alpha),
    cd: normal * Math.sin(alpha) - suction * Math.cos(alpha),
    stalled: true,
  };
}

export type WellsSetup = {
  amplitude_m: number; // water column swing either side of its mean level
  period_s: number; // wave period
  ratio: number; // chamber water-plane area / duct annulus area
  rpm: number;
  solidity: number; // total blade area / annulus area
  stall_deg: number;
  cd0: number; // drag coefficient at zero lift
};

// One blade element at the mean radius. The chord lies in the plane of
// rotation, so the angle of attack is the angle of the relative wind:
// tan α = axial air speed / blade speed. Axial quantities are positive
// outwards. Nothing here takes an absolute value of the flow.
export function wellsBlade(s: WellsSetup, axial: number) {
  const omega = s.rpm * rpmRad;
  const blade = omega * meanRadius;
  const relative = Math.hypot(axial, blade);
  const alpha = Math.atan2(axial, blade);
  const { cl, cd, stalled } = aerofoil(alpha, s.stall_deg * rad, s.cd0);
  const pressure = (rho * relative * relative) / 2;
  const area = s.solidity * annulus;
  const lift_N = pressure * area * cl, // signed, normal to the relative wind
    drag_N = pressure * area * cd; // along the relative wind
  // Resolve along the direction of rotation and along the duct.
  const tangential_N = lift_N * Math.sin(alpha) - drag_N * Math.cos(alpha);
  const axial_N = lift_N * Math.cos(alpha) + drag_N * Math.sin(alpha);
  const flow_m3s = axial * annulus;
  const pressureDrop_Pa = axial_N / annulus;
  return {
    blade,
    axial,
    relative,
    alpha,
    stalled,
    cl,
    cd,
    lift_N,
    drag_N,
    tangential_N,
    axial_N,
    flow_m3s,
    pressureDrop_Pa,
    torque_Nm: tangential_N * meanRadius,
    shaft_W: tangential_N * blade,
    pneumatic_W: pressureDrop_Pa * flow_m3s,
    dragLoss_W: drag_N * relative,
  };
}

// The column's surface moves as amplitude · sin(2π·phase). The air above it
// is pushed through the duct without compressing.
export const axialAt = (s: WellsSetup, phase: number) =>
  ((s.ratio * s.amplitude_m * 2 * Math.PI) / s.period_s) *
  Math.cos(2 * Math.PI * phase);

// Averages over one wave by the midpoint rule.
export function wellsCycle(s: WellsSetup, steps = 720) {
  let shaft = 0,
    pneumatic = 0,
    dragLoss = 0,
    moved = 0,
    driving = 0,
    stalled = 0,
    out = 0,
    back = 0;
  for (let i = 0; i < steps; i++) {
    const phase = (i + 0.5) / steps;
    const r = wellsBlade(s, axialAt(s, phase));
    shaft += r.shaft_W;
    pneumatic += r.pneumatic_W;
    dragLoss += r.dragLoss_W;
    moved += Math.abs(r.flow_m3s);
    if (r.tangential_N > 0) driving++;
    if (r.stalled) stalled++;
    // Shaft work on the outward and the inward stroke, kept apart.
    if (Math.cos(2 * Math.PI * phase) > 0) out += r.shaft_W;
    else back += r.shaft_W;
  }
  const peak = wellsBlade(s, axialAt(s, 0)),
    trough = wellsBlade(s, axialAt(s, 0.5));
  return {
    peak,
    trough,
    shaft_W: shaft / steps,
    pneumatic_W: pneumatic / steps,
    dragLoss_W: dragLoss / steps,
    efficiency: pneumatic > 0 ? shaft / pneumatic : 0,
    // Volume of air through the duct on one stroke.
    stroke_m3: (moved / steps) * (s.period_s / 2),
    outWork_J: (out / steps) * s.period_s,
    backWork_J: (back / steps) * s.period_s,
    drivingShare: driving / steps,
    stalledShare: stalled / steps,
  };
}

// The angle of attack above which lift outpulls drag: cl·sin α = cd·cos α.
// Found by bisection below stall, where the left side grows faster.
export function driveAngle(s: WellsSetup) {
  const stall = s.stall_deg * rad;
  const net = (alpha: number) => {
    const { cl, cd } = aerofoil(alpha, stall, s.cd0);
    return cl * Math.sin(alpha) - cd * Math.cos(alpha);
  };
  let low = 0,
    high = stall;
  if (net(high) <= 0) return stall;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (net(mid) > 0) high = mid;
    else low = mid;
  }
  return (low + high) / 2;
}

const setupOf = (p: Params): WellsSetup => ({
  amplitude_m: p.swing,
  period_s: p.period,
  ratio: p.ratio,
  rpm: p.speed,
  solidity: p.solidity,
  stall_deg: p.stall,
  cd0: p.drag,
});

const percents = Array.from({ length: 101 }, (_, i) => i),
  coefficients = Array.from({ length: 81 }, (_, i) => i / 200);

export const wellsTurbine: Bench = {
  id: "wells-turbine",
  name: "Wells air turbine",
  family: "Turbines and compressors",
  question:
    "How can one rotor keep turning the same way while the air through it reverses with every wave?",
  summary:
    "Let the water column push air out and draw it back through the rotor. Scrub the cycle to see the lift tilt forwards on both strokes, then raise the swing until the blades stall.",
  source: {
    label: "IEA Ocean Energy Systems · Oscillating water column technology",
    url: "https://tethys-engineering.pnnl.gov/sites/default/files/publications/Sullivan-et-al-2010.pdf#page=22",
  },
  period_s: 6,
  limits: [
    "The aerofoil is an assumed symmetric section: lift slope 5.7 per radian, drag rising with lift squared, and a stall in which the forward suction on the nose decays over about 3°. It is not a measured polar, so the efficiency figures are illustrative and probably optimistic.",
    "One blade element at the mean radius of an assumed 1.2 m rotor. Blade-to-blade interference, tip leakage, swirl left in the duct and hysteresis in stall are left out.",
    "The water column is given a sinusoidal motion and the air is incompressible. A real chamber’s air spring and the turbine’s back-pressure on the column are left out.",
    "The rotor speed is held fixed. Starting from rest, where drag wins at small angles, is not modelled.",
  ],
  controls: [
    {
      title: "Water column",
      items: [
        control("swing", "Column swing", 0.8, 0, 2, "m", 0.05),
        control("period", "Wave period", 8, 4, 14, "s", 0.5),
        control("ratio", "Chamber / duct area", 15, 5, 40, "", 1),
      ],
    },
    {
      title: "Rotor",
      items: [
        control("speed", "Rotor speed", 1000, 300, 2000, "rpm", 50),
        control("solidity", "Blade solidity", 0.5, 0.3, 0.8, "", 0.05),
      ],
    },
    {
      title: "Assumed aerofoil",
      items: [
        control("stall", "Stall angle", 12, 8, 16, "°", 0.5),
        control(
          "drag",
          "Drag coefficient at zero lift",
          0.015,
          0.005,
          0.04,
          "",
          0.005,
        ),
      ],
    },
  ],
  solve(p) {
    const setup = setupOf(p);
    const c = wellsCycle(setup);
    return {
      readings: [
        {
          label: "Torque at peak outflow",
          value: c.peak.torque_Nm,
          unit: "N·m",
          digits: 1,
        },
        {
          label: "Torque at peak inflow",
          value: c.trough.torque_Nm,
          unit: "N·m",
          digits: 1,
        },
        {
          label: "Mean shaft power",
          value: c.shaft_W / 1000,
          unit: "kW",
          digits: 2,
        },
        {
          label: "Mean air power",
          value: c.pneumatic_W / 1000,
          unit: "kW",
          digits: 2,
        },
        {
          label: "Efficiency over the wave",
          value: c.efficiency * 100,
          unit: "%",
          digits: 1,
        },
        {
          label: "Shaft power at peak flow",
          value: c.peak.shaft_W / 1000,
          unit: "kW",
          digits: 2,
        },
        {
          label: "Peak pressure drop",
          value: c.peak.pressureDrop_Pa,
          unit: "Pa",
          digits: 0,
        },
        {
          label: "Peak axial air speed",
          value: c.peak.axial,
          unit: "m/s",
          digits: 2,
        },
        { label: "Blade speed", value: c.peak.blade, unit: "m/s", digits: 2 },
        {
          label: "Peak angle of attack",
          value: c.peak.alpha / rad,
          unit: "°",
          digits: 2,
        },
        {
          label: "Angle where lift first beats drag",
          value: driveAngle(setup) / rad,
          unit: "°",
          digits: 2,
        },
        {
          label: "Share of the wave with driving torque",
          value: c.drivingShare * 100,
          unit: "%",
          digits: 1,
        },
        {
          label: "Share of the wave stalled",
          value: c.stalledShare * 100,
          unit: "%",
          digits: 1,
        },
        {
          label: "Air moved per stroke",
          value: c.stroke_m3,
          unit: "m³",
          digits: 2,
        },
      ],
      warning:
        p.swing === 0
          ? "Still water. The rotor only loses power to drag."
          : c.stalledShare > 0
            ? "The blades stall near the peak of each stroke."
            : c.shaft_W <= 0
              ? "Too little air flow. Drag outweighs the forward pull of the lift."
              : undefined,
    };
  },
  plots(p) {
    const setup = setupOf(p);
    const wave = percents.map((x) => ({
      x,
      ...wellsBlade(setup, axialAt(setup, x / 100)),
    }));
    const blade = setup.rpm * rpmRad * meanRadius;
    const peak = Math.abs(axialAt(setup, 0)) / blade;
    return [
      {
        title: "Air speed through one wave",
        axis: "Wave cycle (%)",
        unit: "m/s",
        lines: [
          {
            label: "Axial air speed",
            points: wave.map((r) => ({ x: r.x, y: r.axial })),
          },
        ],
      },
      {
        title: "Power through one wave",
        axis: "Wave cycle (%)",
        unit: "kW",
        lines: [
          {
            label: "Air",
            points: wave.map((r) => ({ x: r.x, y: r.pneumatic_W / 1000 })),
          },
          {
            label: "Shaft",
            points: wave.map((r) => ({ x: r.x, y: r.shaft_W / 1000 })),
          },
        ],
      },
      {
        title: "Efficiency against flow coefficient",
        axis: "Air / blade speed",
        unit: "%",
        lines: [
          {
            // Clamped at zero, where drag outweighs the lift's forward pull.
            label: "Steady flow",
            points: coefficients.map((x) => {
              const r = wellsBlade(setup, x * blade);
              return {
                x,
                y:
                  r.pneumatic_W > 0
                    ? Math.max(0, (100 * r.shaft_W) / r.pneumatic_W)
                    : 0,
              };
            }),
          },
        ],
        marker: { x: Math.min(peak, 0.4), label: "Peak of this wave" },
      },
    ];
  },
  draw(p, phase) {
    const setup = setupOf(p);
    const c = wellsCycle(setup, 180);
    const axial = axialAt(setup, phase);
    const now = wellsBlade(setup, axial);
    const turn = 2 * Math.PI * phase;
    // Scene scale: 9 units per metre of column swing.
    const mean = -18,
      level = mean + 9 * p.swing * Math.sin(turn);
    const sea = Array.from({ length: 15 }, (_, i): Vec => {
      const x = -100 + 5 * i;
      return [x, mean + 2 * p.swing * Math.sin(turn - (x + 30) / 12 - 0.6)];
    });
    const shapes: Shape[] = [
      // Open sea with a wave running towards the chamber.
      polygon([[-100, -58], ...sea, [-30, -58]], {
        fill: "fluid",
        opacity: 0.35,
      }),
      line(sea, { stroke: "fluid", width: 1.2 }),
      // Water column and the air above it.
      rect(-30, -58, 50, level + 58, { fill: "fluid", opacity: 0.35 }),
      rect(-30, level, 50, 22 - level, { fill: "gas", opacity: 0.14 }),
      rect(-17, 22, 24, 34, { fill: "gas", opacity: 0.14 }),
      line(
        [
          [-30, level],
          [20, level],
        ],
        { stroke: "fluid", width: 1.4 },
      ),
      // Chamber: a submerged lip at the front, closed at the back.
      line(
        [
          [-30, -36],
          [-30, 22],
          [-17, 22],
          [-17, 56],
        ],
        { stroke: "metal", width: 1.6 },
      ),
      line(
        [
          [7, 56],
          [7, 22],
          [20, 22],
          [20, -58],
          [-100, -58],
        ],
        { stroke: "metal", width: 1.6 },
      ),
      // Mean level of the column.
      line(
        [
          [-30, mean],
          [20, mean],
        ],
        { stroke: "muted", dash: true, opacity: 0.6 },
      ),
    ];
    // Rotor in the duct: blade sections sliding the same way on both strokes.
    const pitch = 8,
      slide = (phase * Math.round(p.speed / 100) * pitch) % pitch;
    for (let i = -1; i < 3; i++) {
      const x = -17 + i * pitch + slide;
      const from = Math.max(-16.5, x),
        to = Math.min(6.5, x + 5);
      if (to > from)
        shapes.push(
          line(
            [
              [from, 40],
              [to, 40],
            ],
            { stroke: "accent", width: 2 },
          ),
        );
    }
    const strength = c.peak.axial !== 0 ? axial / Math.abs(c.peak.axial) : 0;
    shapes.push(
      arrow([-5, 27], [-5, 27 + 9 * strength], "gas"),
      arrow([-5, 45], [-5, 45 + 9 * strength], "gas"),
      arrow([-5, level + 4], [-5, level + 4 + 8 * strength], "fluid"),
      text(
        [10, 49],
        strength > 0.02 ? "air out" : strength < -0.02 ? "air in" : "turning",
        "gas",
        4.5,
        "start",
      ),
      text([-5, -50], "water column", "fluid", 4.5),
      text(
        [-98, 53],
        "mean " +
          (c.shaft_W / 1000).toFixed(2) +
          " kW · η " +
          (c.efficiency * 100).toFixed(0) +
          " %",
        "gas",
        6,
        "start",
      ),
    );

    // Inset: one blade section moving to the right. Its chord lies along
    // the motion, so only the relative wind's tilt sets the angle of attack.
    const at: Vec = [63, 8],
      chord = 26;
    const section = Array.from({ length: 13 }, (_, i): Vec => {
      const s = i / 12; // 0 at the nose
      return [at[0] + chord / 2 - chord * s, 4.2 * Math.sqrt(s) * (1 - s)];
    });
    const foil: Vec[] = [
      ...section.map(([x, y]): Vec => [x, at[1] + y]),
      ...[...section].reverse().map(([x, y]): Vec => [x, at[1] - y]),
    ];
    const nose: Vec = [at[0] + chord / 2, at[1]];
    const windScale = 20 / Math.max(now.blade, Math.abs(c.peak.axial), 1e-9);
    const forceScale =
      22 /
      Math.max(
        Math.abs(c.peak.lift_N),
        Math.abs(c.peak.tangential_N),
        now.drag_N,
        1e-9,
      );
    const quarter: Vec = [at[0] + chord / 4, at[1]];
    // Lift is normal to the relative wind and tilts forwards on both strokes.
    const lift: Vec = [
      now.lift_N * Math.sin(now.alpha) * forceScale,
      now.lift_N * Math.cos(now.alpha) * forceScale,
    ];
    const side = now.axial >= 0 ? -1 : 1; // keep the drive arrow clear of the lift
    shapes.push(
      line(
        [
          [40, 46],
          [98, 46],
          [98, -47],
          [40, -47],
          [40, 46],
        ],
        { stroke: "muted", dash: true, opacity: 0.5 },
      ),
      text([69, 49], "blade seen from the tip", "muted", 4),
      polygon(foil, { fill: "accent", opacity: 0.9 }),
      // Relative wind arriving at the nose.
      arrow(
        [nose[0] + now.blade * windScale, nose[1] - now.axial * windScale],
        nose,
        "gas",
      ),
      arrow(quarter, [quarter[0] + lift[0], quarter[1] + lift[1]], "force"),
      arrow(
        [46, at[1] + side * 9],
        [
          46 + Math.max(-5, Math.min(now.tangential_N * forceScale * 4, 24)),
          at[1] + side * 9,
        ],
        now.tangential_N > 0 ? "good" : "hot",
      ),
      text(
        [46, at[1] + side * 14 - 1.4],
        now.tangential_N > 0 ? "drive" : "drag",
        now.tangential_N > 0 ? "good" : "hot",
        4,
        "start",
      ),
      text([42, -30], "relative wind", "gas", 4, "start"),
      text([42, -37], "lift", "force", 4, "start"),
      // Red once the blade has stalled or the torque opposes rotation.
      text(
        [96, -44],
        "α " +
          (now.alpha / rad).toFixed(1) +
          "° · " +
          now.torque_Nm.toFixed(1) +
          " N·m",
        now.stalled || now.tangential_N <= 0 ? "hot" : "good",
        4.5,
        "end",
      ),
    );
    return shapes;
  },
  checks(p) {
    const setup = setupOf(p);
    const c = wellsCycle(setup);
    const stall = setup.stall_deg * rad,
      drive = driveAngle(setup);
    // The middle of the generating range: between the angle where lift
    // first beats drag and the stall angle, at this bench's rotor speed.
    const alpha = (drive + stall) / 2;
    const blade = setup.rpm * rpmRad * meanRadius;
    const flow = blade * Math.tan(alpha);
    const out = wellsBlade(setup, flow),
      back = wellsBlade(setup, -flow);
    const epsilon = out.cd / out.cl;
    const closed =
      (1 - epsilon / Math.tan(alpha)) / (1 + epsilon * Math.tan(alpha));
    const forces = out.shaft_W / out.pneumatic_W;
    const still = wellsBlade(setup, 0),
      faint = wellsBlade(setup, blade * Math.tan(drive / 2));
    const chamber = setup.ratio * annulus;
    const swept = 2 * setup.amplitude_m * chamber;
    const kW = (w: number) => (w / 1000).toFixed(3);
    return [
      check(
        "In the normal generating range at fixed rpm, equal and opposite axial flows should give driving torque in the same direction",
        out.torque_Nm > 0 &&
          back.torque_Nm > 0 &&
          near(out.torque_Nm, back.torque_Nm, 1e-9) &&
          near(out.pressureDrop_Pa, -back.pressureDrop_Pa, 1e-9),
        `At ${setup.rpm} rpm, ${flow.toFixed(2)} m/s outwards gives ${out.torque_Nm.toFixed(2)} N·m and ${flow.toFixed(2)} m/s inwards gives ${back.torque_Nm.toFixed(2)} N·m, at angles of attack of ${(out.alpha / rad).toFixed(2)}° and ${(back.alpha / rad).toFixed(2)}°. The pressure drop reverses: ${out.pressureDrop_Pa.toFixed(0)} and ${back.pressureDrop_Pa.toFixed(0)} Pa.`,
      ),
      check(
        "Over one wave the air’s work equals shaft work plus the work done against blade drag",
        near(c.pneumatic_W, c.shaft_W + c.dragLoss_W, 1e-9, 1e-6),
        `${kW(c.pneumatic_W)} kW from pressure drop × flow. ${kW(c.shaft_W)} kW shaft + ${kW(c.dragLoss_W)} kW drag × relative speed = ${kW(c.shaft_W + c.dragLoss_W)} kW.`,
      ),
      check(
        "The outward and inward strokes do equal shaft work",
        near(c.outWork_J, c.backWork_J, 1e-9, 1e-6),
        `${c.outWork_J.toFixed(1)} J on the outward stroke and ${c.backWork_J.toFixed(1)} J on the inward stroke.`,
      ),
      check(
        "Each stroke moves the volume the water column sweeps: twice the swing times the chamber area",
        near(c.stroke_m3, swept, 1e-4, 1e-9),
        `${c.stroke_m3.toFixed(3)} m³ by integrating the duct flow against ${swept.toFixed(3)} m³ from a ${chamber.toFixed(2)} m² column.`,
      ),
      check(
        "In steady flow the efficiency from the forces equals (1 − ε·cot α) / (1 + ε·tan α), where ε is drag over lift",
        near(forces, closed, 1e-9),
        `${(forces * 100).toFixed(3)} % from torque and pressure drop against ${(closed * 100).toFixed(3)} % from ε = ${epsilon.toFixed(4)} at α = ${(alpha / rad).toFixed(2)}°.`,
      ),
      check(
        "Outside that range, close to flow reversal, drag wins and the torque opposes rotation",
        still.torque_Nm < 0 && faint.torque_Nm < 0,
        `${still.torque_Nm.toFixed(2)} N·m with no flow and ${faint.torque_Nm.toFixed(2)} N·m at α = ${(drive / 2 / rad).toFixed(2)}°. Lift first beats drag at ${(drive / rad).toFixed(2)}°.`,
      ),
    ];
  },
};

export { setupOf as wellsSetup };
