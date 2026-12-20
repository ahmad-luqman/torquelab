import { defaults, getMachine } from "../../catalog";
import { rpmRad } from "../../common";
import { motor } from "../../electric";
import {
  arcPoints,
  circle,
  line,
  polar,
  polygon,
  rotate,
  text,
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

// Steady dq model of a PM synchronous motor whose d- and q-axis
// inductances differ. Currents and phase voltages are peak values, as in
// src/sim/pmDrive.ts. The d-axis follows the magnet flux.
//
//   vd = R·id − ωe·Lq·iq          vq = R·iq + ωe·(Ld·id + λ)
//   T  = 1.5·p·(λ·iq + (Ld − Lq)·id·iq)
//   id² + iq² ≤ Imax²             vd² + vq² ≤ Vdc²/3
export type SalientMachine = {
  pairs: number;
  flux_Wb: number; // magnet flux linkage λ
  Ld_H: number;
  Lq_H: number;
  R_ohm: number; // phase resistance at the winding temperature
  bus_V: number; // DC link. The phase limit is bus/√3.
  limit_A: number;
};

// Viscous shaft drag of the PM preset in src/sim/electric.ts, N·m·s/rad.
// It is an assumed constant there and is repeated here to compare shaft
// torque like with like.
export const presetDrag = 0.012;
const copperAlpha = 0.00393; // per K, as in docs/PHYSICS.md
const pairs = 4; // fixed, as in the PM preset
const topRpm = 12500; // the PM preset's speed limit

export const salientTorque = (m: SalientMachine, id: number, iq: number) =>
  1.5 * m.pairs * (m.flux_Wb * iq + (m.Ld_H - m.Lq_H) * id * iq);

export function salientVolts(
  m: SalientMachine,
  rpm: number,
  id: number,
  iq: number,
) {
  const we = rpm * rpmRad * m.pairs;
  const vd = m.R_ohm * id - we * m.Lq_H * iq,
    vq = m.R_ohm * iq + we * (m.Ld_H * id + m.flux_Wb);
  return { vd, vq, phase: Math.hypot(vd, vq) };
}

// Maximum torque per ampere. Setting dT/dγ = 0 at fixed current I gives
// id = (−λ + √(λ² + 8·ΔL²·I²)) / (4·ΔL) with ΔL = Ld − Lq. The
// rationalised form below is exact at ΔL = 0, where id = 0.
export function mtpa(m: SalientMachine, current: number) {
  const dL = m.Ld_H - m.Lq_H;
  const id =
    (2 * dL * current * current) /
    (m.flux_Wb + Math.hypot(m.flux_Wb, Math.sqrt(8) * dL * current));
  return { id, iq: Math.sqrt(Math.max(0, current * current - id * id)) };
}

// The same locus as a curve iq(id) for the current-plane plot, from
// iq² = id² + λ·id/ΔL. It ends where it meets the current limit. With
// ΔL = 0 the locus is the q-axis, drawn as a spike at id = 0.
const mtpaCurve = (m: SalientMachine, id: number) => {
  const dL = m.Ld_H - m.Lq_H,
    top = Math.sqrt(Math.max(0, m.limit_A ** 2 - id * id));
  if (dL === 0) return id === 0 ? top : 0;
  if (id * dL < 0) return 0;
  const iq = Math.sqrt(id * id + (m.flux_Wb * id) / dL);
  return iq <= top ? iq : 0;
};

// The q currents on the voltage boundary at a given d current. With
// resistance the boundary is an ellipse whose axes are slightly tilted.
export function voltageSlice(m: SalientMachine, rpm: number, id: number) {
  const we = rpm * rpmRad * m.pairs,
    R = m.R_ohm,
    Xd = we * m.Ld_H,
    Xq = we * m.Lq_H,
    E = we * m.flux_Wb,
    V = m.bus_V / Math.sqrt(3);
  const a = R * R + Xq * Xq,
    b = 2 * R * ((Xd - Xq) * id + E),
    c = (R * id) ** 2 + (Xd * id + E) ** 2 - V * V;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return undefined;
  const root = Math.sqrt(disc);
  return { low: (-b - root) / (2 * a), high: (-b + root) / (2 * a) };
}

// Centre and semi-axes of the voltage boundary in the current plane.
export function voltageEllipse(m: SalientMachine, rpm: number) {
  const we = rpm * rpmRad * m.pairs,
    R = m.R_ohm,
    Xd = we * m.Ld_H,
    Xq = we * m.Lq_H,
    E = we * m.flux_Wb,
    V = m.bus_V / Math.sqrt(3),
    D = R * R + Xd * Xq;
  // Eigenvalues of ZᵀZ, where v = Z·i + (0, E).
  const m11 = R * R + Xd * Xd,
    m22 = R * R + Xq * Xq,
    m12 = R * (Xd - Xq);
  const mean = (m11 + m22) / 2,
    spread = Math.hypot((m11 - m22) / 2, m12);
  return {
    centerD_A: (-Xq * E) / D,
    centerQ_A: (-R * E) / D,
    major_A: V / Math.sqrt(Math.max(mean - spread, 1e-300)),
    minor_A: V / Math.sqrt(mean + spread),
    // Boundary point for a voltage vector at angle t.
    point(t: number): Vec {
      const vd = V * Math.cos(t),
        vq = V * Math.sin(t) - E;
      return [(R * vd + Xq * vq) / D, (-Xd * vd + R * vq) / D];
    },
    extentD_A: (V * Math.sqrt(m22)) / D,
  };
}

// First speed where the commanded MTPA point touches the voltage boundary.
// v² is a quadratic in speed whose positive root is written without
// cancellation, as in pmDrive.ts.
export function salientBaseRpm(m: SalientMachine, command_A: number) {
  const { id, iq } = mtpa(m, command_A);
  const a = m.pairs * m.Lq_H * iq,
    b = m.pairs * (m.Ld_H * id + m.flux_Wb);
  const linear = m.R_ohm * (iq * b - id * a),
    margin = m.bus_V ** 2 / 3 - (m.R_ohm * command_A) ** 2;
  if (margin <= 0) return 0;
  return (
    margin /
    (Math.sqrt(linear ** 2 + (a * a + b * b) * margin) + linear) /
    rpmRad
  );
}

const golden = (Math.sqrt(5) - 1) / 2;
// Maximum of a function with a single peak on [low, high].
function peak(f: (x: number) => number, low: number, high: number) {
  let a = low,
    b = high,
    x1 = b - golden * (b - a),
    x2 = a + golden * (b - a),
    f1 = f(x1),
    f2 = f(x2);
  for (let i = 0; i < 90; i++) {
    if (f1 < f2) {
      a = x1;
      x1 = x2;
      f1 = f2;
      x2 = a + golden * (b - a);
      f2 = f(x2);
    } else {
      b = x2;
      x2 = x1;
      f2 = f1;
      x1 = b - golden * (b - a);
      f1 = f(x1);
    }
  }
  const x = (a + b) / 2;
  // The ends matter when the peak sits on a boundary.
  return [low, x, high]
    .map((v) => ({ x: v, y: f(v) }))
    .reduce((best, v) => (v.y > best.y ? v : best));
}

// Returns the point between a passing and a failing value, on the passing side.
function edge(ok: (x: number) => boolean, pass: number, fail: number) {
  for (let i = 0; i < 70; i++) {
    const mid = (pass + fail) / 2;
    if (ok(mid)) pass = mid;
    else fail = mid;
  }
  return pass;
}

// The controller holds the torque of the commanded MTPA point. Above base
// speed it slides along that constant-torque curve to the voltage ellipse,
// which is the smallest current that still delivers the torque. When the
// curve leaves the region inside both limits it delivers the largest
// torque that region allows. Motoring only (iq ≥ 0).
export function salientDrive(
  m: SalientMachine,
  rpm: number,
  command_A: number,
) {
  const limit_V = m.bus_V / Math.sqrt(3),
    I = m.limit_A,
    dL = m.Ld_H - m.Lq_H;
  const command = Math.min(Math.max(command_A, 0), I);
  const start = mtpa(m, command),
    wanted = salientTorque(m, start.id, start.iq);
  const ellipse = voltageEllipse(m, rpm);
  const factor = (id: number) => m.flux_Wb + dL * id;

  // Feasible q currents at one d current: inside the current circle, inside
  // the voltage ellipse and not negative. The width is concave in id.
  const slice = (id: number) => {
    const s = voltageSlice(m, rpm, id),
      top = Math.sqrt(Math.max(0, I * I - id * id));
    return s
      ? { low: Math.max(0, s.low), high: Math.min(top, s.high) }
      : { low: 0, high: -1 };
  };
  const width = (id: number) => {
    const s = slice(id);
    return s.high - s.low;
  };

  let id = 0,
    iq = 0,
    unavailable = false,
    most = 0;
  const off = command === 0;
  // Just inside the ellipse's extent along d, so rounding cannot empty a slice.
  const reach = ellipse.extentD_A * (1 - 1e-12);
  const left = Math.max(-I, ellipse.centerD_A - reach),
    right = Math.min(I, ellipse.centerD_A + reach);
  const widest = left <= right ? peak(width, left, right) : { x: 0, y: -1 };
  if (widest.y < 0) unavailable = true;
  else {
    let a =
        width(left) >= 0 ? left : edge((x) => width(x) >= 0, widest.x, left),
      b =
        width(right) >= 0 ? right : edge((x) => width(x) >= 0, widest.x, right);
    // Keep to the side where positive iq gives positive torque.
    if (dL < 0) b = Math.min(b, (-m.flux_Wb / dL) * (1 - 1e-12));
    if (dL > 0) a = Math.max(a, (-m.flux_Wb / dL) * (1 - 1e-12));
    const best = peak((x) => 1.5 * m.pairs * factor(x) * slice(x).high, a, b);
    most = Math.max(0, best.y);
    if (!off) {
      if (salientVolts(m, rpm, start.id, start.iq).phase <= limit_V) {
        id = start.id;
        iq = start.iq;
      } else if (best.y >= wanted) {
        const along = (x: number) => wanted / (1.5 * m.pairs * factor(x));
        const inside = (x: number) => {
          const s = slice(x),
            q = along(x);
          return factor(x) > 0 && q <= s.high && q >= s.low;
        };
        id = inside(best.x) ? edge(inside, best.x, start.id) : best.x;
        const s = slice(id);
        iq = Math.min(s.high, Math.max(s.low, along(id)));
      } else {
        id = best.x;
        iq = slice(id).high;
      }
    }
  }
  const open = off || unavailable;
  if (open) id = iq = 0;
  const volts = salientVolts(m, rpm, id, iq);
  const torque = salientTorque(m, id, iq),
    w = rpm * rpmRad;
  const copper_W = 1.5 * m.R_ohm * (id * id + iq * iq);
  return {
    id_A: id,
    iq_A: iq,
    current_A: Math.hypot(id, iq),
    command_A: command,
    wanted_Nm: wanted,
    most_Nm: most, // largest torque inside both limits at this speed
    torque_Nm: torque,
    magnet_Nm: 1.5 * m.pairs * m.flux_Wb * iq,
    reluctance_Nm: 1.5 * m.pairs * dL * id * iq + 0, // no negative zero
    shaft_Nm: torque - presetDrag * w,
    vd_V: volts.vd,
    vq_V: volts.vq,
    phase_V: volts.phase, // open-circuit EMF when the drive is open
    limit_V,
    copper_W,
    input_W: 1.5 * (volts.vd * id + volts.vq * iq),
    base_rpm: salientBaseRpm(m, command),
    off,
    unavailable,
    open,
    weakening: !open && id < start.id - 1e-7,
    limited: !open && torque < wanted * (1 - 1e-9),
  };
}
export type SalientPoint = ReturnType<typeof salientDrive>;

const machineOf = (p: Params): SalientMachine => ({
  pairs,
  flux_Wb: p.flux,
  Ld_H: p.ld * 1e-3,
  Lq_H: p.ld * p.ratio * 1e-3,
  R_ohm: p.res * 1e-3 * (1 + copperAlpha * (p.temp - 20)),
  bus_V: p.volts,
  limit_A: p.amps,
});

const sweepRpm = Array.from({ length: 126 }, (_, i) => i * 100);
function compute(p: Params) {
  const m = machineOf(p),
    command = (p.amps * p.command) / 100;
  const point = salientDrive(m, p.speed, command);
  const round = { ...m, Lq_H: m.Ld_H };
  return {
    m,
    command,
    point,
    sweep: sweepRpm.map((rpm) => salientDrive(m, rpm, command)),
    // The same magnet and d-axis inductance without saliency.
    roundSweep: sweepRpm.map((rpm) => salientDrive(round, rpm, command)),
  };
}
let memo: { key: string; value: ReturnType<typeof compute> } | undefined;
function state(p: Params) {
  const key = JSON.stringify(p);
  if (memo?.key !== key) memo = { key, value: compute(p) };
  return memo.value;
}

// The Ld = Lq comparison runs at the PM preset's own settings, whatever
// the sliders say. 40.786 mΩ at 25 °C is not on the resistance slider.
const preset = getMachine("pmsm");
function presetComparison() {
  const base: Params = { ...defaults(preset), weakening: 1 };
  const rows = [0, 3000, 5944, 7000, 8000, 10000, 12500].map((rpm) => {
    const reference = motor(preset, base, rpm, 25),
      drive = reference.field!.drive!;
    const m: SalientMachine = {
      pairs: base.pairs,
      flux_Wb: base.ke,
      Ld_H: base.inductance * 1e-3,
      Lq_H: base.inductance * 1e-3,
      R_ohm: reference.field!.resistance,
      bus_V: base.voltage,
      limit_A: base.amps,
    };
    const mine = salientDrive(m, rpm, (base.amps * base.throttle) / 100);
    // Three boundary points of the voltage limit against the preset's circle.
    const ellipse = voltageEllipse(m, rpm);
    const circleError = Math.max(
      ...[0.3, 2.1, 4.4].map((t) => {
        const [d, q] = ellipse.point(t);
        return Math.abs(
          Math.hypot(d - drive.centerD_A, q - drive.centerQ_A) /
            drive.radius_A -
            1,
        );
      }),
    );
    return {
      rpm,
      mine,
      reference,
      drive,
      circleError: rpm > 0 ? circleError : 0,
      axes: ellipse.major_A / ellipse.minor_A,
      base_rpm: salientBaseRpm(m, (base.amps * base.throttle) / 100),
    };
  });
  return rows;
}
let presetRows: ReturnType<typeof presetComparison> | undefined;

const fixed = (v: number, digits = 2) => v.toFixed(digits);
const thousands = (v: number) =>
  Math.round(v)
    .toString()
    .replace(/\B(?=(\d{3})+$)/g, ",");

export const salientPmDrive: Bench = {
  id: "salient-pm-drive",
  name: "Salient PM drive",
  family: "Motors and drives",
  question:
    "When the d- and q-axis inductances differ, how much torque does a PM motor keep above base speed?",
  summary:
    "Raise the speed and watch the voltage ellipse shrink onto the operating point. Then raise the saliency ratio: the best current angle leans into the negative d-axis and reluctance torque is added to the magnet torque.",
  source: {
    label: "MathWorks · PMSM constraint curves",
    url: "https://www.mathworks.com/help/mcb/ug/pmsm-characteristics-constraint-curves.html",
  },
  related: "pmsm",
  companion: "motor-calibration",
  limits: [
    "Inductances are constant. Real interior-magnet motors saturate, so Lq falls as iq rises and the saliency ratio shrinks at high current.",
    "Steady state and motoring only. Current-regulator dynamics, inverter switching, core loss, magnet temperature and regeneration are left out.",
    "When no current inside both limits can hold the voltage, the drive is shown open with its open-circuit EMF. A real inverter would rectify through its diodes.",
    "Shaft drag of 0.012 N·m·s/rad and four pole pairs are assumed constants taken from the PM preset. The default inductances are illustrative, not a specific motor.",
  ],
  controls: [
    {
      title: "Operating point",
      items: [
        control("speed", "Shaft speed", 8000, 0, topRpm, "rpm", 50),
        control("command", "Current command", 65, 0, 100, "%"),
        control("temp", "Winding temperature", 25, -30, 150, "°C", 5),
      ],
    },
    {
      title: "Inverter",
      items: [
        control("volts", "DC link voltage", 400, 100, 500, "V", 10),
        control("amps", "Current limit (peak)", 280, 50, 500, "A", 10),
      ],
    },
    {
      title: "Motor",
      items: [
        control("flux", "Magnet flux linkage", 0.072, 0.03, 0.15, "Wb", 0.001),
        control("ld", "d-axis inductance", 0.3, 0.1, 1, "mH", 0.05),
        control("ratio", "Saliency ratio Lq/Ld", 2, 1, 4, "", 0.1),
        control("res", "Phase resistance at 20 °C", 40, 10, 200, "mΩ", 5),
      ],
    },
  ],
  solve(p) {
    const { point } = state(p);
    const w = p.speed * rpmRad;
    const shaft_W = point.shaft_Nm * w;
    return {
      readings: [
        {
          label: "Electromagnetic torque",
          value: point.torque_Nm,
          unit: "N·m",
          digits: 2,
        },
        {
          label: "Shaft torque after drag",
          value: point.shaft_Nm,
          unit: "N·m",
          digits: 2,
        },
        {
          label: "Reluctance share of torque",
          value:
            point.torque_Nm > 0
              ? (100 * point.reluctance_Nm) / point.torque_Nm
              : 0,
          unit: "%",
        },
        { label: "d-axis current", value: point.id_A, unit: "A" },
        { label: "q-axis current", value: point.iq_A, unit: "A" },
        {
          label: "Phase current (peak)",
          value: point.current_A,
          unit: "A",
        },
        {
          label: "Phase voltage (peak)",
          value: point.phase_V,
          unit: "V",
        },
        { label: "Phase voltage limit", value: point.limit_V, unit: "V" },
        {
          label: "Base speed at command",
          value: point.base_rpm,
          unit: "rpm",
          digits: 0,
        },
        {
          label: "Torque of the command",
          value: point.wanted_Nm,
          unit: "N·m",
          digits: 2,
        },
        { label: "Copper loss", value: point.copper_W, unit: "W", digits: 0 },
        {
          label: "Shaft power",
          value: shaft_W / 1000,
          unit: "kW",
          digits: 2,
        },
        {
          label: "Electrical input",
          value: point.input_W / 1000,
          unit: "kW",
          digits: 2,
        },
      ],
      warning: point.unavailable
        ? "Outside the voltage limit. The drive is open."
        : point.limited
          ? "Voltage limited. Torque is below the command."
          : undefined,
    };
  },
  plots(p) {
    const { m, point, sweep, roundSweep } = state(p);
    const I = m.limit_A,
      ceiling = 1.1 * I;
    const ids = Array.from({ length: 121 }, (_, i) => ((i - 110) * I) / 100);
    const top = (id: number) => Math.sqrt(Math.max(0, I * I - id * id));
    const clip = (y: number) =>
      Number.isFinite(y) ? Math.min(ceiling, Math.max(0, y)) : ceiling;
    const dL = m.Ld_H - m.Lq_H;
    return [
      {
        title:
          "q-axis against d-axis current at " + thousands(p.speed) + " rpm",
        axis: "d-axis current (A)",
        unit: "A",
        lines: [
          {
            label: "Current limit",
            points: ids.map((x) => ({ x, y: top(x) })),
          },
          {
            label: "Voltage limit",
            points: ids.map((x) => ({
              x,
              y: clip(voltageSlice(m, p.speed, x)?.high ?? 0),
            })),
          },
          {
            label: "MTPA",
            points: ids.map((x) => ({
              x,
              y: mtpaCurve(m, x),
            })),
          },
          {
            label: "Same torque",
            points: ids.map((x) => {
              const f = m.flux_Wb + dL * x;
              return {
                x,
                y:
                  f > 0 ? clip(point.torque_Nm / (1.5 * m.pairs * f)) : ceiling,
              };
            }),
          },
        ],
        marker: { x: point.id_A, label: "Operating point" },
      },
      {
        title: "Torque against speed",
        axis: "Shaft speed (rpm)",
        unit: "N·m",
        lines: [
          {
            label: "Delivered",
            points: sweep.map((r, i) => ({ x: sweepRpm[i], y: r.torque_Nm })),
          },
          {
            label: "Reluctance",
            points: sweep.map((r, i) => ({
              x: sweepRpm[i],
              y: r.reluctance_Nm,
            })),
          },
          {
            label: "With Lq = Ld",
            points: roundSweep.map((r, i) => ({
              x: sweepRpm[i],
              y: r.torque_Nm,
            })),
          },
          {
            label: "Most allowed",
            points: sweep.map((r, i) => ({ x: sweepRpm[i], y: r.most_Nm })),
          },
        ],
        marker: { x: p.speed, label: "Now" },
      },
      {
        title: "Share of each limit used against speed",
        axis: "Shaft speed (rpm)",
        unit: "%",
        lines: [
          {
            label: "Phase voltage",
            points: sweep.map((r, i) => ({
              x: sweepRpm[i],
              y: Math.min(150, (100 * r.phase_V) / r.limit_V),
            })),
          },
          {
            label: "Phase current",
            points: sweep.map((r, i) => ({
              x: sweepRpm[i],
              y: (100 * r.current_A) / I,
            })),
          },
          {
            label: "d-axis current",
            points: sweep.map((r, i) => ({
              x: sweepRpm[i],
              y: (100 * r.id_A) / I,
            })),
          },
          {
            label: "q-axis current",
            points: sweep.map((r, i) => ({
              x: sweepRpm[i],
              y: (100 * r.iq_A) / I,
            })),
          },
        ],
        marker: { x: p.speed, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const { m, point } = state(p);
    const hub: Vec = [-54, 0];
    // One pole-pair pitch per unit of turn count keeps the loop seamless.
    const turns = Math.round(p.speed / 1000) / pairs;
    const angle = 2 * Math.PI * phase * turns;
    const electrical = pairs * angle;
    const shapes: Shape[] = [
      circle(hub, 41, { fill: "dark", stroke: "metal", width: 1 }),
      circle(hub, 27.5, { fill: "muted", opacity: 0.25 }),
    ];
    // 24 slots, one per pole per phase. Phase a peaks on the d-axis when
    // the current is all on d, as in phaseCurrents in src/sim/electric.ts.
    for (let i = 0; i < 24; i++) {
      const at = (i + 0.5) * (Math.PI / 12);
      const theta = electrical - pairs * at;
      const amps = point.id_A * Math.sin(theta) + point.iq_A * Math.cos(theta);
      const level = Math.min(1, Math.abs(amps) / m.limit_A);
      shapes.push(
        circle(polar(33, at, hub), 2.6, {
          fill: amps >= 0 ? "hot" : "cool",
          stroke: "metal",
          width: 0.4,
          opacity: 0.25 + 0.75 * level,
        }),
      );
    }
    // Rotor iron with buried magnets. They sit deeper as saliency rises,
    // leaving iron on the q-axis and a flux barrier beside each magnet.
    const bury = 2.2 * (p.ratio - 1);
    shapes.push(circle(hub, 26, { fill: "metal", stroke: "dark", width: 0.6 }));
    for (let i = 0; i < 2 * pairs; i++) {
      const a = angle + (i * Math.PI) / pairs;
      const r = 22.6 - bury;
      const bar: Vec[] = [
        [hub[0] + r, hub[1] - 6.4],
        [hub[0] + r + 2.8, hub[1] - 6.4],
        [hub[0] + r + 2.8, hub[1] + 6.4],
        [hub[0] + r, hub[1] + 6.4],
      ];
      shapes.push(
        polygon(rotate(bar, a, hub), { fill: i % 2 ? "cool" : "hot" }),
      );
      if (bury > 0.5)
        for (const side of [-1, 1])
          shapes.push(
            line(
              rotate(
                [
                  [hub[0] + r + 1.4, hub[1] + side * 6.8],
                  [hub[0] + 24.6, hub[1] + side * (6.8 + 0.35 * bury)],
                ],
                a,
                hub,
              ),
              { stroke: "dark", width: 1.1 },
            ),
          );
    }
    shapes.push(
      circle(hub, 5, { fill: "dark" }),
      line([hub, polar(46, angle, hub)], { stroke: "field", dash: true }),
      line([hub, polar(46, angle + Math.PI / (2 * pairs), hub)], {
        stroke: "force",
        dash: true,
      }),
      text(polar(50, angle, hub), "d", "field", 5),
      text(polar(50, angle + Math.PI / (2 * pairs), hub), "q", "force", 5),
    );

    // Current plane: second quadrant, origin at the lower right.
    const origin: Vec = [90, -44],
      scale = 70 / m.limit_A;
    const map = (id: number, iq: number): Vec => [
      origin[0] + id * scale,
      origin[1] + iq * scale,
    ];
    const visible = ([x, y]: Vec) => x >= 6 && x <= 97 && y >= -44 && y <= 36;
    const clipped = (points: Vec[], style: Parameters<typeof line>[1]) => {
      let run: Vec[] = [];
      const out: Shape[] = [];
      for (const v of [...points, undefined]) {
        if (v && visible(v)) run.push(v);
        else {
          if (run.length > 1) out.push(line(run, style));
          run = [];
        }
      }
      return out;
    };
    const ellipse = voltageEllipse(m, p.speed);
    const boundary = clipped(
      Array.from({ length: 181 }, (_, i) => {
        const [d, q] = ellipse.point((i * Math.PI) / 90);
        return map(d, q);
      }),
      { stroke: "field", width: 1.1 },
    );
    shapes.push(
      line([map(-1.18 * m.limit_A, 0), map(0.08 * m.limit_A, 0)], {
        stroke: "muted",
        width: 0.5,
      }),
      line([map(0, 0), map(0, 1.14 * m.limit_A)], {
        stroke: "muted",
        width: 0.5,
      }),
      text(
        map(-1.18 * m.limit_A, -0.07 * m.limit_A),
        "id",
        "muted",
        4,
        "start",
      ),
      text(map(0.02 * m.limit_A, 1.17 * m.limit_A), "iq", "muted", 4),
      line(arcPoints(origin, 70, Math.PI / 2, Math.PI, 36), {
        stroke: "metal",
        width: 1.1,
      }),
      ...boundary,
      ...clipped(
        Array.from({ length: 25 }, (_, i) => {
          const v = mtpa(m, (i * m.limit_A) / 24);
          return map(v.id, v.iq);
        }),
        { stroke: "force", width: 0.9, dash: true },
      ),
      text(
        [52, 55],
        "current limit " + fixed(m.limit_A, 0) + " A",
        "metal",
        4.5,
      ),
      text(
        [52, 49],
        boundary.length
          ? "voltage limit at " + thousands(p.speed) + " rpm"
          : "voltage limit lies outside this view",
        "field",
        4.5,
      ),
      text([52, 43], "maximum torque per ampere", "force", 4.5),
    );
    if (!point.open) {
      const tip = map(point.id_A, point.iq_A);
      shapes.push(
        line([origin, tip], { stroke: "accent", width: 1.4 }),
        circle(tip, 1.9, { fill: "accent" }),
      );
    }
    shapes.push(
      text(
        [0, -55],
        point.open
          ? "drive open · no torque"
          : fixed(point.torque_Nm, 1) +
              " N·m" +
              (point.limited
                ? " · voltage limited"
                : point.weakening
                  ? " · field weakening"
                  : " · MTPA") +
              " · id " +
              fixed(point.id_A, 0) +
              " A · iq " +
              fixed(point.iq_A, 0) +
              " A",
        "accent",
        5,
      ),
    );
    return shapes;
  },
  checks(p) {
    const { m, command, point, sweep } = state(p);
    presetRows ??= presetComparison();
    const at8000 = presetRows.find((r) => r.rpm === 8000)!;
    const worst = presetRows.reduce(
      (acc, r) => ({
        torque: Math.max(
          acc.torque,
          Math.abs(r.mine.shaft_Nm - r.reference.torque),
        ),
        amps: Math.max(
          acc.amps,
          Math.abs(r.mine.id_A - r.drive.id_A),
          Math.abs(r.mine.iq_A - r.drive.iq_A),
        ),
        circle: Math.max(acc.circle, r.circleError, Math.abs(r.axes - 1)),
      }),
      { torque: 0, amps: 0, circle: 0 },
    );

    const powered = sweep.filter((r) => !r.open);
    const volts = Math.max(0, ...powered.map((r) => r.phase_V / r.limit_V)),
      amps = Math.max(0, ...sweep.map((r) => r.current_A / m.limit_A));

    const base = point.base_rpm;
    const before = salientDrive(m, base * (1 - 1e-6), command),
      after = salientDrive(m, base * (1 + 1e-6), command);
    const jump = (a: number, b: number) =>
      Math.abs(a - b) <= 1e-4 * Math.max(1, Math.abs(a), Math.abs(b));

    const w = p.speed * rpmRad;
    const residual = point.input_W - point.torque_Nm * w;

    // Scan the current angle at the commanded amplitude.
    const best = mtpa(m, command);
    let scanned = 0;
    for (let i = 0; i <= 3600; i++) {
      const a = (i * Math.PI) / 3600;
      scanned = Math.max(
        scanned,
        salientTorque(m, command * Math.cos(a), command * Math.sin(a)),
      );
    }
    const closed = salientTorque(m, best.id, best.iq);

    // Sample the half disc of allowed currents for a better torque.
    let sampled = 0;
    for (let i = 1; i <= 60; i++)
      for (let j = 0; j <= 90; j++) {
        const r = (m.limit_A * i) / 60,
          a = (j * Math.PI) / 90;
        const d = r * Math.cos(a),
          q = r * Math.sin(a);
        if (salientVolts(m, p.speed, d, q).phase <= point.limit_V)
          sampled = Math.max(sampled, salientTorque(m, d, q));
      }
    const target = Math.min(point.wanted_Nm, sampled);

    return [
      check(
        "With Ld = Lq the result reduces to the existing equal-inductance solver and the voltage boundary is a circle",
        worst.torque < 1e-6 && worst.amps < 1e-5 && worst.circle < 1e-9,
        `PM preset at 65% and 25 °C, 8,000 rpm: ${fixed(at8000.mine.shaft_Nm)} N·m after drag here against ${fixed(at8000.reference.torque)} N·m from the preset, with id ${fixed(at8000.mine.id_A)} A and iq ${fixed(at8000.mine.iq_A)} A. Largest difference over seven speeds ${worst.torque.toExponential(1)} N·m. Axis ratio of the boundary ${fixed(at8000.axes, 6)}.`,
      ),
      check(
        "Voltage and current stay within their limits at every speed where the drive is closed",
        volts <= 1 + 1e-9 && amps <= 1 + 1e-9,
        `Over 0–${thousands(topRpm)} rpm the largest phase voltage is ${fixed(100 * volts, 3)}% of its limit and the largest current ${fixed(100 * amps, 3)}% of its limit.`,
      ),
      check(
        "Torque, current and copper loss are continuous through base speed",
        jump(before.torque_Nm, after.torque_Nm) &&
          jump(before.current_A, after.current_A) &&
          jump(before.copper_W, after.copper_W),
        `At ${fixed(base, 1)} rpm: ${fixed(before.torque_Nm, 4)} N·m just below and ${fixed(after.torque_Nm, 4)} N·m just above, with ${fixed(before.copper_W, 2)} W and ${fixed(after.copper_W, 2)} W of copper loss.`,
      ),
      check(
        "Electrical input less electromagnetic power equals the copper loss 1.5·R·(id² + iq²)",
        near(residual, point.copper_W, 1e-9, 1e-6),
        `1.5·(vd·id + vq·iq) − T·ω = ${fixed(residual, 3)} W against ${fixed(point.copper_W, 3)} W.`,
      ),
      check(
        "No other current angle gives more torque per ampere than the closed-form MTPA angle",
        scanned <= closed * (1 + 1e-12) + 1e-12 &&
          near(scanned, closed, 1e-6, 1e-9),
        `Closed form ${fixed(closed, 4)} N·m at id ${fixed(best.id)} A against ${fixed(scanned, 4)} N·m from a scan of 3,601 angles at ${fixed(command, 1)} A.`,
      ),
      check(
        "The torque delivered is the command or, failing that, the most that both limits allow",
        point.open
          ? sampled === 0 || command === 0
          : point.torque_Nm >= target * (1 - 1e-9) &&
              point.torque_Nm <= point.wanted_Nm * (1 + 1e-9),
        `Delivered ${fixed(point.torque_Nm, 3)} N·m. Command ${fixed(point.wanted_Nm, 3)} N·m. Best of 5,460 sampled currents inside both limits ${fixed(sampled, 3)} N·m.`,
      ),
    ];
  },
};

export { state as salientState };
