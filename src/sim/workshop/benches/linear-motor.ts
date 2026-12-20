import { arrow, circle, line, rect, text } from "../shapes";
import {
  check,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
  type Vec,
} from "../types";

// A long-stator linear synchronous motor: a three-phase winding in the
// track and a carriage with permanent magnets. It is a rotary PM machine
// unrolled, so the dq equations carry over with the pole pitch τ in place
// of the pole-pair count: electrical speed ωe = π·v/τ.
//
//   synchronous speed   v = 2·τ·f
//   flux linkage        λ = kw·N·(2/π)·B̂·τ·w      N turns under the carriage
//   back EMF (peak)     E = ωe·λ
//   thrust              F = 1.5·(π/τ)·λ·iq        circuit route
//                       F = ⟨B·K⟩·area            shear route
//
// The drive keeps the current on the q-axis (id = 0, no field weakening)
// and uses the largest iq inside the current and voltage limits, as the
// q-only controller in src/sim/pmDrive.ts does. Only the track section
// under the carriage is taken to be energised.
export type LinearMotor = {
  pitch_m: number; // pole pitch τ
  peak_T: number; // gap flux density, peak of the fundamental
  width_m: number; // active width across the track
  pairs: number; // pole pairs on the carriage
  turnsPerPair: number; // series turns per phase per pole pair
  R_ohm: number;
  L_H: number;
  bus_V: number; // DC link. The peak phase limit is bus/√3.
  limit_A: number; // peak phase current
};

// One slot per pole per phase, each slot's current spread over its slot
// pitch of τ/3: a uniform 60° belt, kw = sin 30° / (π/6) = 3/π.
export const beltFactor = 3 / Math.PI;
const beltPhase = [0, 2, 1, 0, 2, 1],
  beltSign = [1, -1, 1, -1, 1, -1];

export const synchronousSpeed = (pitch_m: number, hertz: number) =>
  2 * pitch_m * hertz;

export const linkage = (m: LinearMotor) =>
  beltFactor *
  m.turnsPerPair *
  m.pairs *
  (2 / Math.PI) *
  m.peak_T *
  m.pitch_m *
  m.width_m;

// Newtons per ampere of q-axis current.
export const thrustConstant = (m: LinearMotor) =>
  1.5 * (Math.PI / m.pitch_m) * linkage(m);

export const activeArea = (m: LinearMotor) =>
  m.width_m * 2 * m.pitch_m * m.pairs;

// Largest q-axis current the limits allow at carriage speed v, and the
// voltages and powers that go with it.
export function drivePoint(m: LinearMotor, speed: number, iq?: number) {
  const we = (Math.PI * speed) / m.pitch_m,
    E = we * linkage(m),
    X = we * m.L_H,
    R = m.R_ohm,
    A = R * R + X * X,
    limit_V = m.bus_V / Math.sqrt(3);
  // With no resistance at standstill nothing limits the current.
  const feasible =
    A > 0
      ? Math.max(
          0,
          (Math.sqrt(Math.max(0, A * limit_V ** 2 - (X * E) ** 2)) - R * E) / A,
        )
      : Infinity;
  const q = iq ?? Math.min(m.limit_A, feasible);
  const vd = -X * q,
    vq = R * q + E;
  return {
    iq_A: q,
    emf_V: E,
    vd_V: vd,
    vq_V: vq,
    phase_V: Math.hypot(vd, vq),
    limit_V,
    thrust_N: thrustConstant(m) * q,
    input_W: 1.5 * vq * q, // 1.5·(vd·id + vq·iq) with id = 0
    copper_W: 1.5 * R * q * q,
    voltageLimited: feasible < m.limit_A,
  };
}

// Speed at which the full current first needs the whole voltage.
export function cornerSpeed(m: LinearMotor) {
  const kE = (Math.PI / m.pitch_m) * linkage(m),
    kX = (Math.PI / m.pitch_m) * m.L_H,
    I = m.limit_A;
  const margin = m.bus_V ** 2 / 3 - (m.R_ohm * I) ** 2,
    linear = m.R_ohm * I * kE;
  return margin <= 0
    ? 0
    : margin /
        (Math.sqrt(linear ** 2 + (kE ** 2 + (kX * I) ** 2) * margin) + linear);
}

// Speed at which the back EMF alone equals the voltage limit.
export const topSpeed = (m: LinearMotor) =>
  m.bus_V / Math.sqrt(3) / ((Math.PI / m.pitch_m) * linkage(m));

// Phase currents for a magnet pole centred at `pole_m` along the track,
// with all the current on the q-axis. The axis of phase a is the centre
// of its coil, which runs from the first slot to the fourth: 2τ/3.
function phaseAmps(m: LinearMotor, pole_m: number, iq: number) {
  const theta = (Math.PI * (pole_m - (2 * m.pitch_m) / 3)) / m.pitch_m;
  return [0, 1, 2].map((k) => -iq * Math.sin(theta - (k * 2 * Math.PI) / 3));
}

// Current sheet of the track in slot s (six slots per pole pair), A/m.
const sheet = (m: LinearMotor, amps: number[], slot: number) => {
  const belt = ((slot % 6) + 6) % 6;
  return (
    (m.turnsPerPair * beltSign[belt] * amps[beltPhase[belt]]) / (m.pitch_m / 3)
  );
};

const nodes = [
    0, -0.5384693101056831, 0.5384693101056831, -0.906179845938664,
    0.906179845938664,
  ],
  weights = [
    0.5688888888888889, 0.4786286704993665, 0.4786286704993665,
    0.2369268850561891, 0.2369268850561891,
  ];

// Mean shear stress ⟨B·K⟩ under the carriage by five-point Gauss–Legendre
// quadrature over each slot of one pole pair, and the thrust it gives.
export function shearThrust(m: LinearMotor, iq: number, pole_m = 0) {
  const amps = phaseAmps(m, pole_m, iq),
    slot = m.pitch_m / 3;
  let integral = 0;
  for (let s = 0; s < 6; s++) {
    let field = 0;
    for (let i = 0; i < 5; i++) {
      const x = (s + 0.5 + nodes[i] / 2) * slot;
      field +=
        weights[i] * m.peak_T * Math.cos((Math.PI * (x - pole_m)) / m.pitch_m);
    }
    integral += sheet(m, amps, s) * field * (slot / 2);
  }
  const mean_Pa = integral / (2 * m.pitch_m);
  return { mean_Pa, thrust_N: mean_Pa * activeArea(m) };
}

// Speed of the travelling current sheet for balanced currents of the given
// frequency, from the phase of its fundamental at two instants.
export function waveSpeed(m: LinearMotor, hertz: number, dt = 1e-3) {
  const slot = m.pitch_m / 3;
  const phaseAt = (t: number) => {
    const amps = [0, 1, 2].map((k) =>
      Math.cos(2 * Math.PI * hertz * t - (k * 2 * Math.PI) / 3),
    );
    let re = 0,
      im = 0;
    for (let s = 0; s < 6; s++)
      for (let i = 0; i < 5; i++) {
        const x = (s + 0.5 + nodes[i] / 2) * slot,
          K = sheet(m, amps, s) * weights[i];
        re += K * Math.cos((Math.PI * x) / m.pitch_m);
        im += K * Math.sin((Math.PI * x) / m.pitch_m);
      }
    return Math.atan2(im, re);
  };
  let turn = phaseAt(dt) - phaseAt(0);
  turn -= 2 * Math.PI * Math.round(turn / (2 * Math.PI));
  return (turn * m.pitch_m) / (Math.PI * dt);
}

// A run from rest to the end of the track at the largest thrust the
// limits allow, against a constant running resistance. Fourth-order
// Runge–Kutta in time, with the last step cut at the end of the track.
export function accelerationRun(
  m: LinearMotor,
  mass_kg: number,
  track_m: number,
  drag_N: number,
) {
  const force = (v: number) => drivePoint(m, Math.max(0, v)).thrust_N;
  const accel = (v: number) => (force(v) - drag_N) / mass_kg;
  const points = [{ t: 0, x: 0, v: 0 }];
  const a0 = accel(0);
  let thrustWork_J = 0,
    electrical_J = 0,
    copper_J = 0;
  if (!(a0 > 0))
    return {
      points,
      stalled: true,
      time_s: 0,
      end_m_s: 0,
      thrustWork_J,
      electrical_J,
      copper_J,
    };
  let t = 0,
    x = 0,
    v = 0;
  const dt = Math.sqrt((2 * track_m) / a0) / 400;
  const add = (step: number, from: number, to: number) => {
    const before = drivePoint(m, from),
      after = drivePoint(m, to);
    thrustWork_J += 0.5 * step * (before.thrust_N * from + after.thrust_N * to);
    electrical_J += 0.5 * step * (before.input_W + after.input_W);
    copper_J += 0.5 * step * (before.copper_W + after.copper_W);
  };
  for (let i = 0; i < 40000 && x < track_m; i++) {
    const k1 = accel(v);
    if (k1 < 1e-7 * a0) break; // at terminal speed
    const k2 = accel(v + 0.5 * dt * k1),
      k3 = accel(v + 0.5 * dt * k2),
      k4 = accel(v + dt * k3);
    let nv = v + (dt * (k1 + 2 * k2 + 2 * k3 + k4)) / 6,
      nx = x + dt * v + (dt * dt * (k1 + k2 + k3)) / 6,
      step = dt;
    if (nx > track_m) {
      // Cut the step where the carriage reaches the end.
      step = (dt * (track_m - x)) / (nx - x);
      nv = v + (nv - v) * (step / dt);
      nx = track_m;
    }
    add(step, v, nv);
    t += step;
    x = nx;
    v = nv;
    points.push({ t, x, v });
  }
  if (x < track_m) {
    // The rest of the track is covered at a steady speed.
    const step = (track_m - x) / v;
    add(step, v, v);
    t += step;
    x = track_m;
    points.push({ t, x, v });
  }
  return {
    points,
    stalled: false,
    time_s: t,
    end_m_s: v,
    thrustWork_J,
    electrical_J,
    copper_J,
  };
}

// Assumed fixed geometry of the bench's motor.
const width_m = 0.1,
  pairs = 4,
  turnsPerPair = 18,
  inductance_H = 0.003;
const machineOf = (p: Params): LinearMotor => ({
  pitch_m: p.pitch / 1000,
  peak_T: p.field,
  width_m,
  pairs,
  turnsPerPair,
  R_ohm: p.res,
  L_H: inductance_H,
  bus_V: p.volts,
  limit_A: p.amps,
});

function compute(p: Params) {
  const m = machineOf(p);
  const speed = synchronousSpeed(m.pitch_m, p.freq);
  const point = drivePoint(m, speed);
  const run = accelerationRun(m, p.mass, p.track, p.drag);
  // Speed against distance on an even grid, for the plot.
  const grid = Array.from({ length: 81 }, (_, i) => (p.track * i) / 80);
  let j = 0;
  const profile = grid.map((x) => {
    if (run.stalled) return 0;
    while (j < run.points.length - 2 && run.points[j + 1].x < x) j++;
    const a = run.points[j],
      b = run.points[j + 1];
    return b.x > a.x ? a.v + ((b.v - a.v) * (x - a.x)) / (b.x - a.x) : a.v;
  });
  return {
    m,
    speed,
    point,
    run,
    grid,
    profile,
    shear: shearThrust(m, point.iq_A),
    corner: cornerSpeed(m),
    top: topSpeed(m),
  };
}
let memo: { key: string; value: ReturnType<typeof compute> } | undefined;
function state(p: Params) {
  const key = JSON.stringify(p);
  if (memo?.key !== key) memo = { key, value: compute(p) };
  return memo.value;
}

const fixed = (v: number, digits = 2) => v.toFixed(digits);

export const linearMotor: Bench = {
  id: "linear-motor",
  name: "Linear synchronous motor",
  family: "Motors and drives",
  question:
    "What sets the top speed of a linear motor carriage: the frequency, the voltage or the length of the track?",
  summary:
    "Raise the frequency and the travelling field moves faster, until the back EMF uses up the voltage and thrust fades. Then lengthen the track or lighten the carriage and see how fast it leaves the end when the drive's frequency follows it all the way.",
  source: {
    label: "MIT OpenCourseWare 6.685 · Electromagnetic forces",
    url: "https://ocw.mit.edu/courses/6-685-electric-machines-fall-2013/06deccf046b565a8295e5ada36b252df_MIT6_685F13_chapter1.pdf#page=2",
  },
  related: "pmsm",
  limits: [
    "The carriage is always in step with the travelling field. Loss of synchronism and position sensing are not modelled.",
    "The acceleration run assumes the drive raises its frequency in step with the carriage for as long as thrust remains, so the run can pass the speed set by the frequency control. That control only picks the operating point for the readings and the marker.",
    "Current stays on the q-axis with no field weakening, so thrust reaches zero where the back EMF meets the voltage limit.",
    "Only the track under the carriage is energised, and its resistance and 3 mH inductance are taken as constant. End effects, the normal force between track and carriage, and iron loss are left out.",
    "The 100 mm width, four pole pairs, 18 turns per pole pair and 3 mH are assumed, illustrative values. Running resistance is a constant force.",
  ],
  controls: [
    {
      title: "Drive",
      items: [
        control("freq", "Supply frequency", 60, 0, 250, "Hz"),
        control("volts", "DC link voltage", 300, 100, 600, "V", 10),
        control("amps", "Current limit (peak)", 50, 10, 100, "A"),
      ],
    },
    {
      title: "Motor",
      items: [
        control("pitch", "Pole pitch", 50, 20, 100, "mm", 5),
        control("field", "Gap flux density (peak)", 0.8, 0.3, 1.2, "T", 0.01),
        control("res", "Phase resistance", 0.5, 0.1, 2, "Ω", 0.05),
      ],
    },
    {
      title: "Run",
      items: [
        control("mass", "Carriage mass", 200, 20, 1000, "kg", 10),
        control("track", "Track length", 30, 5, 100, "m"),
        control("drag", "Running resistance", 50, 0, 500, "N", 10),
      ],
    },
  ],
  solve(p) {
    const s = state(p),
      { point, run } = s;
    const mechanical = point.thrust_N * s.speed;
    return {
      readings: [
        {
          label: "Synchronous speed",
          value: s.speed,
          unit: "m/s",
          digits: 2,
        },
        { label: "Thrust at this speed", value: point.thrust_N, unit: "N" },
        {
          label: "Mean shear stress",
          value: s.shear.mean_Pa / 1000,
          unit: "kPa",
          digits: 2,
        },
        { label: "Back EMF (peak)", value: point.emf_V, unit: "V" },
        { label: "Phase voltage needed", value: point.phase_V, unit: "V" },
        { label: "Phase voltage limit", value: point.limit_V, unit: "V" },
        { label: "q-axis current", value: point.iq_A, unit: "A" },
        {
          label: "Mechanical power",
          value: mechanical / 1000,
          unit: "kW",
          digits: 2,
        },
        {
          label: "Electrical input",
          value: point.input_W / 1000,
          unit: "kW",
          digits: 2,
        },
        {
          label: "Copper loss",
          value: point.copper_W / 1000,
          unit: "kW",
          digits: 2,
        },
        {
          label: "Speed where voltage starts to limit",
          value: s.corner,
          unit: "m/s",
          digits: 2,
        },
        {
          label: "Speed where thrust reaches zero",
          value: s.top,
          unit: "m/s",
          digits: 2,
        },
        {
          label: "Speed at the end of the track",
          value: run.end_m_s,
          unit: "m/s",
          digits: 2,
        },
        {
          label: "Time to the end of the track",
          value: run.time_s,
          unit: "s",
          digits: 2,
        },
      ],
      warning: run.stalled
        ? "Thrust does not exceed the running resistance. The carriage does not start."
        : point.iq_A === 0
          ? "The back EMF exceeds the voltage limit. No thrust at this speed."
          : point.voltageLimited
            ? "Voltage limited. Thrust is below the current limit’s."
            : undefined,
    };
  },
  plots(p) {
    const s = state(p),
      { m } = s;
    const span = Math.max(1.1 * s.top, 1.05 * s.speed, 1);
    const speeds = Array.from({ length: 101 }, (_, i) => (span * i) / 100);
    const sweep = speeds.map((x) => drivePoint(m, x));
    // Constant acceleration at full thrust, for comparison.
    const a0 = Math.max(0, (thrustConstant(m) * m.limit_A - p.drag) / p.mass);
    return [
      {
        title: "Thrust against speed",
        axis: "Carriage speed (m/s)",
        unit: "N",
        lines: [
          {
            label: "Thrust",
            points: sweep.map((r, i) => ({ x: speeds[i], y: r.thrust_N })),
          },
          {
            label: "Resistance",
            points: speeds.map((x) => ({ x, y: p.drag })),
          },
        ],
        marker: { x: s.speed, label: "Now" },
      },
      {
        title: "Back EMF and voltage against speed",
        axis: "Carriage speed (m/s)",
        unit: "V",
        lines: [
          {
            label: "Back EMF",
            points: sweep.map((r, i) => ({ x: speeds[i], y: r.emf_V })),
          },
          {
            label: "Phase voltage",
            points: sweep.map((r, i) => ({ x: speeds[i], y: r.phase_V })),
          },
          {
            label: "Voltage limit",
            points: sweep.map((r, i) => ({ x: speeds[i], y: r.limit_V })),
          },
        ],
        marker: { x: s.speed, label: "Now" },
      },
      {
        title: "Acceleration run along the track",
        axis: "Distance (m)",
        unit: "m/s",
        lines: [
          {
            label: "Carriage speed",
            points: s.grid.map((x, i) => ({ x, y: s.profile[i] })),
          },
          {
            label: "No voltage cap",
            points: s.grid.map((x) => ({ x, y: Math.sqrt(2 * a0 * x) })),
          },
        ],
      },
    ];
  },
  draw(p, phase) {
    const s = state(p),
      { m, point } = s;
    // The view rides with the carriage. The track slides back a whole
    // number of pole pairs per cycle, or stands still at zero frequency.
    const tau = 8 + (12 * (p.pitch - 20)) / 80; // drawn pole pitch
    const cycles = s.speed > 0 ? Math.max(1, Math.round(s.speed / 4)) : 0;
    const travelled = phase * cycles * 2 * tau; // carriage travel, drawn
    const slot = tau / 3;
    const length = 2 * pairs * tau,
      left = -length / 2;
    const shapes: Shape[] = [
      rect(-100, -50, 200, 12, { fill: "dark", stroke: "metal", width: 0.5 }),
    ];
    // Track slots. In the carriage's frame slot n sits at n·slot − travel.
    // Its current comes from the same phase currents as the model.
    const pole = travelled + left + tau / 2; // first magnet centre, in track coordinates
    const amps = phaseAmps(
      { ...m, pitch_m: tau },
      pole,
      point.iq_A / Math.max(m.limit_A, 1e-9),
    );
    const first = Math.floor((travelled - 100) / slot),
      last = Math.ceil((travelled + 100) / slot);
    for (let n = first; n <= last; n++) {
      const x = (n + 0.5) * slot - travelled;
      if (x < -98 || x > 98) continue;
      const belt = ((n % 6) + 6) % 6;
      const level = beltSign[belt] * amps[beltPhase[belt]];
      shapes.push(
        circle([x, -44], Math.min(2.4, 0.4 * slot), {
          fill: level >= 0 ? "hot" : "cool",
          opacity: 0.2 + 0.8 * Math.min(1, Math.abs(level)),
        }),
      );
    }
    // Carriage: back iron and alternating magnets.
    shapes.push(rect(left - 3, -28, length + 6, 9, { fill: "accent" }));
    for (let i = 0; i < 2 * pairs; i++)
      shapes.push(
        rect(left + i * tau + 0.06 * tau, -34, 0.88 * tau, 6, {
          fill: i % 2 ? "muted" : "field",
        }),
      );
    // Thrust on the carriage and the reaction-free travelling field speed.
    const full = thrustConstant(m) * m.limit_A;
    const reach = full > 0 ? (40 * point.thrust_N) / full : 0;
    shapes.push(
      arrow([left, -13], [left + reach, -13], "force"),
      text(
        [left + reach + 3, -14.5],
        point.thrust_N > 0
          ? fixed(point.thrust_N, 0) + " N thrust"
          : "no thrust",
        "force",
        5,
        "start",
      ),
      text(
        [-98, -56.5],
        "track winding (the view rides with the carriage)",
        "muted",
        4,
        "start",
      ),
      text([98, -56.5], "pole pitch " + p.pitch + " mm", "muted", 4, "end"),
    );

    // Inset: speed along the track for the acceleration run.
    const x0 = -90,
      y0 = 6,
      wide = 180,
      high = 30;
    const peak = Math.max(...s.profile, 1e-9);
    const mapped = s.grid.map((x, i): Vec => [
      x0 + (wide * x) / p.track,
      y0 + (high * s.profile[i]) / peak,
    ]);
    shapes.push(
      line(
        [
          [x0, y0 + high + 3],
          [x0, y0],
          [x0 + wide, y0],
        ],
        { stroke: "muted", width: 0.5 },
      ),
      line(mapped, { stroke: "accent", width: 1.2 }),
      text(
        [x0 + 2, y0 + high + 5],
        "speed along the track",
        "muted",
        4,
        "start",
      ),
      text(
        [x0 + wide, y0 - 6],
        s.run.stalled
          ? "does not start"
          : fixed(s.run.end_m_s, 1) +
              " m/s after " +
              p.track +
              " m in " +
              fixed(s.run.time_s, 1) +
              " s",
        "accent",
        4.5,
        "end",
      ),
      text([x0, y0 - 6], "start", "muted", 4, "start"),
    );
    // Where the set frequency sits on that run.
    if (!s.run.stalled && s.speed > 0 && s.speed <= peak) {
      const at = s.profile.findIndex((v) => v >= s.speed);
      if (at >= 0)
        shapes.push(
          circle(mapped[at], 1.7, { fill: "force" }),
          text(
            [mapped[at][0] + 3, mapped[at][1] - 5.5],
            "reaches " + p.freq + " Hz here",
            "force",
            4,
            "start",
          ),
        );
    }
    shapes.push(
      text(
        [0, 52],
        "v = 2 × " +
          p.pitch +
          " mm × " +
          p.freq +
          " Hz = " +
          fixed(s.speed, 2) +
          " m/s",
        "accent",
        6,
      ),
    );
    return shapes;
  },
  checks(p) {
    const s = state(p),
      { m, point, run } = s;
    const measured = waveSpeed(m, p.freq);
    const mechanical = s.shear.thrust_N * s.speed,
      electrical = point.input_W - point.copper_W;
    const scale = thrustConstant(m) * m.limit_A;
    const moved = shearThrust(m, point.iq_A, 0.37 * m.pitch_m).thrust_N;
    const kinetic = 0.5 * p.mass * run.end_m_s ** 2,
      resisted = run.stalled ? 0 : p.drag * p.track;
    const corner = drivePoint(m, s.corner, m.limit_A);
    // The same run with no voltage limit, so the current limit always holds.
    const ideal = { ...m, bus_V: 1e9 };
    const free = accelerationRun(ideal, p.mass, p.track, p.drag);
    const a0 = Math.max(0, (scale - p.drag) / p.mass);
    return [
      check(
        "Synchronous speed equals 2·τ·f; mechanical power thrust × speed equals electrical input less copper loss",
        Math.abs(measured - s.speed) <= 1e-9 * Math.max(1, s.speed) &&
          Math.abs(mechanical - electrical) <=
            1e-9 * Math.max(1, scale * s.speed),
        `2 × ${fixed(m.pitch_m, 3)} m × ${p.freq} Hz = ${fixed(s.speed, 4)} m/s against ${fixed(measured, 4)} m/s from the phase of the current sheet 1 ms apart. Shear thrust × speed ${fixed(mechanical, 2)} W against 1.5·vq·iq − 1.5·R·iq² = ${fixed(electrical, 2)} W.`,
      ),
      check(
        "Thrust from the integrated shear stress equals 1.5·(π/τ)·λ·iq wherever the carriage sits over the slots",
        Math.abs(s.shear.thrust_N - point.thrust_N) <= 1e-9 * scale &&
          Math.abs(moved - point.thrust_N) <= 1e-9 * scale,
        `${fixed(s.shear.thrust_N, 3)} N from ${fixed(s.shear.mean_Pa / 1000, 3)} kPa on ${fixed(activeArea(m), 3)} m², ${fixed(moved, 3)} N with the carriage moved 0.37 of a pole pitch, and ${fixed(point.thrust_N, 3)} N from the flux linkage.`,
      ),
      check(
        "While current flows the phase voltage stays within the limit, and full current first needs all of it at the corner speed",
        (point.iq_A === 0 || point.phase_V <= point.limit_V * (1 + 1e-9)) &&
          (s.corner === 0 || near(corner.phase_V, corner.limit_V, 1e-9)),
        `${point.iq_A === 0 ? "No current flows at this speed: the back EMF alone is " : ""}${fixed(point.phase_V, 2)} V of ${fixed(point.limit_V, 2)} V at ${fixed(s.speed, 2)} m/s. At ${fixed(s.corner, 3)} m/s, ${p.amps} A needs ${fixed(corner.phase_V, 2)} V.`,
      ),
      check(
        "Over the run the work of the thrust equals the carriage’s kinetic energy plus the work against resistance",
        Math.abs(run.thrustWork_J - kinetic - resisted) <=
          2e-3 * Math.max(1, kinetic + resisted),
        `∫F·v dt = ${fixed(run.thrustWork_J / 1000, 3)} kJ against ½·m·v² + resistance × length = ${fixed((kinetic + resisted) / 1000, 3)} kJ.`,
      ),
      check(
        "With unlimited voltage the run is uniform acceleration, so the end speed is √(2·a·L)",
        near(free.end_m_s, Math.sqrt(2 * a0 * p.track), 1e-9, 1e-9),
        `Integrated ${fixed(free.end_m_s, 4)} m/s against ${fixed(Math.sqrt(2 * a0 * p.track), 4)} m/s for a = ${fixed(a0, 3)} m/s² over ${p.track} m.`,
      ),
    ];
  },
};

export { state as linearState, phaseAmps, beltPhase, beltSign };
