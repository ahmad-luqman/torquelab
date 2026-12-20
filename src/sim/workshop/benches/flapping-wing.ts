import { rad } from "../../common";
import { arc, circle, line, polygon, rotate, text } from "../shapes";
import {
  check,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
  type Vec,
} from "../types";

// Quasi-steady strip theory. Each strip of each wing is treated as a small
// steady wing in the flow it sees at that instant: flight speed plus its own
// flapping velocity. Unsteady lift (wake memory, added mass, leading-edge
// vortices) is left out, so thrust here shows trends, not magnitudes.
//
// The wing is a plain rectangle about the size of a large bird model, and
// every dimension and coefficient is assumed.
const rho = 1.225, // kg/m³
  halfSpan_m = 1,
  chord_m = 0.25,
  aspect = (2 * halfSpan_m) / chord_m,
  // Lift: slope 2π·AR / (AR + 2) per radian, written as (slope / 2)·sin 2α
  // and capped at ±1.2. Drag: CD = 0.02 + 1.6·sin²α.
  liftSlope = (2 * Math.PI * aspect) / (aspect + 2),
  liftCap = 1.2,
  cd0 = 0.02,
  cd90 = 1.6,
  strips = 10;

export const wingStallAngle = 0.5 * Math.asin((2 * liftCap) / liftSlope);

export const sectionLift = (alpha: number) =>
  Math.max(-liftCap, Math.min(liftCap, (liftSlope / 2) * Math.sin(2 * alpha)));
export const sectionDrag = (alpha: number) => cd0 + cd90 * Math.sin(alpha) ** 2;

export type WingMotion = {
  speed_m_s: number;
  frequency_Hz: number;
  flap_rad: number; // flap amplitude of the right wing
  leftScale: number; // left wing's flap amplitude over the right wing's
  twist_rad: number; // twist amplitude at the tip, growing linearly from 0
  phase_rad: number; // twist leads the flap angle by this much
  incidence_rad: number; // fixed pitch of the whole wing
};

type Vec3 = [number, number, number];

// Flap angle and rate of one wing. side is +1 for the left wing and −1 for
// the right.
function stroke(m: WingMotion, side: 1 | -1, cycle: number) {
  const amplitude = m.flap_rad * (side > 0 ? m.leftScale : 1);
  const angle = 2 * Math.PI * cycle;
  return {
    phi: amplitude * Math.sin(angle),
    phiDot: amplitude * 2 * Math.PI * m.frequency_Hz * Math.cos(angle),
  };
}

// Force on one strip of area `area` at distance r from the hinge, in the
// strip's own plane: `along` the flight direction and `up` the wing normal.
export function stripForce(
  m: WingMotion,
  side: 1 | -1,
  cycle: number,
  r: number,
  area: number,
) {
  const { phiDot } = stroke(m, side, cycle);
  const theta =
    m.incidence_rad +
    m.twist_rad *
      (r / halfSpan_m) *
      Math.sin(2 * Math.PI * cycle + m.phase_rad);
  // Air velocity relative to the strip, along x and along the normal.
  const wx = -m.speed_m_s,
    wn = -r * phiDot;
  const speed = Math.hypot(wx, wn);
  if (!(speed > 1e-12))
    return { theta, wx, wn, speed: 0, alpha: 0, along: 0, up: 0, drag: 0 };
  const fx = wx / speed,
    fn = wn / speed;
  // Angle of attack, positive when the wind meets the lower surface.
  const alpha = Math.atan2(
    fn * Math.cos(theta) - fx * Math.sin(theta),
    -(fx * Math.cos(theta) + fn * Math.sin(theta)),
  );
  const q = 0.5 * rho * speed * speed * area;
  const lift = q * sectionLift(alpha),
    drag = q * sectionDrag(alpha);
  // Lift acts across the relative wind, drag along it.
  return {
    theta,
    wx,
    wn,
    speed,
    alpha,
    along: lift * fn + drag * fx,
    up: -lift * fx + drag * fn,
    drag,
  };
}

// One wing at one moment of the cycle. Axes: x ahead, y to the left, z up.
// The side enters only through the wing's geometry, so any cancellation
// between the two wings is a result of the sums, not an assumption.
export function wingInstant(m: WingMotion, side: 1 | -1, cycle: number) {
  const { phi, phiDot } = stroke(m, side, cycle);
  const span: Vec3 = [0, side * Math.cos(phi), Math.sin(phi)],
    normal: Vec3 = [0, -side * Math.sin(phi), Math.cos(phi)];
  const force: Vec3 = [0, 0, 0];
  let roll_Nm = 0,
    flap_W = 0,
    drag_W = 0,
    normal_N = 0,
    alphaTip = 0;
  for (let k = 0; k < strips; k++) {
    const r = ((k + 0.5) / strips) * halfSpan_m;
    const f = stripForce(m, side, cycle, r, (chord_m * halfSpan_m) / strips);
    const strip: Vec3 = [
      f.along + f.up * normal[0],
      f.up * normal[1],
      f.up * normal[2],
    ];
    force[0] += strip[0];
    force[1] += strip[1];
    force[2] += strip[2];
    // Roll moment about the flight axis: x component of r·span × force.
    roll_Nm += r * (span[1] * strip[2] - span[2] * strip[1]);
    flap_W += -f.up * r * phiDot;
    drag_W += f.drag * f.speed;
    normal_N += f.up;
    if (k === strips - 1) alphaTip = f.alpha;
  }
  return { phi, phiDot, force, roll_Nm, flap_W, drag_W, normal_N, alphaTip };
}

// Averages over one flap cycle, on an even uniform grid.
export function flapCycle(m: WingMotion, steps = 60) {
  const mean = {
    thrust_N: 0,
    lateral_N: 0,
    lift_N: 0,
    roll_Nm: 0,
    flap_W: 0,
    drag_W: 0,
  };
  let peakSingleLateral_N = 0,
    peakNormal_N = 0,
    peakLateral_N = 0,
    peakAlpha = 0;
  for (let i = 0; i < steps; i++) {
    const left = wingInstant(m, 1, i / steps),
      right = wingInstant(m, -1, i / steps);
    mean.thrust_N += (left.force[0] + right.force[0]) / steps;
    mean.lateral_N += (left.force[1] + right.force[1]) / steps;
    mean.lift_N += (left.force[2] + right.force[2]) / steps;
    mean.roll_Nm += (left.roll_Nm + right.roll_Nm) / steps;
    mean.flap_W += (left.flap_W + right.flap_W) / steps;
    mean.drag_W += (left.drag_W + right.drag_W) / steps;
    peakSingleLateral_N = Math.max(
      peakSingleLateral_N,
      Math.abs(left.force[1]),
      Math.abs(right.force[1]),
    );
    peakNormal_N = Math.max(
      peakNormal_N,
      Math.abs(left.normal_N),
      Math.abs(right.normal_N),
    );
    peakLateral_N = Math.max(
      peakLateral_N,
      Math.abs(left.force[1] + right.force[1]),
    );
    peakAlpha = Math.max(
      peakAlpha,
      Math.abs(left.alphaTip),
      Math.abs(right.alphaTip),
    );
  }
  const thrust_W = mean.thrust_N * m.speed_m_s;
  return {
    ...mean,
    peakSingleLateral_N,
    peakNormal_N,
    peakLateral_N,
    peakAlpha,
    thrust_W,
    efficiency: mean.flap_W > 0 && thrust_W > 0 ? thrust_W / mean.flap_W : 0,
  };
}

const motionOf = (p: Params): WingMotion => ({
  speed_m_s: p.speed,
  frequency_Hz: p.freq,
  flap_rad: p.flap * rad,
  leftScale: p.left / 100,
  twist_rad: p.twist * rad,
  phase_rad: p.phase * rad,
  incidence_rad: p.pitch * rad,
});

const tidy = (x: number) => (Math.abs(x) < 1e-9 ? 0 : x);

export const flappingWing: Bench = {
  id: "flapping-wing",
  name: "Flapping-wing aircraft",
  family: "Propulsion",
  question:
    "Why must a flapping wing twist in time with its stroke to pull itself forward?",
  summary:
    "Change when the wing twists relative to its upstroke and downstroke and watch the thrust come and go. Then weaken one wing and see the sideways forces stop cancelling.",
  source: {
    label: "ICAS 2012 · SmartBird paper",
    url: "https://www.icas.org/icas_archive/ICAS2012/PAPERS/053.PDF#page=3",
  },
  limits: [
    "Quasi-steady forces only. Quantitative thrust needs unsteady aerodynamic data: wake memory, added mass and leading-edge vortices are all missing here.",
    "The wing is a rigid rectangle hinged at the body, with a twist that grows linearly to the tip. It is not a model of SmartBird’s wing.",
    "Wing size, lift slope, the lift cap of 1.2 and the drag law are assumed. Past the stall angle the lift is capped, not modelled.",
    "Flapping power counts aerodynamic work only. Wing inertia, the torsion drive and gearbox losses are left out.",
  ],
  controls: [
    {
      title: "Flight",
      items: [
        control("speed", "Airspeed", 5, 0, 12, "m/s", 0.5),
        control("freq", "Flapping frequency", 2, 0, 5, "Hz", 0.1),
        control("pitch", "Wing incidence", 6, -4, 14, "°"),
      ],
    },
    {
      title: "Stroke and twist",
      items: [
        control("flap", "Flap amplitude", 20, 0, 40, "°"),
        control("twist", "Twist at the tip", 35, 0, 50, "°"),
        control("phase", "Twist leads flap by", 90, -180, 180, "°", 5),
      ],
    },
    {
      title: "Symmetry",
      items: [control("left", "Left wing amplitude", 100, 50, 150, "%", 5)],
    },
  ],
  solve(p) {
    const m = motionOf(p);
    const c = flapCycle(m);
    const tipSpeed = m.flap_rad * 2 * Math.PI * m.frequency_Hz * halfSpan_m;
    return {
      readings: [
        { label: "Mean thrust", value: tidy(c.thrust_N), unit: "N", digits: 2 },
        { label: "Mean lift", value: tidy(c.lift_N), unit: "N", digits: 2 },
        {
          label: "Mean lateral force",
          value: tidy(c.lateral_N),
          unit: "N",
          digits: 3,
        },
        {
          label: "Peak lateral force, one wing",
          value: c.peakSingleLateral_N,
          unit: "N",
          digits: 2,
        },
        {
          label: "Peak lateral force, both wings",
          value: tidy(c.peakLateral_N),
          unit: "N",
          digits: 3,
        },
        {
          label: "Mean roll moment",
          value: tidy(c.roll_Nm),
          unit: "N·m",
          digits: 3,
        },
        { label: "Flapping power", value: c.flap_W, unit: "W", digits: 2 },
        { label: "Thrust power", value: c.thrust_W, unit: "W", digits: 2 },
        {
          label: "Thrust over flapping power",
          value: 100 * c.efficiency,
          unit: "%",
          digits: 1,
        },
        {
          label: "Peak tip angle of attack",
          value: c.peakAlpha / rad,
          unit: "°",
          digits: 1,
        },
        {
          label: "Peak tip stroke speed",
          value: tipSpeed,
          unit: "m/s",
          digits: 2,
        },
        {
          label: "Reduced frequency",
          value: p.speed > 0 ? (Math.PI * p.freq * chord_m) / p.speed : 0,
          unit: "",
          digits: 3,
        },
      ],
      warning:
        c.peakAlpha > wingStallAngle
          ? `The tip passes the assumed stall angle of ${(wingStallAngle / rad).toFixed(1)}°. Lift is capped there, and quasi-steady forces are least reliable.`
          : undefined,
    };
  },
  plots(p) {
    const m = motionOf(p);
    const moments = Array.from({ length: 61 }, (_, i) => i / 60);
    const both = moments.map((x) => {
      const left = wingInstant(m, 1, x),
        right = wingInstant(m, -1, x);
      return [0, 1, 2].map((k) => tidy(left.force[k] + right.force[k]));
    });
    const phases = Array.from({ length: 61 }, (_, i) => -180 + i * 6);
    const timed = phases.map((x) =>
      flapCycle({ ...m, phase_rad: x * rad }, 30),
    );
    return [
      {
        title: "Forces through one flap cycle",
        axis: "Cycle",
        unit: "N",
        lines: [
          {
            label: "Thrust",
            points: both.map((f, i) => ({ x: moments[i], y: f[0] })),
          },
          {
            label: "Lift",
            points: both.map((f, i) => ({ x: moments[i], y: f[2] })),
          },
          {
            label: "Lateral",
            points: both.map((f, i) => ({ x: moments[i], y: f[1] })),
          },
        ],
      },
      {
        title: "Mean force against twist timing",
        axis: "Twist leads flap by (°)",
        unit: "N",
        lines: [
          {
            label: "Thrust",
            points: timed.map((c, i) => ({ x: phases[i], y: c.thrust_N })),
          },
          {
            label: "Lift",
            points: timed.map((c, i) => ({ x: phases[i], y: c.lift_N })),
          },
        ],
        marker: { x: p.phase, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const m = motionOf(p);
    const mean = flapCycle(m);
    const cycles = p.freq > 0 ? Math.max(1, Math.round(p.freq)) : 0;
    const now = (phase * cycles) % 1;
    const left = wingInstant(m, 1, now),
      right = wingInstant(m, -1, now);
    const body: Vec = [-42, -2],
      reach = 34;
    // The largest wing force of the cycle spans 24 scene units, so arrows
    // show how the force varies. The headline carries the sizes in newtons.
    const perNewton = mean.peakNormal_N > 1e-9 ? 24 / mean.peakNormal_N : 0;
    const shapes: Shape[] = [];
    // Front view, seen from behind: left wing on the left.
    for (const [wing, side] of [
      [left, -1],
      [right, 1],
    ] as const) {
      const amplitude = m.flap_rad * (side < 0 ? m.leftScale : 1);
      const mid: Vec = [
        body[0] + side * 0.6 * reach * Math.cos(wing.phi),
        body[1] + 0.6 * reach * Math.sin(wing.phi),
      ];
      // The force normal to the wing, and its sideways part.
      const push: Vec = [
        -side * Math.sin(wing.phi) * wing.normal_N * perNewton,
        Math.cos(wing.phi) * wing.normal_N * perNewton,
      ];
      shapes.push(
        arc(
          body,
          reach,
          side > 0 ? -amplitude : Math.PI - amplitude,
          side > 0 ? amplitude : Math.PI + amplitude,
          { stroke: "muted", dash: true },
        ),
        line(
          [
            body,
            [
              body[0] + side * reach * Math.cos(wing.phi),
              body[1] + reach * Math.sin(wing.phi),
            ],
          ],
          { stroke: "accent", width: 2.6 },
        ),
        {
          type: "arrow",
          from: mid,
          to: [mid[0] + push[0], mid[1] + push[1]],
          tone: "force",
        },
        line(
          [
            [mid[0], mid[1] - 1.5],
            [mid[0] + push[0], mid[1] - 1.5],
          ],
          { stroke: "hot", width: 1.4 },
        ),
      );
    }
    shapes.push(
      circle(body, 4.5, { fill: "metal" }),
      text([body[0], -40], "seen from behind", "muted", 4),
      text([body[0] - 44, -40], "left", "muted", 4),
      text([body[0] + 44, -40], "right", "muted", 4),
      text([body[0], -48], "yellow: force on each wing", "force", 4),
      text([body[0], -55], "red: its sideways part", "hot", 4),
    );
    // Section of the right wing at 70% span, flying to the left.
    const r = 0.7 * halfSpan_m;
    const f = stripForce(m, -1, now, r, chord_m * halfSpan_m);
    const at: Vec = [58, -6 + 30 * r * right.phi];
    const foil: Vec[] = [
      [-14, 0],
      [-10, 2.4],
      [-3, 3.2],
      [14, 0],
      [-3, -1.5],
      [-10, -1.5],
    ];
    // The strip stands for the whole wing's area; keep its arrow in frame.
    const size = Math.hypot(f.along, f.up) * perNewton;
    const perStrip = size > 28 ? (perNewton * 28) / size : perNewton;
    const nose = rotate([[-16, 0]], -f.theta)[0];
    const tip: Vec = [at[0] + nose[0], at[1] + nose[1]];
    shapes.push(
      line(
        [
          [at[0], -6 - 30 * r * m.flap_rad],
          [at[0], -6 + 30 * r * m.flap_rad],
        ],
        { stroke: "muted", dash: true },
      ),
      polygon(
        rotate(foil, -f.theta).map(([x, y]): Vec => [x + at[0], y + at[1]]),
        { fill: "accent" },
      ),
      // Force on the strip: tilted forward when the stroke makes thrust.
      {
        type: "arrow",
        from: at,
        to: [at[0] - f.along * perStrip, at[1] + f.up * perStrip],
        tone: "force",
      },
      text([58, -40], "section at 70% span", "muted", 4),
      text([58, -48], "flying to the left", "muted", 4),
      text([58, -55], "purple: relative wind", "gas", 4),
    );
    if (f.speed > 0.05)
      shapes.push({
        type: "arrow",
        from: [tip[0] + (20 * f.wx) / f.speed, tip[1] - (20 * f.wn) / f.speed],
        to: tip,
        tone: "gas",
      });
    shapes.push(
      text(
        [0, 51],
        `thrust ${mean.thrust_N.toFixed(2)} N, lift ${mean.lift_N.toFixed(2)} N, sideways up to ${mean.peakLateral_N.toFixed(2)} N`,
        "force",
        5.5,
      ),
    );
    return shapes;
  },
  checks(p) {
    const m = motionOf(p);
    const c = flapCycle(m);
    // The survey's case at fixed inputs: 5 m/s, 2 Hz, 20° of flap and 6° of
    // incidence on both wings, with this bench's twist and timing.
    const mirrored = flapCycle({
      ...m,
      speed_m_s: 5,
      frequency_Hz: 2,
      flap_rad: 20 * rad,
      incidence_rad: 6 * rad,
      leftScale: 1,
    });
    // No flapping and no twist: a fixed wing at the set incidence.
    const fixed = flapCycle({ ...m, flap_rad: 0, twist_rad: 0 });
    const q = 0.5 * rho * m.speed_m_s ** 2 * 2 * halfSpan_m * chord_m;
    const steadyLift = q * sectionLift(m.incidence_rad),
      steadyDrag = q * sectionDrag(m.incidence_rad);
    // Trading the two wings' motions is the same as looking in a mirror.
    const swapped = flapCycle({
      ...m,
      flap_rad: m.flap_rad * m.leftScale,
      leftScale: m.leftScale > 0 ? 1 / m.leftScale : 1,
    });
    return [
      check(
        "Mirror left and right motions in symmetric air. Lateral forces should cancel",
        mirrored.peakSingleLateral_N > 0 &&
          mirrored.peakLateral_N < 1e-9 * mirrored.peakSingleLateral_N &&
          Math.abs(mirrored.roll_Nm) < 1e-9,
        `At 5 m/s and 2 Hz each wing alone pushes sideways by up to ${mirrored.peakSingleLateral_N.toFixed(3)} N. Summed at every instant, the two never exceed ${mirrored.peakLateral_N.toFixed(6)} N, and the mean roll moment is ${Math.abs(mirrored.roll_Nm).toFixed(6)} N·m.`,
      ),
      check(
        "Without flapping or twist the strips add up to a fixed wing’s lift and drag",
        near(fixed.lift_N, steadyLift, 1e-9, 1e-9) &&
          near(fixed.thrust_N, -steadyDrag, 1e-9, 1e-9),
        `Strip sum ${fixed.lift_N.toFixed(4)} N of lift and ${(-fixed.thrust_N).toFixed(4)} N of drag against ½ρV²·S·CL = ${steadyLift.toFixed(4)} N and ½ρV²·S·CD = ${steadyDrag.toFixed(4)} N at ${p.pitch}°.`,
      ),
      check(
        "Flapping power equals thrust power plus the power drag dissipates",
        near(c.flap_W, c.thrust_W + c.drag_W, 1e-9, 1e-9),
        `${c.flap_W.toFixed(4)} W into the stroke against ${c.thrust_W.toFixed(4)} + ${c.drag_W.toFixed(4)} W.`,
      ),
      check(
        "Trading the two wings’ motions mirrors the lateral force and the roll moment",
        near(swapped.lateral_N, -c.lateral_N, 1e-9, 1e-9) &&
          near(swapped.roll_Nm, -c.roll_Nm, 1e-9, 1e-9) &&
          near(swapped.thrust_N, c.thrust_N, 1e-9, 1e-9),
        `Lateral ${tidy(c.lateral_N).toFixed(4)} N and roll ${tidy(c.roll_Nm).toFixed(4)} N·m become ${tidy(swapped.lateral_N).toFixed(4)} N and ${tidy(swapped.roll_Nm).toFixed(4)} N·m, with thrust unchanged at ${c.thrust_N.toFixed(4)} N.`,
      ),
    ];
  },
};

export { motionOf as wingMotion, halfSpan_m, chord_m };
