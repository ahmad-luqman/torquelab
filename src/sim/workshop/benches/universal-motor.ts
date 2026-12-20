import { rpmRad } from "../../common";
import { arcPoints, arrow, circle, line, polar, sector, text } from "../shapes";
import {
  check,
  choice,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
  type Tone,
  type Vec,
} from "../types";

// Unsaturated series motor. One current i flows through the field and the
// armature, so flux is proportional to i:
//   torque = K · i²        back EMF = K · ω · i
// The back EMF is in phase with the current and acts as a resistance K·ω
// that grows with speed. On AC the series inductance adds a reactance in
// quadrature. K is in N·m/A², which is the same as V·s/(rad·A).
export type SeriesMotor = {
  volts: number; // RMS on AC, the steady value on DC
  hz: number; // 0 selects DC
  rpm: number;
  ohms: number; // field plus armature
  henry: number; // field plus armature
  K: number;
};

export function seriesPoint(m: SeriesMotor) {
  const w = m.rpm * rpmRad;
  const inPhase = m.ohms + m.K * w;
  const reactance = 2 * Math.PI * m.hz * m.henry;
  const impedance = Math.hypot(inPhase, reactance);
  const amps = impedance > 0 ? m.volts / impedance : 0;
  const lag = Math.atan2(reactance, inPhase);
  const torque_Nm = m.K * amps * amps;
  return {
    amps, // RMS
    lag, // current behind voltage, rad
    reactance,
    impedance,
    torque_Nm, // mean
    peak_Nm: m.hz > 0 ? 2 * torque_Nm : torque_Nm,
    floor_Nm: m.hz > 0 ? 0 : torque_Nm,
    ripple_Hz: 2 * m.hz,
    emf_V: m.K * w * amps,
    powerFactor: Math.cos(lag),
    input_W: m.volts * amps * Math.cos(lag),
    copper_W: amps * amps * m.ohms,
    shaft_W: torque_Nm * w,
  };
}

// Steady-state waveforms. The supply voltage is the phase reference.
// fixed_Nm is the torque of the same armature current in a field frozen
// at its peak value, which is how a permanent-magnet brushed motor behaves.
export function seriesWave(m: SeriesMotor, t: number) {
  const point = seriesPoint(m);
  const fixedField = m.K * (m.hz > 0 ? Math.SQRT2 : 1) * point.amps;
  if (!(m.hz > 0))
    return {
      volts: m.volts,
      amps: point.amps,
      torque_Nm: point.torque_Nm,
      fixed_Nm: fixedField * point.amps,
    };
  const angle = 2 * Math.PI * m.hz * t;
  const amps = Math.SQRT2 * point.amps * Math.sin(angle - point.lag);
  return {
    volts: Math.SQRT2 * m.volts * Math.sin(angle),
    amps,
    torque_Nm: m.K * amps * amps,
    fixed_Nm: fixedField * amps,
  };
}

// Samples over one supply cycle: means, the torque floor and the size of
// the torque components at one and two times the supply frequency.
export function cycleSamples(m: SeriesMotor, n = 240) {
  const period = m.hz > 0 ? 1 / m.hz : 1;
  let torque = 0,
    fixed = 0,
    power = 0,
    square = 0,
    floor = Infinity,
    residual = 0;
  const harmonic = [
    [0, 0],
    [0, 0],
  ];
  const w = m.rpm * rpmRad,
    h = period / 20000;
  for (let i = 0; i < n; i++) {
    const t = (i * period) / n;
    const now = seriesWave(m, t);
    torque += now.torque_Nm / n;
    fixed += now.fixed_Nm / n;
    power += (now.volts * now.amps) / n;
    square += now.amps ** 2 / n;
    floor = Math.min(floor, now.torque_Nm);
    harmonic.forEach((c, k) => {
      const a = (2 * Math.PI * (k + 1) * i) / n;
      c[0] += (2 * now.torque_Nm * Math.cos(a)) / n;
      c[1] += (2 * now.torque_Nm * Math.sin(a)) / n;
    });
    // Kirchhoff: v = (R + Kω) i + L di/dt, with a central difference.
    const slope =
      (seriesWave(m, t + h).amps - seriesWave(m, t - h).amps) / (2 * h);
    residual = Math.max(
      residual,
      Math.abs(now.volts - (m.ohms + m.K * w) * now.amps - m.henry * slope),
    );
  }
  return {
    torque_Nm: torque,
    fixed_Nm: fixed,
    input_W: power,
    amps: Math.sqrt(square),
    floor_Nm: floor,
    atSupply_Nm: Math.hypot(harmonic[0][0], harmonic[0][1]),
    atDouble_Nm: Math.hypot(harmonic[1][0], harmonic[1][1]),
    residual_V: residual,
  };
}

const setupOf = (p: Params): SeriesMotor => ({
  volts: p.volts,
  hz: p.supply === 0 ? p.freq : 0,
  rpm: p.speed,
  ohms: p.ohms,
  henry: p.coil / 1000,
  K: p.k / 1000,
});

function state(p: Params) {
  const setup = setupOf(p);
  const point = seriesPoint(setup);
  const onDC = seriesPoint({ ...setup, hz: 0 });
  const onAC = seriesPoint({ ...setup, hz: p.freq });
  return { setup, point, onDC, onAC, ac: setup.hz > 0 };
}

// A conductor seen end on: a dot for current towards the viewer, a cross
// for current away. The size follows the instantaneous current.
function conductor(at: Vec, level: number, r: number): Shape[] {
  const tone: Tone = level >= 0 ? "hot" : "cool";
  const size = r * Math.min(1, Math.abs(level));
  const ring = circle(at, r, { fill: "dark", stroke: tone, width: 0.6 });
  if (size < 0.05 * r) return [ring];
  if (level >= 0) return [ring, circle(at, 0.45 * size, { fill: tone })];
  const d = 0.6 * size;
  return [
    ring,
    line(
      [
        [at[0] - d, at[1] - d],
        [at[0] + d, at[1] + d],
      ],
      { stroke: tone, width: 0.7 },
    ),
    line(
      [
        [at[0] - d, at[1] + d],
        [at[0] + d, at[1] - d],
      ],
      { stroke: tone, width: 0.7 },
    ),
  ];
}

// A curved arrow of the given sweep (rad, signed) around a centre. The
// head is a short chord so the renderer draws it at full size.
function turnArrow(
  at: Vec,
  r: number,
  from: number,
  sweep: number,
  tone: Tone,
): Shape[] {
  const head = Math.min(Math.abs(sweep), 9 / r) * Math.sign(sweep);
  if (Math.abs(sweep) * r < 1) return [];
  const body = arcPoints(at, r, from, from + sweep - head, 14);
  return [
    line(body, { stroke: tone, width: 1.3 }),
    arrow(body.at(-1)!, polar(r, from + sweep, at), tone),
  ];
}

const slots = 12;

export const universalMotor: Bench = {
  id: "universal-motor",
  name: "Universal motor",
  family: "Motors and drives",
  question:
    "Why does a series motor keep turning the same way on alternating current when a permanent-magnet brushed motor would only buzz?",
  summary:
    "Scrub through a current reversal and watch the field and the armature current flip together while the torque keeps its sign. Then switch the same RMS voltage to DC and see how much the series inductance costs on AC.",
  source: {
    label: "MathWorks · Universal Motor",
    url: "https://www.mathworks.com/help/simscape-electrical/ref/universalmotor.html",
  },
  related: "dc",
  limits: [
    "The iron never saturates, so flux follows current without limit. A real motor’s torque rises more slowly than current squared at high current.",
    "Brush voltage drop, iron loss, friction, windage and the transformer voltage in the coils under commutation are left out.",
    "The winding constants are assumed round values for a small mains tool motor, not measurements of a product.",
    "Speed is held by the bench. A real series motor with no load keeps accelerating until friction or damage stops it.",
  ],
  controls: [
    {
      title: "Supply",
      items: [
        choice("supply", "Supply", ["AC", "DC"]),
        control("volts", "Voltage (RMS)", 230, 20, 260, "V", 5),
        control("freq", "AC frequency", 50, 10, 100, "Hz", 5),
      ],
    },
    {
      title: "Shaft",
      items: [control("speed", "Held speed", 15000, 0, 30000, "rpm", 100)],
    },
    {
      title: "Windings",
      items: [
        control("ohms", "Series resistance", 8, 1, 20, "Ω", 0.5),
        control("coil", "Series inductance", 100, 0, 300, "mH", 5),
        control("k", "Torque per current squared", 25, 5, 60, "mN·m/A²"),
      ],
    },
  ],
  solve(p) {
    const { point, onDC, onAC } = state(p);
    return {
      readings: [
        {
          label: "Mean torque",
          value: point.torque_Nm,
          unit: "N·m",
          digits: 3,
        },
        {
          label: "Lowest torque",
          value: point.floor_Nm,
          unit: "N·m",
          digits: 3,
        },
        { label: "Peak torque", value: point.peak_Nm, unit: "N·m", digits: 3 },
        {
          label: "Torque ripple frequency",
          value: point.ripple_Hz,
          unit: "Hz",
          digits: 0,
        },
        { label: "Current (RMS)", value: point.amps, unit: "A", digits: 2 },
        { label: "Back EMF (RMS)", value: point.emf_V, unit: "V", digits: 1 },
        {
          label: "Reactance drop (RMS)",
          value: point.amps * point.reactance,
          unit: "V",
          digits: 1,
        },
        {
          label: "Power factor",
          value: point.powerFactor,
          unit: "",
          digits: 3,
        },
        {
          label: "Electrical input",
          value: point.input_W,
          unit: "W",
          digits: 0,
        },
        { label: "Winding loss", value: point.copper_W, unit: "W", digits: 0 },
        { label: "Shaft power", value: point.shaft_W, unit: "W", digits: 0 },
        {
          label: "Torque on DC at this voltage",
          value: onDC.torque_Nm,
          unit: "N·m",
          digits: 3,
        },
        {
          label: "AC torque as a share of DC",
          value:
            onDC.torque_Nm > 0 ? (100 * onAC.torque_Nm) / onDC.torque_Nm : 0,
          unit: "%",
        },
      ],
      warning:
        p.speed === 0
          ? "Locked rotor. Only the winding impedance limits the current."
          : undefined,
    };
  },
  plots(p) {
    const { setup, ac } = state(p);
    const period_ms = 1000 / p.freq;
    const times = Array.from({ length: 81 }, (_, i) => (i * period_ms) / 80);
    const waves = times.map((x) => ({ x, ...seriesWave(setup, x / 1000) }));
    const mean = seriesPoint(setup).torque_Nm;
    const speeds = Array.from({ length: 61 }, (_, i) => i * 500);
    const sweep = speeds.map((x) => ({
      x,
      dc: seriesPoint({ ...setup, hz: 0, rpm: x }),
      ac: seriesPoint({ ...setup, hz: p.freq, rpm: x }),
    }));
    return [
      {
        title: ac
          ? "Torque over one supply cycle"
          : "Torque over the same time on DC",
        axis: "Time (ms)",
        unit: "N·m",
        lines: [
          {
            label: "Series field",
            points: waves.map((r) => ({ x: r.x, y: r.torque_Nm })),
          },
          {
            label: "Fixed field",
            points: waves.map((r) => ({ x: r.x, y: r.fixed_Nm })),
          },
          { label: "Mean", points: waves.map((r) => ({ x: r.x, y: mean })) },
        ],
      },
      {
        title: "Mean torque against speed",
        axis: "Shaft speed (rpm)",
        unit: "N·m",
        lines: [
          {
            label: "On DC",
            points: sweep.map((r) => ({ x: r.x, y: r.dc.torque_Nm })),
          },
          {
            label: "On AC at " + p.freq + " Hz",
            points: sweep.map((r) => ({ x: r.x, y: r.ac.torque_Nm })),
          },
        ],
        marker: { x: p.speed, label: "Now" },
      },
      {
        title: "Current against speed",
        axis: "Shaft speed (rpm)",
        unit: "A",
        lines: [
          {
            label: "On DC",
            points: sweep.map((r) => ({ x: r.x, y: r.dc.amps })),
          },
          {
            label: "On AC at " + p.freq + " Hz",
            points: sweep.map((r) => ({ x: r.x, y: r.ac.amps })),
          },
        ],
        marker: { x: p.speed, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const { setup, point, ac } = state(p);
    // One loop is one supply cycle. The start is offset so the paused
    // first frame shows a healthy current instead of a zero crossing.
    const start = 0.2;
    const level = ac ? Math.sin(2 * Math.PI * (phase + start)) : 1;
    const hub: Vec = [-42, 0];
    // Revolutions per supply cycle, capped so the slots stay visible.
    const steps = Math.min(
      4 * slots,
      Math.round((slots * p.speed) / (60 * p.freq)),
    );
    const turn = (2 * Math.PI * phase * steps) / slots;
    const shapes: Shape[] = [
      // Yoke and the two field poles on the horizontal axis.
      circle(hub, 46, { fill: "dark", stroke: "metal", width: 1.2 }),
      circle(hub, 40, { fill: "dark", stroke: "metal", width: 0.6 }),
      sector(hub, 23.5, 40, -0.6, 0.6, { fill: "metal", opacity: 0.55 }),
      sector(hub, 23.5, 40, Math.PI - 0.6, Math.PI + 0.6, {
        fill: "metal",
        opacity: 0.55,
      }),
      // Armature with its slots, turning with the shaft.
      circle(hub, 22, { fill: "dark", stroke: "metal", width: 1 }),
      circle(hub, 6, { fill: "metal" }),
    ];
    // Field coil sides wrap each pole. Their current follows the supply.
    for (const [angle, sign] of [
      [0.78, 1],
      [-0.78, -1],
      [Math.PI - 0.78, 1],
      [Math.PI + 0.78, -1],
    ])
      shapes.push(...conductor(polar(33, angle, hub), sign * level, 3.2));
    // The commutator keeps the armature current pattern fixed in space:
    // out of the page under one pole, into it under the other.
    for (let i = 0; i < slots; i++) {
      const at = polar(18, turn + (2 * Math.PI * (i + 0.5)) / slots, hub);
      const side = at[0] - hub[0];
      shapes.push(
        ...conductor(at, Math.abs(side) < 1.5 ? 0 : Math.sign(side) * level, 2),
      );
    }
    shapes.push(
      // Brushes on the vertical axis.
      ...[1, -1].map((s) =>
        line(
          [
            [hub[0], s * 22.5],
            [hub[0], s * 28],
          ],
          { stroke: "accent", width: 3 },
        ),
      ),
      // Field flux through the armature. It reverses with the current.
      arrow([hub[0] - 14 * level, 0], [hub[0] + 14 * level, 0], "field"),
      text([hub[0], 8.5], "field", "field", 4),
      text([hub[0], 31], "brush", "muted", 4),
      line(
        [
          [hub[0] + 26, -27],
          [-9, -43],
        ],
        { stroke: "muted", width: 0.4 },
      ),
      text([10, -48], "field coil", "muted", 4, "end"),
      text([hub[0], -55], p.speed.toFixed(0) + " rpm", "accent", 5),
    );
    // Torque arrow around the armature: its length follows i², so it
    // shrinks to nothing at a reversal and never points the other way.
    const sweepAngle = 1.5 * level * level * (point.amps > 0 ? 1 : 0);
    shapes.push(...turnArrow(hub, 26, 1.75, sweepAngle, "force"));
    shapes.push(text([hub[0] - 20, 50], "torque", "force", 4.5));

    // Waveform strip: current above, torque below, with a cursor.
    const left = 16,
      width = 78,
      n = 48;
    const x = (f: number) => left + width * f;
    const wave = (f: number) => (ac ? Math.sin(2 * Math.PI * (f + start)) : 1);
    const trace = (
      zero: number,
      scale: number,
      shape: (s: number) => number,
    ): Vec[] =>
      Array.from({ length: n + 1 }, (_, i): Vec => [
        x(i / n),
        zero + scale * shape(wave(i / n)),
      ]);
    const top = 28,
      bottom = -22;
    shapes.push(
      line(
        [
          [left, top],
          [left + width, top],
        ],
        { stroke: "muted", width: 0.4 },
      ),
      line(
        [
          [left, bottom],
          [left + width, bottom],
        ],
        { stroke: "muted", width: 0.4 },
      ),
      line(
        trace(top, 13, (s) => s),
        { stroke: "hot", width: 1.1 },
      ),
      line(
        trace(bottom, 22, (s) => s * s),
        { stroke: "force", width: 1.3 },
      ),
      line(
        trace(bottom, 22, (s) => s),
        { stroke: "muted", width: 0.8, dash: true },
      ),
      line(
        [
          [x(phase), -45],
          [x(phase), 44],
        ],
        { stroke: "accent", width: 0.5 },
      ),
      circle([x(phase), top + 13 * level], 1.5, { fill: "hot" }),
      circle([x(phase), bottom + 22 * level * level], 1.5, { fill: "force" }),
      text([left, 46], "current in field and armature", "hot", 4.5, "start"),
      text([left, 5], "torque, series field", "force", 4.5, "start"),
      text([left + width, -50], "torque with a fixed field", "muted", 4, "end"),
      text(
        [left + width / 2, -58],
        ac
          ? `${setup.hz} Hz in, ${(2 * setup.hz).toFixed(0)} Hz torque ripple`
          : "DC supply, steady torque",
        "muted",
        4,
      ),
    );
    return shapes;
  },
  checks(p) {
    const { setup, point } = state(p);
    // The survey's claim is about 50 Hz, so it is evaluated there.
    const fifty = { ...setup, hz: 50 };
    const base = seriesPoint(fifty);
    const doubled = seriesPoint({ ...fifty, volts: 2 * setup.volts });
    const ripple = cycleSamples(fifty);
    const sampled = cycleSamples(setup);
    const w = setup.rpm * rpmRad;
    const onDC = seriesPoint({ ...setup, hz: 0 });
    const onAC = seriesPoint({ ...setup, hz: p.freq });
    const noCoil = seriesPoint({ ...setup, hz: p.freq, henry: 0 });
    return [
      check(
        "In the unsaturated model, torque follows current squared. A 50 Hz sinusoidal current gives a 100 Hz torque ripple without reversing torque.",
        near(doubled.amps, 2 * base.amps, 1e-9) &&
          near(doubled.torque_Nm, 4 * base.torque_Nm, 1e-9) &&
          near(ripple.atDouble_Nm, base.torque_Nm, 1e-9) &&
          ripple.atSupply_Nm < 1e-9 * Math.max(base.torque_Nm, 1e-9) &&
          ripple.floor_Nm >= 0,
        `Twice the voltage gives ${(doubled.amps / base.amps).toFixed(3)} times the current and ${(doubled.torque_Nm / base.torque_Nm).toFixed(3)} times the torque. Sampled at 50 Hz the torque has ${ripple.atDouble_Nm.toFixed(4)} N·m at 100 Hz, ${ripple.atSupply_Nm.toFixed(4)} N·m at 50 Hz and never falls below ${ripple.floor_Nm.toFixed(4)} N·m.`,
      ),
      check(
        "The torque averaged over a cycle equals K times the RMS current squared",
        near(sampled.torque_Nm, point.torque_Nm, 1e-9, 1e-12) &&
          near(sampled.amps, point.amps, 1e-9, 1e-12),
        `Sampled mean ${sampled.torque_Nm.toFixed(5)} N·m against ${point.torque_Nm.toFixed(5)} N·m from the impedance triangle.`,
      ),
      check(
        "The current waveform obeys Kirchhoff’s voltage law at every instant",
        sampled.residual_V < 1e-5 * setup.volts,
        `Largest mismatch of v − (R + Kω)·i − L·di/dt is ${sampled.residual_V.toExponential(1)} V on a ${setup.volts} V supply.`,
      ),
      check(
        "Electrical input equals winding loss plus shaft power",
        near(sampled.input_W, point.copper_W + point.torque_Nm * w, 1e-9, 1e-9),
        `Mean of v·i is ${sampled.input_W.toFixed(1)} W. Loss ${point.copper_W.toFixed(1)} W plus shaft ${(point.torque_Nm * w).toFixed(1)} W.`,
      ),
      check(
        "At equal RMS voltage the motor is no stronger on AC than on DC, and matches it once the inductance is removed",
        onAC.torque_Nm <= onDC.torque_Nm * (1 + 1e-12) &&
          near(noCoil.torque_Nm, onDC.torque_Nm, 1e-12),
        `AC ${onAC.torque_Nm.toFixed(4)} N·m, DC ${onDC.torque_Nm.toFixed(4)} N·m, AC without inductance ${noCoil.torque_Nm.toFixed(4)} N·m.`,
      ),
      check(
        "With a fixed field the same alternating current gives no mean torque",
        Math.abs(ripple.fixed_Nm) < 1e-9 * Math.max(base.torque_Nm, 1e-9) &&
          ripple.torque_Nm > 0,
        `At 50 Hz the fixed-field mean is ${Math.abs(ripple.fixed_Nm).toFixed(4)} N·m and the series-field mean is ${ripple.torque_Nm.toFixed(4)} N·m.`,
      ),
    ];
  },
};

export { state as seriesState, slots };
