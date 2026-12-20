import { defaults, getMachine } from "../../catalog";
import { rpmRad } from "../../common";
import { motor } from "../../electric";
import {
  arcPoints,
  arrow,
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
  type Tone,
  type Vec,
} from "../types";

// Round-rotor synchronous motor in the rotor frame, with the conventions
// of the permanent-magnet preset: peak phase values, motor sign, and
//   vd = R·id − X·iq        vq = R·iq + X·id + E        T = 1.5·K·iq
// with E = ω·K, X = ω·pairs·L and K = pairs × flux linkage. The only new
// physics is that the flux linkage follows the rotor field current.

const machine = getMachine("pmsm");
const preset = defaults(machine);
// The stator is the preset's own. The rotor is assumed: unsaturated, and
// producing the magnet's flux linkage at matchField_A.
export const stator = {
  ohms: preset.resistance,
  henry: preset.inductance / 1000,
  pairs: preset.pairs,
  linkage_Wb: preset.ke,
};
export const matchField_A = 6; // assumed

export type WoundField = {
  rpm: number;
  torque_Nm: number; // load to carry
  field_A: number;
  fieldOhms: number;
  link_V: number; // DC link. The phase voltage limit is link / √3.
  limit_A: number; // peak phase current
};

// Smallest armature current that carries the torque inside the voltage
// and current limits: no d-axis current while the voltage fits, otherwise
// the least negative d-axis current on the voltage circle.
export function fieldOriented(
  V: number,
  limit_A: number,
  R: number,
  X: number,
  E: number,
  K: number,
  torque_Nm: number,
) {
  const A = R * R + X * X;
  const centerD = A > 0 ? (-X * E) / A : 0,
    centerQ = A > 0 ? (-R * E) / A : 0,
    radius = A > 0 ? V / Math.sqrt(A) : 0;
  const wanted = K > 0 ? Math.max(0, torque_Nm) / (1.5 * K) : 0;
  function direct(q: number) {
    if (Math.hypot(X * q, E + R * q) <= V) return 0;
    const square = radius ** 2 - (q - centerQ) ** 2;
    if (square < 0) return undefined;
    const d = Math.min(0, centerD + Math.sqrt(square));
    return Math.hypot(d, q) <= limit_A ? d : undefined;
  }
  const unavailable = direct(0) === undefined;
  let iq = 0,
    id = 0;
  if (!unavailable) {
    iq = Math.min(wanted, limit_A);
    if (direct(iq) === undefined) {
      let low = 0,
        high = iq;
      for (let i = 0; i < 60; i++) {
        const mid = (low + high) / 2;
        if (direct(mid) === undefined) high = mid;
        else low = mid;
      }
      iq = low;
    }
    id = direct(iq)!;
  }
  return { id, iq, wanted, unavailable };
}

export function woundFieldPoint(m: WoundField) {
  const w = m.rpm * rpmRad;
  const K = (stator.pairs * stator.linkage_Wb * m.field_A) / matchField_A;
  const E = w * K,
    X = w * stator.pairs * stator.henry,
    R = stator.ohms,
    V = m.link_V / Math.sqrt(3);
  const { id, iq, wanted, unavailable } = fieldOriented(
    V,
    m.limit_A,
    R,
    X,
    E,
    K,
    m.torque_Nm,
  );
  const vd = R * id - X * iq,
    vq = R * iq + X * id + E;
  const torque_Nm = 1.5 * K * iq;
  const amps = Math.hypot(id, iq),
    volts = Math.hypot(vd, vq);
  const stator_W = 1.5 * R * amps * amps;
  const field_V = m.field_A * m.fieldOhms;
  const rotor_W = field_V * m.field_A;
  const terminal_W = 1.5 * (vd * id + vq * iq);
  return {
    K,
    E,
    X,
    V,
    id,
    iq,
    vd,
    vq,
    amps,
    volts,
    torque_Nm,
    wanted_A: wanted,
    unavailable,
    short: unavailable || torque_Nm < m.torque_Nm * (1 - 1e-9) - 1e-12,
    powerFactor: amps > 0 && volts > 0 ? terminal_W / (1.5 * volts * amps) : 1,
    shaft_W: torque_Nm * w,
    stator_W,
    field_V,
    rotor_W,
    terminal_W,
    input_W: terminal_W + rotor_W,
    loss_W: stator_W + rotor_W,
  };
}

// The classic V-curve case: the terminal voltage is held at V whatever the
// excitation, as on a stiff bus. δ is the angle of V ahead of E. Past
// pull-out the angle is clamped and the torque is no longer met.
export function fixedVoltagePoint(
  V: number,
  R: number,
  X: number,
  E: number,
  K: number,
  torque_Nm: number,
) {
  const A = R * R + X * X,
    Z = Math.sqrt(A),
    beta = Math.atan2(X, R);
  const wanted = K > 0 ? torque_Nm / (1.5 * K) : 0;
  // iq = (V·Z·cos(δ − β) − R·E) / A must equal the wanted current.
  const cosine = V * Z > 0 ? (A * wanted + R * E) / (V * Z) : 2;
  const pulledOut = !(K > 0) || cosine > 1;
  const delta = beta - Math.acos(Math.max(-1, Math.min(1, cosine)));
  const vd = -V * Math.sin(delta),
    vq = V * Math.cos(delta);
  const id = A > 0 ? (R * vd + X * (vq - E)) / A : 0,
    iq = A > 0 ? (R * (vq - E) - X * vd) / A : 0;
  const amps = Math.hypot(id, iq);
  return {
    id,
    iq,
    amps,
    delta,
    pulledOut,
    powerFactor: amps > 0 && V > 0 ? (vd * id + vq * iq) / (V * amps) : 1,
  };
}

// The existing permanent-magnet solver at the same speed, load and limits,
// with field weakening allowed. The preset is commanded by q-axis current
// through its throttle. A zero command would switch that drive off even
// when the back EMF is above the voltage limit, so it is never quite zero.
export function magnetPoint(m: WoundField) {
  const K = stator.pairs * stator.linkage_Wb;
  const wanted = Math.max(m.torque_Nm, 0) / (1.5 * K);
  const p = {
    ...preset,
    voltage: m.link_V,
    amps: m.limit_A,
    weakening: 1,
    throttle: 100 * Math.min(1, Math.max(wanted / m.limit_A, 1e-9)),
  };
  const run = motor(machine, p, m.rpm, 20);
  const drive = run.field!.drive!;
  const torque_Nm = 1.5 * K * drive.iq_A;
  return {
    id: drive.id_A,
    iq: drive.iq_A,
    amps: run.current,
    torque_Nm,
    unavailable: drive.unavailable,
    short: drive.unavailable || torque_Nm < m.torque_Nm * (1 - 1e-6) - 1e-9,
    loss_W: 1.5 * run.field!.resistance * run.current ** 2,
  };
}

// Field current with the lowest total copper loss that still carries the
// load: a scan on a 0.1 A grid, then a golden-section refinement.
export function bestField(m: WoundField, most_A = 10) {
  const cost = (field_A: number) => {
    const point = woundFieldPoint({ ...m, field_A });
    return point.short ? Infinity : point.loss_W;
  };
  let best = 0,
    least = Infinity;
  const steps = Math.round(most_A / 0.1);
  for (let i = 1; i <= steps; i++) {
    const c = cost(i * 0.1);
    if (c < least) [best, least] = [i * 0.1, c];
  }
  if (!Number.isFinite(least)) return { field_A: 0, loss_W: 0, found: false };
  let low = Math.max(0.1, best - 0.1),
    high = Math.min(most_A, best + 0.1);
  const ratio = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 60; i++) {
    const a = high - ratio * (high - low),
      b = low + ratio * (high - low);
    if (cost(a) <= cost(b)) high = b;
    else low = a;
  }
  const field_A = (low + high) / 2;
  const refined = cost(field_A);
  return Number.isFinite(refined) && refined <= least
    ? { field_A, loss_W: refined, found: true }
    : { field_A: best, loss_W: least, found: true };
}

const setupOf = (p: Params): WoundField => ({
  rpm: p.speed,
  torque_Nm: p.load,
  field_A: p.field,
  fieldOhms: p.rotor,
  link_V: p.link,
  limit_A: p.amps,
});

function state(p: Params) {
  const setup = setupOf(p);
  return {
    setup,
    point: woundFieldPoint(setup),
    magnet: magnetPoint(setup),
  };
}

// A conductor seen end on: dot towards the viewer, cross away.
function conductor(at: Vec, level: number, r: number): Shape[] {
  const tone: Tone = level >= 0 ? "hot" : "cool";
  const size = r * Math.min(1, Math.abs(level));
  if (size < 0.08 * r)
    return [circle(at, r, { fill: "dark", stroke: "muted" })];
  const ring = circle(at, r, { fill: "dark", stroke: tone, width: 0.6 });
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

const clampLength = (v: Vec, most: number): Vec => {
  const length = Math.hypot(v[0], v[1]);
  return length > most ? [(v[0] * most) / length, (v[1] * most) / length] : v;
};

export const woundFieldSynchronous: Bench = {
  id: "wound-field-synchronous",
  name: "Wound-field synchronous motor",
  family: "Motors and drives",
  question:
    "When does weakening the field with rotor current waste less power than cancelling a magnet with stator current?",
  summary:
    "At high speed and light load, lower the field current and watch the d-axis current disappear. Then raise the load and see the rotor’s own copper loss decide which motor runs cooler.",
  source: {
    label: "MathWorks · Synchronous Machine Model 1.0",
    url: "https://www.mathworks.com/help/simscape-electrical/ref/synchronousmachinemodel1.0.html",
  },
  related: "pmsm",
  limits: [
    "The stator is the permanent-magnet preset’s. The rotor is assumed: its flux follows field current without saturation and matches the magnet at 6 A.",
    "The rotor is round, so there is no reluctance torque. Real wound rotors are salient and their best current angle is not zero.",
    "Only copper losses are compared. Iron loss, magnet eddy loss, brush or exciter loss, friction and inverter loss are left out, and windings are taken at 20 °C.",
    "Operation is steady. Field current changes slowly in practice because the field winding has a long time constant.",
  ],
  controls: [
    {
      title: "Operating point",
      items: [
        control("speed", "Speed", 11000, 0, 12500, "rpm", 50),
        control("load", "Load torque", 20, 0, 120, "N·m"),
      ],
    },
    {
      title: "Rotor field",
      items: [
        control("field", "Field current", 6, 0, 10, "A", 0.1),
        control("rotor", "Field resistance", 8, 2, 20, "Ω", 0.5),
      ],
    },
    {
      title: "Inverter",
      items: [
        control("link", "DC link voltage", 400, 200, 600, "V", 10),
        control("amps", "Phase current limit (peak)", 280, 100, 500, "A", 10),
      ],
    },
  ],
  solve(p) {
    const { setup, point, magnet } = state(p);
    const best = bestField(setup);
    return {
      readings: [
        {
          label: "Copper loss, wound field",
          value: point.loss_W,
          unit: "W",
          digits: 0,
        },
        {
          label: "Copper loss, permanent magnet",
          value: magnet.loss_W,
          unit: "W",
          digits: 0,
        },
        {
          label: "Rotor supply power",
          value: point.rotor_W,
          unit: "W",
          digits: 0,
        },
        { label: "Field voltage", value: point.field_V, unit: "V", digits: 1 },
        {
          label: "Armature current (peak)",
          value: point.amps,
          unit: "A",
          digits: 1,
        },
        { label: "d-axis current", value: point.id + 0, unit: "A", digits: 1 },
        {
          label: "Magnet motor armature current",
          value: magnet.amps,
          unit: "A",
          digits: 1,
        },
        {
          label: "Magnet motor d-axis current",
          value: magnet.id + 0,
          unit: "A",
          digits: 1,
        },
        { label: "Back EMF (peak)", value: point.E, unit: "V", digits: 1 },
        {
          label: "Phase voltage (peak)",
          value: point.volts,
          unit: "V",
          digits: 1,
        },
        { label: "Phase voltage limit", value: point.V, unit: "V", digits: 1 },
        {
          label: "Power factor",
          value: point.powerFactor,
          unit: "",
          digits: 3,
        },
        {
          label: "Best field current",
          value: best.field_A,
          unit: "A",
          digits: 2,
        },
        {
          label: "Copper loss at best field",
          value: best.loss_W,
          unit: "W",
          digits: 0,
        },
      ],
      warning: point.unavailable
        ? "The back EMF is beyond what the inverter can cancel. Lower the field current."
        : point.short
          ? p.field === 0
            ? "No field, no torque. The rotor needs excitation."
            : "The motor cannot carry this load at this field current."
          : magnet.short
            ? "The permanent-magnet motor cannot carry this load here."
            : undefined,
    };
  },
  plots(p) {
    const { setup, point, magnet } = state(p);
    const fields = Array.from({ length: 101 }, (_, i) => i * 0.1);
    const sweep = fields.map((x) => ({
      x,
      now: woundFieldPoint({ ...setup, field_A: x }),
    }));
    const ceiling = 2 * setup.limit_A;
    const speeds = Array.from({ length: 51 }, (_, i) => i * 250);
    const across = speeds.map((x) => {
      const at = { ...setup, rpm: x };
      return {
        x,
        fixed: woundFieldPoint(at).loss_W,
        best: bestField(at).loss_W,
        magnet: magnetPoint(at).loss_W,
      };
    });
    return [
      {
        title: "V-curve: armature current against field current",
        axis: "Field current (A)",
        unit: "A",
        lines: [
          {
            label: "Inverter",
            points: sweep.map((r) => ({ x: r.x, y: r.now.amps })),
          },
          {
            label: "Fixed voltage",
            points: sweep.map((r) => ({
              x: r.x,
              y: Math.min(
                ceiling,
                fixedVoltagePoint(
                  point.V,
                  stator.ohms,
                  point.X,
                  r.now.E,
                  r.now.K,
                  setup.torque_Nm,
                ).amps,
              ),
            })),
          },
          {
            label: "Magnet motor",
            points: sweep.map((r) => ({ x: r.x, y: magnet.amps })),
          },
        ],
        marker: { x: p.field, label: "Now" },
      },
      {
        title: "Copper loss against field current",
        axis: "Field current (A)",
        unit: "W",
        lines: [
          {
            label: "Stator",
            points: sweep.map((r) => ({ x: r.x, y: r.now.stator_W })),
          },
          {
            label: "Rotor",
            points: sweep.map((r) => ({ x: r.x, y: r.now.rotor_W })),
          },
          {
            label: "Total",
            points: sweep.map((r) => ({ x: r.x, y: r.now.loss_W })),
          },
          {
            label: "Magnet motor",
            points: sweep.map((r) => ({ x: r.x, y: magnet.loss_W })),
          },
        ],
        marker: { x: p.field, label: "Now" },
      },
      {
        title: "Copper loss against speed at this load",
        axis: "Speed (rpm)",
        unit: "W",
        lines: [
          {
            label: "Field as set",
            points: across.map((r) => ({ x: r.x, y: r.fixed })),
          },
          {
            label: "Best field",
            points: across.map((r) => ({ x: r.x, y: r.best })),
          },
          {
            label: "Magnet motor",
            points: across.map((r) => ({ x: r.x, y: r.magnet })),
          },
        ],
        marker: { x: p.speed, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const { point, magnet } = state(p);
    const hub: Vec = [-50, 2];
    const turns = Math.min(3, Math.ceil(p.speed / 4500));
    const theta = 2 * Math.PI * phase * turns + 0.5; // rotor d-axis
    const excitation = p.field / 10;
    // Marks and vectors are scaled to the larger of the two motors' currents.
    const scale_A = Math.max(point.amps, magnet.amps) || 1;
    const shapes: Shape[] = [
      circle(hub, 45, { fill: "dark", stroke: "metal", width: 1.2 }),
      circle(hub, 29, { fill: "dark", stroke: "metal", width: 0.6 }),
    ];
    // Three-phase stator belts. Phase k has its axis at k × 120° and its
    // coil sides a quarter turn either side of that.
    for (let k = 0; k < 3; k++) {
      const axis = (k * 2 * Math.PI) / 3;
      const amps =
        point.id * Math.cos(theta - axis) - point.iq * Math.sin(theta - axis);
      for (const offset of [-0.2, 0.2]) {
        shapes.push(
          ...conductor(
            polar(37, axis + Math.PI / 2 + offset, hub),
            amps / scale_A,
            3.2,
          ),
          ...conductor(
            polar(37, axis - Math.PI / 2 + offset, hub),
            -amps / scale_A,
            3.2,
          ),
        );
      }
    }
    // Rotor: a shank with two pole shoes, and the field coil wound round
    // the shank. The poles are drawn for clarity; the model is round.
    const body: Vec[] = [
      ...arcPoints([0, 0], 27, -0.62, 0.62, 8),
      [17, 15.7],
      [17, 7],
      [-17, 7],
      [-17, 15.7],
      ...arcPoints([0, 0], 27, Math.PI - 0.62, Math.PI + 0.62, 8),
      [-17, -15.7],
      [-17, -7],
      [17, -7],
      [17, -15.7],
    ];
    const place = (points: Vec[]) =>
      rotate(points, theta).map(([x, y]): Vec => [x + hub[0], y + hub[1]]);
    shapes.push(
      polygon(place(body), { fill: "metal", opacity: 0.45, stroke: "metal" }),
    );
    // Current towards the viewer above the shank gives flux along +d.
    for (const x of [-10, 0, 10])
      for (const side of [1, -1])
        shapes.push(
          ...conductor(place([[x, side * 11.5]])[0], side * excitation, 3.4),
        );
    const d: Vec = [Math.cos(theta), Math.sin(theta)],
      q: Vec = [-Math.sin(theta), Math.cos(theta)];
    // Rotor flux along d, and the stator current vector in the same frame.
    const current = clampLength(
      [
        (22 * (point.id * d[0] + point.iq * q[0])) / scale_A,
        (22 * (point.id * d[1] + point.iq * q[1])) / scale_A,
      ],
      22,
    );
    shapes.push(
      arrow(
        [hub[0] - 12 * excitation * d[0], hub[1] - 12 * excitation * d[1]],
        [hub[0] + 24 * excitation * d[0], hub[1] + 24 * excitation * d[1]],
        "field",
      ),
      arrow(hub, [hub[0] + current[0], hub[1] + current[1]], "accent"),
      // Slip rings on the shaft carry the field current.
      circle(hub, 4.5, { fill: "dark", stroke: "accent", width: 1 }),
      circle(hub, 2, { fill: "accent" }),
      text([-98, 54], `field ${p.field.toFixed(1)} A`, "field", 4.5, "start"),
      text([-98, -57], "slip rings", "accent", 4, "start"),
      line(
        [
          [-84, -53],
          [hub[0] - 3.5, hub[1] - 3.5],
        ],
        { stroke: "accent", width: 0.4, opacity: 0.7 },
      ),
      text([hub[0] + 18, -57], p.speed.toFixed(0) + " rpm", "accent", 5),
    );

    // Vector diagram in the rotor frame: d to the right, q up.
    const origin: Vec = [58, -6];
    const radius = 30;
    const volt = radius / point.V,
      amp = 24 / scale_A;
    const tip = (x: number, y: number, most = 48): Vec => {
      const v = clampLength([x, y], most);
      return [origin[0] + v[0], origin[1] + v[1]];
    };
    shapes.push(
      line(
        [
          [origin[0] - 40, origin[1]],
          [origin[0] + 38, origin[1]],
        ],
        { stroke: "muted", width: 0.4 },
      ),
      line(
        [
          [origin[0], origin[1] - 12],
          [origin[0], origin[1] + 52],
        ],
        { stroke: "muted", width: 0.4 },
      ),
      circle(origin, radius, { stroke: "muted", width: 0.6, opacity: 0.8 }),
      text([origin[0] + 38, origin[1] - 6], "d", "muted", 4.5, "end"),
      text([origin[0] + 3, origin[1] + 50], "q", "muted", 4.5, "start"),
      // The magnet motor's current at the same speed and load, for scale.
      line([origin, tip(magnet.id * amp, magnet.iq * amp)], {
        stroke: "muted",
        width: 1,
        dash: true,
      }),
      arrow(origin, tip(0, point.E * volt), "field", "E"),
      arrow(origin, tip(point.vd * volt, point.vq * volt), "hot", "V"),
      arrow(origin, tip(point.id * amp, point.iq * amp), "accent", "I"),
      text([origin[0] - 40, -34], "circle: voltage limit", "muted", 4, "start"),
      text(
        [origin[0] - 40, -41],
        "dashed: magnet motor current",
        "muted",
        4,
        "start",
      ),
      text(
        [origin[0] - 40, -49],
        point.short
          ? "wound field: load not carried"
          : `wound field ${point.loss_W.toFixed(0)} W`,
        !point.short && point.loss_W <= magnet.loss_W ? "good" : "hot",
        4.5,
        "start",
      ),
      text(
        [origin[0] - 40, -56],
        `magnet motor ${magnet.loss_W.toFixed(0)} W`,
        "muted",
        4.5,
        "start",
      ),
    );
    return shapes;
  },
  checks(p) {
    const { setup, point } = state(p);
    const twice = woundFieldPoint({ ...setup, field_A: 2 * setup.field_A });
    const residue = (r: ReturnType<typeof woundFieldPoint>) =>
      r.input_W - r.shaft_W - r.stator_W;
    const scale = Math.max(1, point.terminal_W, point.loss_W);

    // The existing solver against this one, at the matching field current.
    const matched = {
      ...setup,
      field_A: matchField_A,
      torque_Nm: Math.max(1, setup.torque_Nm),
    };
    const mine = woundFieldPoint(matched),
      theirs = magnetPoint(matched);

    // Classic V-curve at fixed inputs: 6,000 rpm and 20 N·m on this link.
    const w = 6000 * rpmRad,
      X = w * stator.pairs * stator.henry,
      V = setup.link_V / Math.sqrt(3),
      shaft_W = 20 * w;
    const classic = (field_A: number) => {
      const K = (stator.pairs * stator.linkage_Wb * field_A) / matchField_A;
      return fixedVoltagePoint(V, stator.ohms, X, w * K, K, 20);
    };
    // Coarse scan for the bottom of the curve, then a golden-section search.
    let bottom = 0.5;
    for (let f = 0.5; f <= 40; f += 0.25)
      if (!classic(f).pulledOut && classic(f).amps < classic(bottom).amps)
        bottom = f;
    let low = Math.max(0.25, bottom - 0.25),
      high = bottom + 0.25;
    const ratio = (Math.sqrt(5) - 1) / 2;
    for (let i = 0; i < 80; i++) {
      const a = high - ratio * (high - low),
        b = low + ratio * (high - low);
      if (classic(a).amps <= classic(b).amps) high = b;
      else low = a;
    }
    const lowest = classic((low + high) / 2);
    // 1.5·(V·I − R·I²) = shaft power has its smaller root at unity factor.
    const unity =
      (V - Math.sqrt(Math.max(0, V * V - (4 * stator.ohms * shaft_W) / 1.5))) /
      (2 * stator.ohms);

    // Loss balance at fixed inputs where the voltage limit is far away.
    const slow: WoundField = {
      ...setup,
      rpm: 1000,
      torque_Nm: 20,
      limit_A: 500,
    };
    const optimum = bestField(slow, 30);
    const atOptimum = woundFieldPoint({ ...slow, field_A: optimum.field_A });
    const K1 = (stator.pairs * stator.linkage_Wb) / matchField_A; // per amp
    const closed = Math.pow(
      (1.5 * stator.ohms * (20 / (1.5 * K1)) ** 2) / slow.fieldOhms,
      0.25,
    );

    // Field weakening both ways at 12,000 rpm and 2 N·m, with the current
    // limit set aside.
    const fast: WoundField = {
      ...setup,
      rpm: 12000,
      torque_Nm: 2,
      limit_A: 1e4,
    };
    const withMagnetFlux = woundFieldPoint({ ...fast, field_A: matchField_A });
    // Step the field down until no d-axis current is needed, then bisect
    // for the largest field current that fits the voltage on its own.
    let strong = matchField_A,
      weak = strong;
    while (weak > 0.1 && woundFieldPoint({ ...fast, field_A: weak }).id < 0) {
      strong = weak;
      weak -= 0.05;
    }
    for (let i = 0; i < 60; i++) {
      const mid = (weak + strong) / 2;
      if (woundFieldPoint({ ...fast, field_A: mid }).id < 0) strong = mid;
      else weak = mid;
    }
    const lowered = woundFieldPoint({ ...fast, field_A: weak });
    return [
      check(
        "Include rotor supply power. At fixed field resistance, doubling field current quadruples rotor copper loss.",
        near(residue(point), point.rotor_W, 1e-9, 1e-9 * scale) &&
          near(twice.rotor_W, 4 * point.rotor_W, 1e-12) &&
          near(
            residue(twice),
            twice.rotor_W,
            1e-9,
            1e-9 * scale + 1e-9 * twice.terminal_W,
          ),
        `Total input less shaft power and stator loss leaves ${Math.abs(residue(point)).toFixed(1)} W at ${setup.field_A} A and ${Math.abs(residue(twice)).toFixed(1)} W at ${2 * setup.field_A} A. Field voltage times current gives ${point.rotor_W.toFixed(1)} W and ${twice.rotor_W.toFixed(1)} W.`,
      ),
      check(
        "Stator terminal power equals shaft power plus armature copper loss",
        near(
          point.terminal_W,
          point.shaft_W + point.stator_W,
          1e-9,
          1e-9 * scale,
        ),
        `1.5·(vd·id + vq·iq) = ${point.terminal_W.toFixed(1)} W. Shaft ${point.shaft_W.toFixed(1)} W plus copper ${point.stator_W.toFixed(1)} W.`,
      ),
      check(
        "At the field current that matches the magnet, the wound rotor draws the same stator current as the permanent-magnet preset",
        Math.abs(mine.id - theirs.id) < 1e-6 * setup.limit_A &&
          Math.abs(mine.iq - theirs.iq) < 1e-6 * setup.limit_A,
        `This bench: id ${mine.id.toFixed(2)} A, iq ${mine.iq.toFixed(2)} A. Existing solver: id ${theirs.id.toFixed(2)} A, iq ${theirs.iq.toFixed(2)} A, at ${matched.torque_Nm} N·m.`,
      ),
      check(
        "On the classic V-curve the armature current is lowest at unity power factor",
        near(lowest.amps, unity, 1e-6) &&
          Math.abs(1 - lowest.powerFactor) < 1e-6 &&
          !lowest.pulledOut,
        `At 6,000 rpm and 20 N·m with the voltage held at ${V.toFixed(1)} V, the lowest current on the curve is ${lowest.amps.toFixed(3)} A at power factor ${lowest.powerFactor.toFixed(4)}. The power balance at unity factor gives ${unity.toFixed(3)} A.`,
      ),
      check(
        "Away from the voltage limit, total copper loss is lowest where rotor and stator losses are equal",
        optimum.found &&
          near(optimum.field_A, closed, 1e-4) &&
          near(atOptimum.rotor_W, atOptimum.stator_W, 1e-3),
        `At 1,000 rpm and 20 N·m the search finds ${optimum.field_A.toFixed(3)} A and the closed form ${closed.toFixed(3)} A. Rotor ${atOptimum.rotor_W.toFixed(1)} W, stator ${atOptimum.stator_W.toFixed(1)} W.`,
      ),
      check(
        "Lowering the field current does the work of negative d-axis current",
        withMagnetFlux.id < 0 &&
          lowered.id === 0 &&
          !lowered.short &&
          near(lowered.volts, lowered.V, 1e-6),
        `At 12,000 rpm and 2 N·m the magnet’s flux needs ${withMagnetFlux.id.toFixed(1)} A on the d-axis. At ${weak.toFixed(2)} A of field the voltage is ${lowered.volts.toFixed(1)} V of ${lowered.V.toFixed(1)} V with none.`,
      ),
    ];
  },
};

export { state as woundState };
