import { balance } from "../../balance";
import { customMachine, defaults, getMachine, offset } from "../../catalog";
import { rad, rpmRad } from "../../common";
import { arrow, circle, line, rect, rotate, shift, text } from "../shapes";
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

import { forced, harmonic, type Harmonic } from "../oscillator";
export { forced, harmonic, type Harmonic } from "../oscillator";
import { rollStudy } from "../roll";

// Reuse the two crank layouts from the balance experiment.
const stock = getMachine("i4");
// The same engine with its crank built for a 1 → 2 → 3 → 4 firing order,
// as the balance experiment builds it.
const straight = customMachine("inline", "petrol", [1, 2, 3, 4], 0)!;
export const engines = [stock, straight];
const engine = defaults(stock);
const limit_rpm = stock.limit;
const reference_rpm = 3600;

// Assumed block geometry. The two mount groups sit this far either side of
// the centre of mass, which is taken to lie at the crank midpoint.
export const halfSpan_m = 0.25;
// Assumed radius of gyration about the transverse axis through that point.
export const gyration_m = 0.22;
const gravity_m_s2 = 9.80665;

// First- and second-order vertical force and rocking moment at 3,600 rpm.
// Both scale with speed squared, so one solver call serves every speed.
type Shaking = { force: Harmonic[]; moment: Harmonic[] };
const shakings: (Shaking | undefined)[] = [];
export function shaking(order: number): Shaking {
  return (shakings[order] ??= (() => {
    const { rows } = balance(engines[order], engine, reference_rpm);
    // Rounding leaves about 1e-12 N where the cylinders cancel. Anything
    // under a millionth of a newton or newton-metre is taken as zero.
    const pick = (key: "Fy_N" | "Mz_Nm") =>
      [1, 2].map((k) => {
        const h = harmonic(
          rows.map((row) => row[key]),
          k,
        );
        return h.amplitude > 1e-6 ? h : { amplitude: 0, phase: 0 };
      });
    return { force: pick("Fy_N"), moment: pick("Mz_Nm") };
  })());
}

export type MountSetup = {
  order: number; // index into engines
  mass_kg: number;
  natural_Hz: number; // bounce frequency of the block on its mounts
  zeta: number; // bounce damping ratio
};

// The pitch mode shares the mounts: stiffness k a² on inertia m κ².
export const pitchScale = halfSpan_m / gyration_m;

// Bounce and rocking at one engine speed, order by order.
export function mountState(s: MountSetup, rpm: number) {
  const scale = (rpm / reference_rpm) ** 2,
    crank = rpm * rpmRad,
    natural = 2 * Math.PI * s.natural_Hz;
  const source = shaking(s.order);
  const orders = [1, 2].map((k, i) => {
    const force_N = source.force[i].amplitude * scale,
      moment_Nm = source.moment[i].amplitude * scale;
    return {
      order: k,
      force_N,
      moment_Nm,
      forcePhase: source.force[i].phase,
      momentPhase: source.moment[i].phase,
      bounce: forced(force_N, s.mass_kg, natural, s.zeta, k * crank),
      pitch: forced(
        moment_Nm,
        s.mass_kg * gyration_m ** 2,
        natural * pitchScale,
        s.zeta * pitchScale,
        k * crank,
      ),
    };
  });
  // Displacement, pitch angle and the loads on the body at a crank angle.
  const at = (angle: number) => {
    let x = 0,
      theta = 0,
      force = 0,
      body = 0,
      couple = 0;
    for (const o of orders) {
      const f = o.order * angle - o.forcePhase,
        m = o.order * angle - o.momentPhase;
      force += o.force_N * Math.cos(f);
      x += o.bounce.amplitude * Math.cos(f - o.bounce.lag);
      body += o.bounce.transmitted * Math.cos(f - o.bounce.lag + o.bounce.lead);
      theta += o.pitch.amplitude * Math.cos(m - o.pitch.lag);
      couple += o.pitch.transmitted * Math.cos(m - o.pitch.lag + o.pitch.lead);
    }
    return { x, theta, force, body, couple };
  };
  // Largest values over one crank turn. With one order present that is its
  // amplitude. With both, the turn is sampled every quarter degree.
  const [one, two] = orders;
  const largest = (a: number, b: number, key: keyof ReturnType<typeof at>) => {
    if (Math.min(a, b) <= 1e-9 * Math.max(a, b)) return Math.max(a, b);
    let top = 0;
    for (let i = 0; i < 1440; i++)
      top = Math.max(top, Math.abs(at((i * rad) / 4)[key]));
    return top;
  };
  const peak = {
    x: largest(one.bounce.amplitude, two.bounce.amplitude, "x"),
    theta: largest(one.pitch.amplitude, two.pitch.amplitude, "theta"),
    force: largest(one.force_N, two.force_N, "force"),
    body: largest(one.bounce.transmitted, two.bounce.transmitted, "body"),
    couple: largest(one.pitch.transmitted, two.pitch.transmitted, "couple"),
  };
  return { rpm, orders, at, peak };
}

// Speed at which one order's displacement peaks: forcing = ωn / √(1 − 2ζ²).
// Past ζ = 1/√2 the amplitude only climbs toward its free-block value.
export function peakSpeed_rpm(natural_Hz: number, zeta: number, order: number) {
  const root = 1 - 2 * zeta * zeta;
  return root > 0 ? (60 * natural_Hz) / order / Math.sqrt(root) : Infinity;
}

// Speeds for the sweep: every 100 rpm, with extra points around each
// resonance so that a narrow peak is drawn at its full height.
export function speedGrid(s: MountSetup) {
  const speeds = new Set<number>();
  for (let n = 0; n <= limit_rpm; n += 100) speeds.add(n);
  for (const [f, z] of [
    [s.natural_Hz, s.zeta],
    [s.natural_Hz * pitchScale, s.zeta * pitchScale],
  ])
    for (const order of [1, 2]) {
      const centre = (60 * f) / order;
      for (const peak of [centre, peakSpeed_rpm(f, z, order)])
        for (const d of [
          -4, -3, -2, -1.5, -1, -0.6, -0.3, 0, 0.3, 0.6, 1, 1.5, 2, 3, 4,
        ]) {
          const n = +(peak * (1 + d * Math.min(z, 0.25))).toFixed(3);
          if (n > 0 && n < limit_rpm) speeds.add(n);
        }
    }
  return [...speeds].sort((a, b) => a - b);
}

// A direct march of m ẍ + c ẋ + k x = F cos Ωt from rest by fourth-order
// Runge–Kutta, long enough for the start-up motion to die away. The last
// forcing period gives the amplitude and the work done in it.
export function marchForced(
  force: number,
  mass: number,
  natural_rad_s: number,
  zeta: number,
  forcing_rad_s: number,
) {
  const stiffness = mass * natural_rad_s ** 2,
    damping = 2 * zeta * mass * natural_rad_s;
  const period = (2 * Math.PI) / forcing_rad_s;
  const perPeriod = 60 * Math.max(1, Math.ceil(natural_rad_s / forcing_rad_s));
  const h = period / perPeriod;
  const periods = Math.max(8, Math.ceil(9 / (zeta * natural_rad_s) / period));
  const accel = (t: number, x: number, v: number) =>
    (force * Math.cos(forcing_rad_s * t) - damping * v - stiffness * x) / mass;
  let x = 0,
    v = 0,
    a = 0,
    b = 0,
    work_J = 0,
    heat_J = 0;
  const steps = periods * perPeriod;
  for (let i = 0; i < steps; i++) {
    const t = i * h;
    if (i >= steps - perPeriod) {
      const angle = forcing_rad_s * t;
      a += (2 / perPeriod) * x * Math.cos(angle);
      b += (2 / perPeriod) * x * Math.sin(angle);
      work_J += h * force * Math.cos(angle) * v;
      heat_J += h * damping * v * v;
    }
    const a1 = accel(t, x, v),
      x2 = x + (h / 2) * v,
      v2 = v + (h / 2) * a1,
      a2 = accel(t + h / 2, x2, v2),
      x3 = x + (h / 2) * v2,
      v3 = v + (h / 2) * a2,
      a3 = accel(t + h / 2, x3, v3),
      x4 = x + h * v3,
      v4 = v + h * a3,
      a4 = accel(t + h, x4, v4);
    x += (h * (v + 2 * v2 + 2 * v3 + v4)) / 6;
    v += (h * (a1 + 2 * a2 + 2 * a3 + a4)) / 6;
  }
  return { amplitude: Math.hypot(a, b), work_J, heat_J, steps, periods };
}

const setupOf = (p: Params): MountSetup => ({
  order: p.order,
  mass_kg: p.mass,
  natural_Hz: p.mount,
  zeta: p.zeta,
});

function memo<T>(size: number) {
  const store = new Map<string, T>();
  return (p: Params, make: () => T) => {
    const key = JSON.stringify(p);
    let value = store.get(key);
    if (value === undefined) {
      if (store.size >= size) store.delete(store.keys().next().value!);
      value = make();
      store.set(key, value);
    }
    return value;
  };
}

function build(p: Params) {
  const s = setupOf(p);
  const now = mountState(s, p.speed);
  const grid = speedGrid(s);
  const sweep = grid.map((n) => mountState(s, n));
  // The worst speed is read off the sweep, which holds each peak exactly.
  const worst = (pick: (m: (typeof sweep)[number]) => number) =>
    sweep.reduce((best, m) => (pick(m) > pick(best) ? m : best));
  return {
    s,
    now,
    grid,
    sweep,
    worstBounce: worst((m) => m.peak.x),
    worstPitch: worst((m) => m.peak.theta),
    worstBody: worst((m) => m.peak.body),
  };
}
const states = memo<ReturnType<typeof build>>(8);
const state = (p: Params) => states(p, () => build(p));

const marches = memo<ReturnType<typeof marchForced>>(8);
const rolls = memo<ReturnType<typeof rollStudy>>(4);
const roll = (p: Params) => rolls(p, () => rollStudy(engines[p.order], p));

const micro = 1e6;
const fixed = (v: number, digits = 1) => v.toFixed(digits);
const whole = (v: number) => Math.round(v).toLocaleString("en-US");
const orderNames = ["1-3-4-2", "1-2-3-4"];

export const engineMounts: Bench = {
  id: "engine-mounts",
  name: "Engine block on its mounts",
  family: "Heat engines and cycles",
  question:
    "How far does an engine block move on its mounts, and at what speed does it shake worst?",
  summary:
    "Compare the vertical bounce and pitch of two inline-four cranks. Switch to Torque roll to look along the shaft, then cut a cylinder and watch the left and right mount forces change over 720°.",
  source: {
    label: "NPTEL · Machine foundations, vibration isolation",
    url: "https://archive.nptel.ac.in/content/storage2/courses/105108069/mod09/lec09.pdf#page=54",
  },
  related: "i4",
  period_s: 4,
  limits: [
    "The mounts are linear springs with viscous dampers and the block is rigid. Real rubber stiffens with frequency and amplitude, and hydraulic mounts change their damping with both.",
    "Bounce and pitch use the first two piston orders. Roll uses the opposite of the shaft torque at fixed speed, including the mean and harmonics through order 24. The three modes are independent.",
    "The block bounces vertically and rocks about the transverse axis through its centre of mass, taken at the crank midpoint, so the two motions do not couple. Pitch assumes a 0.25 m half-span and 0.22 m radius of gyration. Roll has its own spacing and radius. Its animation magnifies motion about the static angle.",
    "Each speed is a steady state. Running through a resonance during a start or stop is not followed in time.",
  ],
  controls: [
    {
      title: "Engine",
      items: [
        choice("motion", "Motion", ["Bounce and pitch", "Torque roll"]),
        control("speed", "Engine speed", 3600, 600, 7200, "rpm", 100),
        choice("order", "Firing order", orderNames),
      ],
    },
    {
      title: "Torque reaction",
      visible: (p) => p.motion === 1,
      items: [
        choice("cutMode", "Fuel cut", [
          "All firing",
          "Cut 1",
          "Cut 1 and 2",
          "Cut 1 and 4",
          "All cut",
        ]),
        control("throttle", "Throttle", engine.throttle, 0, 100, "%", 5),
        control("width", "Left–right mount spacing", 50, 35, 75, "cm"),
        control("rollRadius", "Roll radius of gyration", 20, 15, 35, "cm"),
      ],
    },
    {
      title: "Block and mounts",
      items: [
        control("mass", "Block mass", 150, 80, 250, "kg", 5),
        control("mount", "Mount frequency", 12, 4, 60, "Hz"),
        control("zeta", "Damping ratio", 0.1, 0.02, 0.8, "", 0.01),
      ],
    },
  ],
  solve(p) {
    if (p.motion) return roll(p).output;
    const { s, now, worstBounce, worstPitch, worstBody } = state(p);
    const second = now.orders[1],
      first = now.orders[0];
    const natural = 2 * Math.PI * s.natural_Hz;
    const rocks = first.moment_Nm + second.moment_Nm > 1e-6;
    return {
      readings: [
        {
          label: "Bounce amplitude",
          value: now.peak.x * micro,
          unit: "µm",
          digits: 1,
        },
        {
          label: "Worst speed for bounce",
          value: worstBounce.rpm,
          unit: "rpm",
          digits: 0,
        },
        {
          label: "Bounce amplitude there",
          value: worstBounce.peak.x * micro,
          unit: "µm",
          digits: 1,
        },
        {
          label: "Second-order shaking force",
          value: second.force_N,
          unit: "N",
          digits: 1,
        },
        {
          label: "Force into the body",
          value: now.peak.body,
          unit: "N",
          digits: 1,
        },
        {
          label: "Transmissibility",
          value: second.bounce.transmissibility,
          unit: "",
          digits: 3,
        },
        {
          label: "Forcing ÷ mount frequency",
          value: second.bounce.ratio,
          unit: "",
          digits: 2,
        },
        {
          label: "Worst speed for force into the body",
          value: worstBody.rpm,
          unit: "rpm",
          digits: 0,
        },
        {
          label: "First-order rocking moment",
          value: first.moment_Nm,
          unit: "N·m",
          digits: 1,
        },
        {
          label: "Rocking travel at the mounts",
          value: now.peak.theta * halfSpan_m * micro,
          unit: "µm",
          digits: 1,
        },
        ...(rocks
          ? [
              {
                label: "Worst speed for rocking",
                value: worstPitch.rpm,
                unit: "rpm",
                digits: 0,
              },
            ]
          : []),
        {
          label: "Mount stiffness, all mounts",
          value: (s.mass_kg * natural ** 2) / 1000,
          unit: "kN/m",
          digits: 0,
        },
        {
          label: "Sag under the block's weight",
          value: (gravity_m_s2 / natural ** 2) * 1000,
          unit: "mm",
          digits: 2,
        },
        {
          label: "Rocking frequency",
          value: s.natural_Hz * pitchScale,
          unit: "Hz",
          digits: 1,
        },
      ],
      warning:
        Math.abs(second.bounce.ratio - 1) < 0.1
          ? "The second-order force is within 10% of the mount frequency."
          : rocks && Math.abs(first.pitch.ratio - 1) < 0.1
            ? "The first-order moment is within 10% of the rocking frequency."
            : undefined,
    };
  },
  plots(p) {
    if (p.motion) return roll(p).plots;
    const { s, grid, sweep } = state(p);
    const series = (label: string, pick: (i: number) => number) => ({
      label,
      points: grid.map((x, i) => ({ x, y: pick(i) })),
    });
    // With no mounts the block's own mass reacts the force: X = F / (m Ω²).
    // Force and Ω² rise together, so the amplitude is the same at any speed.
    const free =
      (shaking(s.order).force[1].amplitude /
        (s.mass_kg * (2 * reference_rpm * rpmRad) ** 2)) *
      micro;
    const marker = { x: p.speed, label: "This speed" };
    const other = (zeta: number) => (i: number) =>
      forced(
        1,
        s.mass_kg,
        2 * Math.PI * s.natural_Hz,
        zeta,
        2 * grid[i] * rpmRad,
      ).transmissibility * 100;
    return [
      {
        title: "Block motion against engine speed",
        axis: "Engine speed (rpm)",
        unit: "µm",
        lines: [
          series("Bounce", (i) => sweep[i].peak.x * micro),
          series(
            "Rocking at mounts",
            (i) => sweep[i].peak.theta * halfSpan_m * micro,
          ),
          series("Bounce with no mounts", () => free),
        ],
        marker,
      },
      {
        title: "Force into the body",
        axis: "Engine speed (rpm)",
        unit: "N",
        lines: [
          series("Shaking force", (i) => sweep[i].peak.force),
          series("Through the mounts", (i) => sweep[i].peak.body),
        ],
        marker,
      },
      {
        title: "Transmissibility of the second-order force",
        axis: "Engine speed (rpm)",
        unit: "%",
        lines: [
          series(
            "This damping",
            (i) => sweep[i].orders[1].bounce.transmissibility * 100,
          ),
          series("Half the damping", other(s.zeta / 2)),
          series("Twice the damping", other(s.zeta * 2)),
        ],
        marker,
      },
    ];
  },
  draw(p, phase) {
    if (p.motion) return roll(p).draw(phase);
    const { s, now } = state(p);
    const angle = 2 * Math.PI * phase;
    const live = now.at(angle);
    // Motion is far too small to see, so it is drawn at a fixed scale and
    // clipped. The bar on the right shows what that scale is.
    const perMicron = 0.15,
      reach = 9;
    const clip = (v: number) => Math.max(-reach, Math.min(reach, v));
    const lift = clip(live.x * micro * perMicron);
    const edge = clip(live.theta * halfSpan_m * micro * perMicron);
    const tilt = Math.atan2(edge, 40);
    const clipped = (travel_m: number) =>
      travel_m * micro * perMicron > reach ? " (clipped)" : "";
    const centre: Vec = [-12, 4 + lift];
    const place = (points: Vec[]) =>
      rotate(shift(points, centre), tilt, centre);
    const box = (x: number, y: number, w: number, h: number): Vec[] => [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ];
    const ground = -44;
    const machine = engines[s.order];
    const block: Shape[] = [
      {
        type: "path",
        points: place(box(-56, -20, 112, 44)),
        closed: true,
        fill: "dark",
        stroke: "metal",
        width: 0.9,
      },
      line(
        place([
          [-52, -13],
          [52, -13],
        ]),
        { stroke: "metal", width: 1.6 },
      ),
    ];
    for (let i = 0; i < 4; i++) {
      const x = -39 + 26 * i;
      const turn = angle - offset(machine, i) * rad;
      const pin: Vec = [x + 5 * Math.sin(turn), -13 + 5 * Math.cos(turn)];
      const top =
        -13 +
        5 * Math.cos(turn) +
        Math.sqrt(19 ** 2 - (5 * Math.sin(turn)) ** 2);
      block.push(
        {
          type: "path",
          points: place(box(x - 8, -4, 16, 26)),
          closed: true,
          fill: "muted",
          opacity: 0.16,
        },
        {
          type: "path",
          points: place(box(x - 8, top - 2, 16, 7)),
          closed: true,
          fill: "accent",
        },
        line(place([[x, top], pin]), { stroke: "metal", width: 1.3 }),
        line(place([[x, -13], pin]), { stroke: "metal", width: 2 }),
      );
    }
    // A spring and a damper under each end of the block.
    const mount = (x: number): Shape[] => {
      const [foot] = place([[x, -20]]);
      const height = foot[1] - ground;
      const coil: Vec[] = Array.from({ length: 9 }, (_, i) => [
        foot[0] - 5 + (i === 0 || i === 8 ? 0 : i % 2 ? 3.5 : -3.5),
        ground + (height * i) / 8,
      ]);
      return [
        line(coil, { stroke: "good", width: 1.1 }),
        line(
          [
            [foot[0] + 5, ground],
            [foot[0] + 5, ground + height * 0.45],
          ],
          { stroke: "metal", width: 1 },
        ),
        rect(foot[0] + 2.5, ground + height * 0.4, 5, height * 0.35, {
          fill: "dark",
          stroke: "metal",
          width: 0.7,
        }),
        line(
          [
            [foot[0] + 5, ground + height * 0.6],
            [foot[0] + 5, foot[1]],
          ],
          { stroke: "metal", width: 1 },
        ),
      ];
    };
    const perNewton = 14 / Math.max(1, now.peak.force, now.peak.body);
    const push = live.force * perNewton,
      through = live.body * perNewton;
    const shapes: Shape[] = [
      rect(-98, ground - 5, 172, 5, {
        fill: "dark",
        stroke: "metal",
        width: 0.6,
      }),
      ...mount(-52),
      ...mount(28),
      ...block,
      // What the scale of the motion is.
      line(
        [
          [84, 4 - 20 * perMicron],
          [84, 4 + 20 * perMicron],
        ],
        { stroke: "muted", width: 1 },
      ),
      ...[-1, 1].map((sign) =>
        line(
          [
            [81.5, 4 + sign * 20 * perMicron],
            [86.5, 4 + sign * 20 * perMicron],
          ],
          { stroke: "muted", width: 0.7 },
        ),
      ),
      circle([84, 4 + lift], 1.3, { fill: "accent" }),
      text([84, 13], "± 20 µm", "muted", 4.2),
      text(
        [-98, 52],
        `firing order ${orderNames[s.order]} at ${whole(now.rpm)} rpm`,
        "muted",
        5,
        "start",
      ),
      text(
        [98, 52],
        `mounts ${s.natural_Hz} Hz, damping ratio ${fixed(s.zeta, 2)}`,
        "good",
        4.5,
        "end",
      ),
      text(
        [-98, 42],
        `bounce ± ${fixed(now.peak.x * micro)} µm` + clipped(now.peak.x),
        "accent",
        4.5,
        "start",
      ),
      text(
        [98, 42],
        `rocking ± ${fixed(now.peak.theta * halfSpan_m * micro)} µm at mounts` +
          clipped(now.peak.theta * halfSpan_m),
        "accent",
        4.5,
        "end",
      ),
      text(
        [-98, -57],
        `shaking force ± ${whole(now.peak.force)} N`,
        "force",
        4.5,
        "start",
      ),
      text(
        [98, -57],
        `into the body ± ${whole(now.peak.body)} N`,
        "hot",
        4.5,
        "end",
      ),
    ];
    // The shaking force on the block and the force the mounts pass on.
    if (Math.abs(push) > 0.6)
      shapes.push(arrow(centre, [centre[0], centre[1] + push]));
    if (Math.abs(through) > 0.6)
      shapes.push(arrow([60, ground], [60, ground + through * 0.5], "hot"));
    return shapes;
  },
  checks(p) {
    if (p.motion) return roll(p).checks;
    const { s, now } = state(p);
    const natural = 2 * Math.PI * s.natural_Hz;
    const source = shaking(s.order);
    const second = now.orders[1];
    // Far above resonance, at thirty times the mount frequency.
    const per = source.force[1].amplitude / (2 * reference_rpm * rpmRad) ** 2;
    const far = 30 * natural;
    const high = forced(per * far ** 2, s.mass_kg, natural, s.zeta, far);
    const freeBlock = per / s.mass_kg;
    const at = (r: number) =>
      forced(1, s.mass_kg, natural, s.zeta, r * natural).transmissibility;
    // At resonance.
    const tuned = forced(
      per * natural ** 2,
      s.mass_kg,
      natural,
      s.zeta,
      natural,
    );
    const deflection = (per * natural ** 2) / (s.mass_kg * natural ** 2);
    // The solver itself at this speed and at half of it.
    const full = balance(engines[s.order], engine, p.speed).peak,
      half = balance(engines[s.order], engine, p.speed / 2).peak;
    const scaled = second.force_N;
    const forcing = 2 * p.speed * rpmRad;
    const march = marches(p, () =>
      marchForced(second.force_N, s.mass_kg, natural, s.zeta, forcing),
    );
    const cycleHeat =
      Math.PI *
      2 *
      s.zeta *
      s.mass_kg *
      natural *
      forcing *
      second.bounce.amplitude ** 2;
    return [
      check(
        "Far above resonance the block's own mass reacts the force, and the mounts isolate only above √2 × their frequency",
        near(high.amplitude, freeBlock, 0.005) &&
          near(at(Math.SQRT2), 1, 1e-9) &&
          at(1.3) > 1 &&
          at(1.5) < 1,
        `At 30 × the mount frequency the amplitude is ${fixed(high.amplitude * micro, 3)} µm against F / (m Ω²) = ${fixed(freeBlock * micro, 3)} µm. Transmissibility is ${fixed(at(1.3), 3)} at 1.3 ×, ${fixed(at(Math.SQRT2), 6)} at √2 × and ${fixed(at(1.5), 3)} at 1.5 × the mount frequency.`,
      ),
      check(
        "At resonance the amplitude is the static deflection ÷ 2ζ",
        near(tuned.amplitude, deflection / (2 * s.zeta), 1e-9),
        `Forced at ${s.natural_Hz} Hz the block moves ± ${fixed(tuned.amplitude * micro, 3)} µm. The force would deflect the mounts ${fixed(deflection * micro, 3)} µm statically, and ${fixed(deflection * micro, 3)} ÷ (2 × ${s.zeta}) = ${fixed((deflection / (2 * s.zeta)) * micro, 3)} µm.`,
      ),
      check(
        "Doubling speed quadruples the inertia forces",
        near(full.secondaryForce, 4 * half.secondaryForce, 1e-9) &&
          near(full.primaryMoment, 4 * half.primaryMoment, 1e-9, 1e-6) &&
          near(scaled, full.secondaryForce, 1e-9),
        `The balance solver gives ${fixed(half.secondaryForce, 2)} N at ${p.speed / 2} rpm and ${fixed(full.secondaryForce, 2)} N at ${p.speed} rpm, with rocking moments of ${fixed(half.primaryMoment, 2)} and ${fixed(full.primaryMoment, 2)} N·m. The bench scales its 3,600 rpm harmonics to ${fixed(scaled, 2)} N.`,
      ),
      check(
        "A Runge–Kutta march from rest settles on the closed-form amplitude",
        near(march.amplitude, second.bounce.amplitude, 0.005),
        `After ${march.periods} forcing periods the march swings ± ${fixed(march.amplitude * micro, 3)} µm against ± ${fixed(second.bounce.amplitude * micro, 3)} µm from the formula.`,
      ),
      check(
        "Over one cycle the work of the shaking force equals the heat in the dampers",
        near(march.work_J, march.heat_J, 0.01) &&
          near(march.heat_J, cycleHeat, 0.01),
        `In the last period of the march the force does ${march.work_J.toExponential(4)} J and the dampers take ${march.heat_J.toExponential(4)} J. The closed form π c Ω X² gives ${cycleHeat.toExponential(4)} J.`,
      ),
    ];
  },
};

export { state as mountStudy, roll as torqueStudy };
