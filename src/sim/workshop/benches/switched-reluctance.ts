import { rad, rpmRad } from "../../common";
import { arcPoints, circle, line, polar, polygon, rect, text } from "../shapes";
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

// A 6/4 switched reluctance motor with an idealised, unsaturated phase
// inductance. Angles are mechanical degrees from the unaligned position of
// a phase and repeat every rotor pole pitch (90°).
//
//   L(θ)  flat at Lu, a linear rise over the narrower pole arc, flat at La
//         while the wider pole still covers the narrower one, then the
//         mirror image back down
//   T     = ½·i²·dL/dθ per phase, whatever the sign of i
//
// Each phase carries a flat current between its turn-on and turn-off
// angles. The phases follow one another a stroke angle (30°) apart.
export type SrmMachine = {
  aligned_H: number;
  unaligned_H: number;
  statorArc_deg: number;
  rotorArc_deg: number;
};
export const srm = { phases: 3, rotorPoles: 4, pitch_deg: 90, stroke_deg: 30 };
const strokesPerTurn = srm.phases * srm.rotorPoles;

const wrap = (theta: number) =>
  ((theta % srm.pitch_deg) + srm.pitch_deg) % srm.pitch_deg;

// Corner angles of the profile. Overlap starts when the pole edges meet
// and is complete when the narrower pole is fully covered.
export function corners(m: SrmMachine) {
  const half = srm.pitch_deg / 2;
  const rise = half - (m.statorArc_deg + m.rotorArc_deg) / 2,
    full = half - Math.abs(m.rotorArc_deg - m.statorArc_deg) / 2;
  return { rise, full, fall: srm.pitch_deg - full, end: srm.pitch_deg - rise };
}

export function inductance(m: SrmMachine, theta_deg: number) {
  const c = corners(m),
    t = wrap(theta_deg),
    x = t <= srm.pitch_deg / 2 ? t : srm.pitch_deg - t; // mirror symmetry
  const f = Math.min(1, Math.max(0, (x - c.rise) / (c.full - c.rise)));
  return m.unaligned_H + (m.aligned_H - m.unaligned_H) * f;
}

// dL/dθ in H/rad. On a corner it takes the value just after the corner.
export function inductanceSlope(m: SrmMachine, theta_deg: number) {
  const c = corners(m),
    t = wrap(theta_deg),
    steep = (m.aligned_H - m.unaligned_H) / ((c.full - c.rise) * rad);
  return t >= c.rise && t < c.full
    ? steep
    : t >= c.fall && t < c.end
      ? -steep
      : 0;
}

// True between turn-on and turn-off. An empty window never conducts.
export const conducts = (
  on_deg: number,
  off_deg: number,
  theta_deg: number,
) => {
  const t = wrap(theta_deg);
  return off_deg > on_deg && t >= on_deg && t < off_deg;
};

export type Firing = { amps: number; on_deg: number; off_deg: number };

// Torque of phase k (0, 1, 2 in firing order) with phase 0 at theta.
export function phaseTorque(
  m: SrmMachine,
  f: Firing,
  theta_deg: number,
  phase = 0,
) {
  const t = theta_deg - phase * srm.stroke_deg;
  return conducts(f.on_deg, f.off_deg, t)
    ? 0.5 * f.amps * f.amps * inductanceSlope(m, t)
    : 0;
}

export const totalTorque = (m: SrmMachine, f: Firing, theta_deg: number) =>
  phaseTorque(m, f, theta_deg, 0) +
  phaseTorque(m, f, theta_deg, 1) +
  phaseTorque(m, f, theta_deg, 2);

// Mechanical work of one phase over one stroke, from the two ends of its
// conduction window: W = ½·I²·(L(off) − L(on)).
export const strokeWork_J = (m: SrmMachine, f: Firing) =>
  f.off_deg > f.on_deg
    ? 0.5 *
      f.amps *
      f.amps *
      (inductance(m, Math.min(f.off_deg, srm.pitch_deg)) -
        inductance(m, f.on_deg))
    : 0;

// Total torque is piecewise constant. Its breakpoints are the profile
// corners and the switching angles of all three phases.
export function torqueWave(m: SrmMachine, f: Firing) {
  const c = corners(m);
  const cuts = new Set<number>([0, srm.pitch_deg]);
  for (let k = 0; k < srm.phases; k++)
    for (const a of [c.rise, c.full, c.fall, c.end, f.on_deg, f.off_deg])
      cuts.add(wrap(a + k * srm.stroke_deg));
  const edges = [...cuts].sort((a, b) => a - b);
  let work = 0,
    min = Infinity,
    max = -Infinity;
  for (let i = 1; i < edges.length; i++) {
    const width = edges[i] - edges[i - 1];
    if (width < 1e-9) continue;
    const torque = totalTorque(m, f, (edges[i] + edges[i - 1]) / 2);
    work += torque * width * rad;
    min = Math.min(min, torque);
    max = Math.max(max, torque);
  }
  return {
    mean_Nm: work / (srm.pitch_deg * rad),
    min_Nm: min,
    max_Nm: max,
  };
}

// Energy bookkeeping for one phase over one stroke with a current that
// ramps linearly over `ramp_deg` at each end. Electrical energy is ∮ i·dλ
// with λ = L·i, mechanical work is ∫ ½·i²·dL, both by the trapezoid rule.
export function strokeEnergy(m: SrmMachine, f: Firing, ramp_deg = 0.5) {
  const steps = 4000,
    from = f.on_deg - ramp_deg,
    to = f.off_deg + ramp_deg;
  if (!(f.off_deg > f.on_deg)) return { electrical_J: 0, mechanical_J: 0 };
  const current = (t: number) =>
    f.amps *
    Math.min(
      1,
      Math.max(0, (t - from) / ramp_deg),
      Math.max(0, (to - t) / ramp_deg),
    );
  let electrical = 0,
    mechanical = 0,
    lastI = 0,
    lastL = inductance(m, from);
  for (let j = 1; j <= steps; j++) {
    const t = from + ((to - from) * j) / steps,
      i = current(t),
      L = inductance(m, t);
    electrical += 0.5 * (i + lastI) * (L * i - lastL * lastI);
    mechanical += 0.25 * (i * i + lastI * lastI) * (L - lastL);
    lastI = i;
    lastL = L;
  }
  return { electrical_J: electrical, mechanical_J: mechanical };
}

const machineOf = (p: Params): SrmMachine => ({
  aligned_H: p.la / 1000,
  unaligned_H: p.lu / 1000,
  statorArc_deg: p.sarc,
  rotorArc_deg: p.rarc,
});
const firingOf = (p: Params): Firing => ({
  amps: p.sign === 1 ? -p.amps : p.amps,
  on_deg: p.on,
  off_deg: p.off,
});

function compute(p: Params) {
  const m = machineOf(p),
    f = firingOf(p);
  return { m, f, wave: torqueWave(m, f), work: strokeWork_J(m, f) };
}
let memo: { key: string; value: ReturnType<typeof compute> } | undefined;
function state(p: Params) {
  const key = JSON.stringify(p);
  if (memo?.key !== key) memo = { key, value: compute(p) };
  return memo.value;
}

const fixed = (v: number, digits = 2) => v.toFixed(digits);
const grid = Array.from({ length: 361 }, (_, i) => i / 4);

export const switchedReluctance: Bench = {
  id: "switched-reluctance",
  name: "Switched reluctance motor",
  family: "Motors and drives",
  question:
    "Why does a switched reluctance motor turn the same way whichever direction its phase current flows?",
  summary:
    "Reverse the current and nothing changes. Then move the turn-on and turn-off angles: the smoothest torque comes from firing each phase for one stroke of rising inductance, and firing after alignment makes the motor brake.",
  source: {
    label: "MathWorks · Switched Reluctance Machine",
    url: "https://www.mathworks.com/help/simscape-electrical/ref/switchedreluctancemachine.html",
  },
  limits: [
    "The inductance profile is linear and unsaturated. Real machines saturate heavily near alignment, which raises the energy converted per stroke above what this model allows.",
    "Phase current is a flat pulse that switches instantly. The supply voltage, winding resistance and the time current needs to rise and fall are left out, so there is no speed limit here.",
    "Fringing rounds the corners of a real profile. Mutual coupling between phases, iron loss and acoustic noise are not modelled.",
    "The default inductances and pole arcs are assumed, illustrative values for a 6/4 machine.",
  ],
  controls: [
    {
      title: "Excitation",
      items: [
        control("amps", "Phase current", 20, 0, 40, "A"),
        choice("sign", "Current direction", ["Forward", "Reversed"]),
        control("on", "Turn-on angle", 16, 0, 60, "°"),
        control("off", "Turn-off angle", 42, 0, 90, "°"),
      ],
    },
    {
      title: "Machine",
      items: [
        control("la", "Aligned inductance", 60, 20, 120, "mH"),
        control("lu", "Unaligned inductance", 8, 2, 20, "mH"),
        control("sarc", "Stator pole arc", 30, 20, 40, "°"),
        control("rarc", "Rotor pole arc", 32, 20, 45, "°"),
      ],
    },
    {
      title: "Shaft",
      items: [control("speed", "Shaft speed", 1500, 0, 6000, "rpm", 50)],
    },
  ],
  solve(p) {
    const { m, f, wave, work } = state(p);
    const c = corners(m);
    const steep = (m.aligned_H - m.unaligned_H) / ((c.full - c.rise) * rad);
    const on = inductance(m, f.on_deg),
      off = inductance(m, Math.min(f.off_deg, srm.pitch_deg));
    const window = f.off_deg > f.on_deg;
    // Supplied while the phase is on: ½·L(on)·I² to build the field plus
    // I²·ΔL during the dwell. ½·L(off)·I² comes back at turn-off.
    const supplied = window ? f.amps ** 2 * (0.5 * on + (off - on)) : 0;
    return {
      readings: [
        {
          label: "Average torque",
          value: wave.mean_Nm,
          unit: "N·m",
          digits: 2,
        },
        {
          label: "Torque ripple, peak to peak",
          value: wave.max_Nm - wave.min_Nm,
          unit: "N·m",
          digits: 2,
        },
        {
          label: "Lowest total torque",
          value: wave.min_Nm,
          unit: "N·m",
          digits: 2,
        },
        {
          label: "Highest total torque",
          value: wave.max_Nm,
          unit: "N·m",
          digits: 2,
        },
        {
          label: "Work per stroke",
          value: work,
          unit: "J",
          digits: 3,
        },
        {
          label: "Shaft power",
          value: (wave.mean_Nm * p.speed * rpmRad) / 1000,
          unit: "kW",
          digits: 3,
        },
        {
          label: "Strokes per second",
          value: (strokesPerTurn * p.speed) / 60,
          unit: "Hz",
          digits: 0,
        },
        {
          label: "Inductance at turn-on",
          value: on * 1000,
          unit: "mH",
          digits: 2,
        },
        {
          label: "Inductance at turn-off",
          value: off * 1000,
          unit: "mH",
          digits: 2,
        },
        {
          label: "Field energy returned at turn-off",
          value: window ? 0.5 * off * f.amps ** 2 : 0,
          unit: "J",
          digits: 3,
        },
        {
          label: "Share of supplied energy converted",
          value: supplied > 0 ? (100 * work) / supplied : 0,
          unit: "%",
        },
        {
          label: "Motional EMF on the rising slope",
          value: Math.abs(f.amps) * steep * p.speed * rpmRad,
          unit: "V",
        },
        {
          label: "Rising slope begins",
          value: c.rise,
          unit: "°",
        },
        {
          label: "Poles fully overlapped",
          value: c.full,
          unit: "°",
        },
      ],
      warning: !window
        ? "Turn-off is not after turn-on, so no phase conducts."
        : p.amps === 0
          ? "No current, no torque."
          : wave.mean_Nm < -1e-9
            ? "Firing on the falling slope. The machine is braking."
            : wave.min_Nm <= 1e-9 && wave.mean_Nm > 0
              ? "There are rotor positions with no torque. It may not start from there."
              : undefined,
    };
  },
  plots(p) {
    const { m, f } = state(p);
    const offs = Array.from({ length: 91 }, (_, i) => i);
    return [
      {
        title: "Inductance and current of one phase",
        axis: "Angle from unaligned (°)",
        unit: "% peak",
        lines: [
          {
            label: "Inductance",
            points: grid.map((x) => ({
              x,
              y: (100 * inductance(m, x)) / m.aligned_H,
            })),
          },
          {
            label: "Current",
            points: grid.map((x) => ({
              x,
              y: conducts(f.on_deg, f.off_deg, x) ? 100 * Math.sign(f.amps) : 0,
            })),
          },
        ],
        marker: { x: f.on_deg, label: "Turn-on" },
      },
      {
        title: "Torque over one rotor pole pitch",
        axis: "Angle from unaligned (°)",
        unit: "N·m",
        lines: [
          {
            label: "Total",
            points: grid.map((x) => ({ x, y: totalTorque(m, f, x) })),
          },
          ...[0, 1, 2].map((k) => ({
            label: "Phase " + "abc"[k],
            points: grid.map((x) => ({ x, y: phaseTorque(m, f, x, k) })),
          })),
        ],
      },
      {
        title: "Average torque against turn-off angle",
        axis: "Turn-off angle (°)",
        unit: "N·m",
        lines: [
          {
            label: "Turn-on at " + f.on_deg + "°",
            points: offs.map((x) => ({
              x,
              y:
                (strokesPerTurn * strokeWork_J(m, { ...f, off_deg: x })) /
                (2 * Math.PI),
            })),
          },
        ],
        marker: { x: f.off_deg, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const { m, f, wave } = state(p);
    const hub: Vec = [-46, 0];
    // The rotor advances one pole pitch per cycle. It rests when there is
    // no torque or no speed. With braking torque the load drives the shaft.
    const moving = Math.abs(wave.mean_Nm) > 1e-9 && p.speed > 0;
    const rotor = (moving ? phase : 0.12) * srm.pitch_deg; // degrees
    // Phase a's poles lie on the horizontal axis. θ = 45° is alignment.
    const thetaA = wrap(rotor + srm.pitch_deg / 2);
    const tones = ["hot", "cool", "force"] as const;
    const shapes: Shape[] = [
      circle(hub, 52, { fill: "dark", stroke: "metal", width: 1 }),
      circle(hub, 44, { fill: "muted", opacity: 0.16 }),
    ];
    const flux: Shape[] = [];
    const slot = (60 - m.statorArc_deg) * rad; // angle between stator poles
    const halfS = (m.statorArc_deg * rad) / 2,
      halfR = (m.rotorArc_deg * rad) / 2;
    // In firing order the stator steps backwards by 60° while the rotor
    // moves forwards by 30°.
    for (let k = 0; k < srm.phases; k++) {
      const theta = thetaA - k * srm.stroke_deg;
      const on = conducts(f.on_deg, f.off_deg, theta) && p.amps > 0;
      for (const side of [0, Math.PI]) {
        const axis = -k * 60 * rad + side;
        shapes.push(
          polygon(
            [
              ...arcPoints(hub, 45, axis - halfS, axis + halfS, 6),
              ...arcPoints(hub, 30.6, axis + halfS, axis - halfS, 6),
            ],
            { fill: "metal" },
          ),
        );
        // Coil sides either side of the pole, sized to the slot between poles.
        for (const edge of [-1, 1])
          shapes.push(
            polygon(
              [
                polar(43, axis + edge * (halfS + 0.06 * slot), hub),
                polar(43, axis + edge * (halfS + 0.42 * slot), hub),
                polar(33.5, axis + edge * (halfS + 0.42 * slot), hub),
                polar(33.5, axis + edge * (halfS + 0.06 * slot), hub),
              ],
              { fill: tones[k], opacity: on ? 1 : 0.22 },
            ),
          );
        // One letter per phase: the opposite pole belongs to it too.
        if (side === 0)
          shapes.push(
            text(
              polar(48.3, axis, hub),
              "abc"[k],
              on ? tones[k] : "muted",
              4.5,
            ),
          );
      }
      if (on)
        flux.push(
          line(
            [
              polar(44, -k * 60 * rad, hub),
              polar(44, -k * 60 * rad + Math.PI, hub),
            ],
            { stroke: "field", width: 1.2, dash: true },
          ),
        );
    }
    // Rotor: four salient poles on a round core.
    const outline: Vec[] = [];
    for (let i = 0; i < srm.rotorPoles; i++) {
      const axis = rotor * rad + (i * Math.PI) / 2;
      outline.push(
        polar(17, axis - halfR * 1.5, hub),
        ...arcPoints(hub, 29.6, axis - halfR, axis + halfR, 6),
        polar(17, axis + halfR * 1.5, hub),
      );
    }
    shapes.push(
      polygon(outline, { fill: "accent", opacity: 0.9 }),
      ...flux,
      circle(hub, 5, { fill: "dark" }),
    );

    // Inductance of phase a against angle, with its conduction window.
    const x0 = 24,
      y0 = -34,
      width = 70,
      height = 36;
    const px = (t: number) => x0 + (width * t) / srm.pitch_deg,
      py = (L: number) => y0 + (height * L) / Math.max(m.aligned_H, 1e-9);
    if (f.off_deg > f.on_deg && p.amps > 0)
      shapes.push(
        rect(
          px(f.on_deg),
          y0,
          px(Math.min(90, f.off_deg)) - px(f.on_deg),
          height + 4,
          {
            fill: "hot",
            opacity: 0.22,
          },
        ),
      );
    const c = corners(m);
    shapes.push(
      line(
        [
          [x0, y0],
          [x0 + width, y0],
        ],
        { stroke: "muted", width: 0.5 },
      ),
      line(
        [0, c.rise, c.full, c.fall, c.end, 90].map((t): Vec => [
          px(t),
          py(inductance(m, t)),
        ]),
        { stroke: "metal", width: 1.2 },
      ),
      circle([px(thetaA), py(inductance(m, thetaA))], 1.8, { fill: "accent" }),
      text(
        [x0 + width / 2, y0 + height + 8],
        "phase a inductance (shaded: on)",
        "metal",
        4,
      ),
      text([x0, y0 - 6], "unaligned", "muted", 4, "start"),
      text([x0 + width / 2, y0 - 6], "aligned", "muted", 4),
      text([55, 50], "average " + fixed(wave.mean_Nm, 2) + " N·m", "accent", 6),
      text(
        [55, 41],
        "now " +
          fixed(totalTorque(m, f, thetaA), 2) +
          " N·m · " +
          (p.sign === 1
            ? "current reversed"
            : moving
              ? fixed(p.speed, 0) + " rpm"
              : "rotor at rest"),
        "muted",
        4.2,
      ),
    );
    return shapes;
  },
  checks(p) {
    const { m, f, wave, work } = state(p);
    const back = { ...f, amps: -f.amps };
    // Angles chosen to miss every profile corner and switching angle.
    const samples = [
      3.137, 17.291, 29.433, 44.619, 52.873, 61.207, 78.551, 88.319,
    ];
    // Forward torque from the slope against reversed-current torque from a
    // finite difference of the co-energy ½·L·i².
    const h = 1e-3;
    const worst = Math.max(
      ...samples.map((t) =>
        Math.abs(
          totalTorque(m, f, t) -
            [0, 1, 2].reduce((sum, k) => {
              const a = t - k * srm.stroke_deg;
              return conducts(back.on_deg, back.off_deg, a)
                ? sum +
                    (0.5 *
                      back.amps ** 2 *
                      (inductance(m, a + h) - inductance(m, a - h))) /
                      (2 * h * rad)
                : sum;
            }, 0),
        ),
      ),
    );
    // ∫ T dθ over the window by a fine midpoint sum.
    let integral = 0;
    const steps = 9000;
    if (f.off_deg > f.on_deg)
      for (let j = 0; j < steps; j++) {
        const t = f.on_deg + ((f.off_deg - f.on_deg) * (j + 0.5)) / steps;
        integral +=
          (phaseTorque(m, f, t) * (f.off_deg - f.on_deg) * rad) / steps;
      }
    const scale = 0.5 * f.amps ** 2 * (m.aligned_H - m.unaligned_H) + 1e-9;
    const fromStrokes = (strokesPerTurn * work) / (2 * Math.PI);
    const energy = strokeEnergy(m, f);
    const mirrored = strokeWork_J(m, {
      ...f,
      on_deg: srm.pitch_deg - f.off_deg,
      off_deg: srm.pitch_deg - f.on_deg,
    });
    return [
      check(
        "Reversing the current leaves the torque unchanged; over one stroke the mechanical work equals the integral of ½·i²·dL",
        worst <= 1e-6 * scale + 1e-9 &&
          Math.abs(integral - work) <= 2e-3 * scale,
        `Largest torque difference between +${fixed(Math.abs(f.amps), 0)} A and −${fixed(Math.abs(f.amps), 0)} A at eight angles: ${worst.toExponential(1)} N·m. ∫T·dθ = ${fixed(integral, 4)} J against ½·I²·ΔL = ${fixed(work, 4)} J.`,
      ),
      check(
        "Average torque is the work per stroke times twelve strokes per turn, divided by 2π",
        Math.abs(wave.mean_Nm - fromStrokes) <= 1e-9 * scale + 1e-12,
        `Mean of the torque waveform ${fixed(wave.mean_Nm, 4)} N·m against 12 × ${fixed(work, 4)} J / 2π = ${fixed(fromStrokes, 4)} N·m.`,
      ),
      check(
        "Over a stroke the net electrical energy ∮i·dλ equals the mechanical work",
        Math.abs(energy.electrical_J - energy.mechanical_J) <= 2e-3 * scale,
        `With the current ramped over 0.5° at each end: ${fixed(energy.electrical_J, 4)} J electrical against ${fixed(energy.mechanical_J, 4)} J mechanical.`,
      ),
      check(
        "Firing at the mirrored angles on the falling slope gives equal and opposite work",
        near(mirrored, -work, 1e-9, 1e-12),
        `${fixed(work, 4)} J when firing ${f.on_deg}°–${f.off_deg}° against ${fixed(mirrored, 4)} J when firing ${srm.pitch_deg - f.off_deg}°–${srm.pitch_deg - f.on_deg}°.`,
      ),
    ];
  },
};

export { state as reluctanceState };
