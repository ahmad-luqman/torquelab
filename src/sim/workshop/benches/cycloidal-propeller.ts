import { rad, rpmRad } from "../../common";
import {
  arc,
  circle,
  line,
  polar,
  polygon,
  rotate,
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

// A quasi-steady blade-element model. Each blade is treated as a small wing
// in the steady flow it would see at that instant: the water's own motion
// past the hull, minus the blade's orbital velocity. The rotor's own induced
// flow, the wake of the blade ahead and all unsteady effects are left out.
//
// Every dimension and coefficient is assumed. None is a Voith figure.
const rho = 1025, // kg/m³, sea water
  orbit_m = 1.5, // radius of the blade circle
  span_m = 2,
  chord_m = 0.5,
  bladeArea_m2 = span_m * chord_m,
  aspect = span_m / chord_m,
  // Lift: slope 2π·AR / (AR + 2) per radian at small angles, written as
  // (slope / 2)·sin 2α so it stays periodic, and capped at ±1.2.
  liftSlope = (2 * Math.PI * aspect) / (aspect + 2),
  liftCap = 1.2,
  // Drag: CD = 0.015 + 1.6·sin²α, a crude stand-in for profile, induced and
  // separated drag together.
  drag = { cd0: 0.015, cd90: 1.6 };

export const stallAngle = 0.5 * Math.asin((2 * liftCap) / liftSlope);

export type RotorSetup = {
  rpm: number; // counter-clockwise seen from above
  pitch: number; // steering-centre offset as a fraction of the orbit radius
  steer_rad: number; // bearing of the steering centre from the rotor axis
  ship_m_s: number; // hull speed through the water, along +x
  blades: number;
  drag?: { cd0: number; cd90: number };
};

// Kinematic pitch law: every blade's normal passes through the steering
// centre N. psi is the blade's azimuth measured from the bearing of N. The
// result is the angle of the chord from the orbit's tangent.
export const bladePitch = (pitch: number, psi: number) =>
  Math.atan2(pitch * Math.sin(psi), 1 - pitch * Math.cos(psi));

const liftCoefficient = (alpha: number) =>
  Math.max(-liftCap, Math.min(liftCap, (liftSlope / 2) * Math.sin(2 * alpha)));

// Water force on one blade at azimuth theta, in hull axes (x ahead, y to
// port), with the shaft torque and drag dissipation that go with it.
export function bladeForce(setup: RotorSetup, theta: number) {
  const omega = setup.rpm * rpmRad;
  const radial: Vec = [Math.cos(theta), Math.sin(theta)],
    tangent: Vec = [-Math.sin(theta), Math.cos(theta)];
  const beta = bladePitch(setup.pitch, theta - setup.steer_rad);
  // Leading edge direction: the tangent turned by beta.
  const chord: Vec = [
    Math.cos(beta) * tangent[0] - Math.sin(beta) * radial[0],
    Math.cos(beta) * tangent[1] - Math.sin(beta) * radial[1],
  ];
  // Water velocity relative to the blade.
  const w: Vec = [
    -setup.ship_m_s - omega * orbit_m * tangent[0],
    -omega * orbit_m * tangent[1],
  ];
  const speed = Math.hypot(w[0], w[1]);
  if (!(speed > 1e-12))
    return { force: [0, 0] as Vec, beta, alpha: 0, torque_Nm: 0, drag_W: 0 };
  const flow: Vec = [w[0] / speed, w[1] / speed];
  const alpha = Math.atan2(
    flow[0] * chord[1] - flow[1] * chord[0],
    -(flow[0] * chord[0] + flow[1] * chord[1]),
  );
  const q = 0.5 * rho * speed * speed * bladeArea_m2;
  const { cd0, cd90 } = setup.drag ?? drag;
  const lift = q * liftCoefficient(alpha),
    dragForce = q * (cd0 + cd90 * Math.sin(alpha) ** 2);
  // Lift acts across the relative flow, drag along it.
  const force: Vec = [
    -lift * flow[1] + dragForce * flow[0],
    lift * flow[0] + dragForce * flow[1],
  ];
  return {
    force,
    beta,
    alpha,
    // Torque the shaft must supply against the water's moment about the axis.
    torque_Nm: -orbit_m * (force[0] * tangent[0] + force[1] * tangent[1]),
    drag_W: dragForce * speed,
  };
}

// Average over one revolution. An even, uniform grid keeps the half-turn
// symmetry exact.
export function rotorMean(setup: RotorSetup, steps = 360) {
  const omega = setup.rpm * rpmRad;
  let fx = 0,
    fy = 0,
    torque = 0,
    dissipated = 0,
    peakAlpha = 0,
    peakBeta = 0;
  for (let k = 0; k < steps; k++) {
    const b = bladeForce(setup, (2 * Math.PI * k) / steps);
    fx += b.force[0];
    fy += b.force[1];
    torque += b.torque_Nm;
    dissipated += b.drag_W;
    peakAlpha = Math.max(peakAlpha, Math.abs(b.alpha));
    peakBeta = Math.max(peakBeta, Math.abs(b.beta));
  }
  const scale = setup.blades / steps;
  const thrust: Vec = [fx * scale, fy * scale];
  return {
    thrust,
    thrust_N: Math.hypot(thrust[0], thrust[1]),
    bearing_rad: Math.atan2(thrust[1], thrust[0]),
    torque_Nm: torque * scale,
    shaft_W: torque * scale * omega,
    drag_W: dissipated * scale,
    thrust_W: thrust[0] * setup.ship_m_s,
    peakAlpha,
    peakBeta,
  };
}

// Momentum theory for the same thrust through the rotor's swept rectangle
// (orbit diameter × blade span): the power an ideal actuator would spend on
// the induced flow that this blade-element model leaves out.
export function inducedPower_W(thrust_N: number, ship_m_s: number) {
  if (!(thrust_N > 0)) return 0;
  const swept = 2 * orbit_m * span_m;
  const induced =
    (-ship_m_s + Math.sqrt(ship_m_s ** 2 + (2 * thrust_N) / (rho * swept))) / 2;
  return thrust_N * induced;
}

const setupOf = (p: Params): RotorSetup => ({
  rpm: p.rpm,
  pitch: p.pitch,
  steer_rad: p.steer * rad,
  ship_m_s: p.ship,
  blades: p.blades,
});

const degrees = (x: number) => x / rad;
// Rounding noise from the orbit sum should not show as −0.0 on a reading.
const tidy = (x: number) => (Math.abs(x) < 1e-9 ? 0 : x);
const bearing_deg = (mean: { thrust_N: number; bearing_rad: number }) =>
  mean.thrust_N > 1e-6 ? tidy(degrees(mean.bearing_rad)) : 0;
const turn = (v: Vec, angle: number): Vec => rotate([v], angle)[0];

export const cycloidalPropeller: Bench = {
  id: "cycloidal-propeller",
  name: "Cycloidal propeller",
  family: "Propulsion",
  question:
    "How does a ring of vertical blades push a tug in any direction without turning the rotor's axis?",
  summary:
    "Move the steering centre around the rotor and watch each blade change pitch once per turn. The thrust arrow follows a quarter turn behind, and a half-turn shift reverses it.",
  source: {
    label: "Voith · Ernst Schneider",
    url: "https://www.voith.com/corp-en/ernst-schneider.html",
  },
  limits: [
    "Quasi-steady blade elements only. The flow the rotor induces through itself is left out, so thrust is overestimated and shaft power counts blade drag alone. One reading shows the momentum-theory power an ideal rotor would add for the same thrust.",
    "Blade size, lift slope, the lift cap of 1.2 and the drag law are assumed. Past the stall angle the lift is capped, not modelled.",
    "Blades do not shade one another, and the torque needed to swing each blade about its own axis is ignored.",
    "The pitch law is the ideal one, with every blade normal through one steering centre. Real linkages only approximate it.",
  ],
  controls: [
    {
      title: "Rotor",
      items: [
        control("rpm", "Rotor speed", 60, 0, 90, "rpm", 5),
        control("blades", "Blades", 5, 4, 6),
      ],
    },
    {
      title: "Steering centre",
      items: [
        control(
          "pitch",
          "Offset from the axis",
          0.25,
          0,
          0.8,
          "× radius",
          0.05,
        ),
        control("steer", "Bearing", 90, 0, 360, "°", 5),
      ],
    },
    {
      title: "Water",
      items: [control("ship", "Hull speed ahead", 0, 0, 8, "m/s", 0.5)],
    },
  ],
  solve(p) {
    const setup = setupOf(p);
    const mean = rotorMean(setup);
    const bladeSpeed = p.rpm * rpmRad * orbit_m;
    return {
      readings: [
        {
          label: "Mean thrust",
          value: mean.thrust_N / 1000,
          unit: "kN",
          digits: 1,
        },
        {
          label: "Thrust bearing",
          value: bearing_deg(mean),
          unit: "°",
          digits: 1,
        },
        {
          label: "Thrust ahead",
          value: tidy(mean.thrust[0] / 1000),
          unit: "kN",
          digits: 1,
        },
        {
          label: "Thrust to port",
          value: tidy(mean.thrust[1] / 1000),
          unit: "kN",
          digits: 1,
        },
        {
          label: "Shaft power",
          value: mean.shaft_W / 1000,
          unit: "kW",
          digits: 1,
        },
        {
          label: "Shaft torque",
          value: mean.torque_Nm / 1000,
          unit: "kN·m",
          digits: 2,
        },
        {
          label: "Thrust power",
          value: mean.thrust_W / 1000,
          unit: "kW",
          digits: 1,
        },
        {
          label: "Induced-flow power left out",
          value: inducedPower_W(mean.thrust_N, p.ship) / 1000,
          unit: "kW",
          digits: 1,
        },
        {
          label: "Largest blade pitch",
          value: degrees(mean.peakBeta),
          unit: "°",
          digits: 1,
        },
        {
          label: "Largest angle of attack",
          value: degrees(mean.peakAlpha),
          unit: "°",
          digits: 1,
        },
        { label: "Blade speed", value: bladeSpeed, unit: "m/s", digits: 2 },
        {
          label: "Hull speed over blade speed",
          value: bladeSpeed > 0 ? p.ship / bladeSpeed : 0,
          unit: "",
          digits: 3,
        },
      ],
      warning:
        p.ship > 0 && mean.shaft_W < 0
          ? "The hull outruns the pitch. The water drives the rotor, which brakes the hull."
          : mean.peakAlpha > stallAngle
            ? `Blades pass the assumed stall angle of ${degrees(stallAngle).toFixed(1)}° on part of the orbit. Lift is capped there.`
            : undefined,
    };
  },
  plots(p) {
    const setup = setupOf(p);
    const azimuths = Array.from({ length: 73 }, (_, i) => i * 5);
    const orbit = azimuths.map((x) => bladeForce(setup, x * rad));
    const bearings = Array.from({ length: 73 }, (_, i) => i * 5);
    const steered = bearings.map((x) =>
      rotorMean({ ...setup, steer_rad: x * rad }, 120),
    );
    const offsets = Array.from({ length: 41 }, (_, i) => i * 0.02);
    const pitched = offsets.map((x) => rotorMean({ ...setup, pitch: x }, 120));
    return [
      {
        title: "One blade around the orbit",
        axis: "Blade azimuth (°)",
        unit: "°",
        lines: [
          {
            label: "Pitch",
            points: orbit.map((b, i) => ({
              x: azimuths[i],
              y: degrees(b.beta),
            })),
          },
          {
            label: "Angle of attack",
            points: orbit.map((b, i) => ({
              x: azimuths[i],
              y: degrees(b.alpha),
            })),
          },
        ],
      },
      {
        title: "Thrust as the steering centre goes round",
        axis: "Bearing (°)",
        unit: "kN",
        lines: [
          {
            label: "Ahead",
            points: steered.map((m, i) => ({
              x: bearings[i],
              y: tidy(m.thrust[0] / 1000),
            })),
          },
          {
            label: "To port",
            points: steered.map((m, i) => ({
              x: bearings[i],
              y: tidy(m.thrust[1] / 1000),
            })),
          },
        ],
        marker: { x: p.steer, label: "Now" },
      },
      {
        title: "Mean thrust against offset",
        axis: "Offset (× radius)",
        unit: "kN",
        lines: [
          {
            label: "Thrust",
            points: pitched.map((m, i) => ({
              x: offsets[i],
              y: m.thrust_N / 1000,
            })),
          },
          {
            // Small-offset limit in still water: N·½ρ(ωR)²·S·slope·offset / 2.
            label: "Linear (rest)",
            points: offsets.map((x) => ({
              x,
              y:
                (p.blades *
                  0.5 *
                  rho *
                  (p.rpm * rpmRad * orbit_m) ** 2 *
                  bladeArea_m2 *
                  liftSlope *
                  x) /
                2000,
            })),
          },
        ],
        marker: { x: p.pitch, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const setup = setupOf(p);
    const mean = rotorMean(setup);
    const hub: Vec = [-38, -8],
      radius = 29;
    const turns = Math.round(p.rpm / 30);
    const spin = 2 * Math.PI * phase * turns;
    const centre = polar(p.pitch * radius, setup.steer_rad, hub);
    // Blunt leading edge at +x, sharp trailing edge.
    const foil: Vec[] = [
      [7, 0],
      [5.6, 1.5],
      [2, 2.1],
      [-7, 0],
      [2, -2.1],
      [5.6, -1.5],
    ];
    // Arrows are scaled to the dynamic pressure at the present blade or hull
    // speed, so the pattern stays readable at any rotor speed: a blade at
    // the lift cap spans 16 units. The headline carries the size in kN.
    const fastest = Math.max(p.rpm * rpmRad * orbit_m, p.ship);
    const perNewton =
      fastest > 0
        ? 16 / (0.5 * rho * fastest ** 2 * bladeArea_m2 * liftCap)
        : 0;
    const shapes: Shape[] = [
      arc(hub, radius, 0, 2 * Math.PI, { stroke: "muted", dash: true }),
      circle(hub, 2, { fill: "metal" }),
      line([hub, centre], { stroke: "accent", width: 1 }),
    ];
    for (let i = 0; i < p.blades; i++) {
      const theta = spin + (2 * Math.PI * i) / p.blades;
      const at = polar(radius, theta, hub);
      const b = bladeForce(setup, theta);
      shapes.push(
        // The blade's normal runs to the steering centre.
        line([at, centre], { stroke: "muted", opacity: 0.45, width: 0.6 }),
        polygon(
          rotate(foil, theta + Math.PI / 2 + b.beta).map(([x, y]): Vec => [
            x + at[0],
            y + at[1],
          ]),
          { fill: "accent" },
        ),
        {
          type: "arrow",
          from: at,
          to: [at[0] + b.force[0] * perNewton, at[1] + b.force[1] * perNewton],
          tone: "fluid",
        },
      );
    }
    shapes.push(circle(centre, 1.8, { fill: "accent" }));
    // Mean thrust on the hull, drawn from the rotor axis.
    // Half the scale of the blade arrows, held inside the frame.
    const length = Math.min(34, (mean.thrust_N * perNewton) / 2);
    const tip = turn([length, 0], mean.bearing_rad);
    shapes.push({
      type: "arrow",
      from: hub,
      to: [hub[0] + tip[0], hub[1] + tip[1]],
      tone: "force",
    });
    // Water passing the hull.
    const pass = Math.round(p.ship / 2);
    if (pass > 0)
      for (const y of [-52, 42])
        shapes.push(
          ...tracers(
            [
              [96, y],
              [-96, y],
            ],
            8,
            phase * pass,
            "fluid",
            0.9,
          ),
        );
    shapes.push(
      text(
        [0, 51],
        `${(mean.thrust_N / 1000).toFixed(1)} kN at ${bearing_deg(mean).toFixed(0)}° for ${(mean.shaft_W / 1000).toFixed(0)} kW`,
        "force",
        6,
      ),
      text([94, 22], "steering centre", "accent", 4.5, "end"),
      text(
        [94, 15],
        `${p.pitch.toFixed(2)} × radius at ${p.steer}°`,
        "accent",
        4.5,
        "end",
      ),
      text([94, 2], "yellow: mean thrust", "force", 4.5, "end"),
      text([94, -5], "blue: force on each blade", "fluid", 4.5, "end"),
      text([94, -18], `${p.rpm} rpm, ${p.blades} blades`, "muted", 4.5, "end"),
      text(
        [94, -25],
        p.ship > 0 ? `water passes at ${p.ship} m/s` : "still water",
        "muted",
        4.5,
        "end",
      ),
      text([94, -38], "ahead →", "muted", 4.5, "end"),
    );
    return shapes;
  },
  checks(p) {
    const setup = setupOf(p);
    const mean = rotorMean(setup);
    // The survey's case at fixed inputs: 60 rpm, offset 0.25, still water,
    // with this bench's bearing and blade count.
    const still = { ...setup, rpm: 60, pitch: 0.25, ship_m_s: 0 };
    const one = rotorMean(still),
      other = rotorMean({ ...still, steer_rad: still.steer_rad + Math.PI });
    // Zero offset: every blade drags at CD = 0.015 and no lift survives.
    const flat = rotorMean({ ...setup, pitch: 0, ship_m_s: 0 });
    const flatClosed =
      p.blades *
      0.5 *
      rho *
      (p.rpm * rpmRad * orbit_m) ** 3 *
      bladeArea_m2 *
      drag.cd0;
    // Lift pattern is odd about the steering centre's bearing and drag is
    // even, so in still water the thrust sits a quarter turn behind it.
    const lag =
      Math.atan2(
        Math.sin(one.bearing_rad - still.steer_rad),
        Math.cos(one.bearing_rad - still.steer_rad),
      ) / rad;
    const kN = (v: Vec) =>
      `(${(v[0] / 1000).toFixed(2)}, ${(v[1] / 1000).toFixed(2)}) kN`;
    return [
      check(
        "In still water with symmetric inflow, shifting the pitch schedule by half a turn reverses mean thrust",
        one.thrust_N > 0 &&
          Math.hypot(
            one.thrust[0] + other.thrust[0],
            one.thrust[1] + other.thrust[1],
          ) <
            1e-9 * one.thrust_N,
        `At 60 rpm and offset 0.25, bearing ${p.steer}° gives ${kN(one.thrust)} and bearing ${p.steer + 180}° gives ${kN(other.thrust)}.`,
      ),
      check(
        "Shaft power equals thrust power plus the power the blades' drag dissipates",
        near(mean.shaft_W, mean.thrust_W + mean.drag_W, 1e-9, 1e-6),
        `${(mean.shaft_W / 1000).toFixed(3)} kW at the shaft against ${(mean.thrust_W / 1000).toFixed(3)} + ${(mean.drag_W / 1000).toFixed(3)} kW.`,
      ),
      check(
        "With the steering centre on the axis there is no thrust, yet the rotor still absorbs power",
        flat.thrust_N <= 1e-9 * Math.max(1, flatClosed) &&
          near(flat.shaft_W, flatClosed, 1e-9, 1e-9),
        `Orbit average ${(flat.shaft_W / 1000).toFixed(3)} kW against ${p.blades} × ½ρ(ωR)³·S·CD₀ = ${(flatClosed / 1000).toFixed(3)} kW at ${p.rpm} rpm, with ${flat.thrust_N.toFixed(6)} N of thrust.`,
      ),
      check(
        "In still water the thrust acts a quarter turn behind the steering centre",
        Math.abs(lag + 90) < 1e-6,
        `Thrust bearing minus steering bearing is ${lag.toFixed(4)}° at 60 rpm and offset 0.25, from the sum round the orbit.`,
      ),
    ];
  },
};

export { setupOf as cycloidalSetup };
