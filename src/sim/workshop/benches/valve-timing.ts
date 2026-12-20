import { defaults, getMachine } from "../../catalog";
import { position } from "../../thermal";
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

// An ideal air-standard four-stroke cycle: cold air with constant specific
// heats, reversible adiabatic compression and expansion, heat added at
// constant volume at top dead centre, and gas exchange at the port
// pressures. Crank angle runs from 0° at the start of the intake stroke.
// The intake valve closes at 180° + ivc and the exhaust valve opens at
// 540° − evo. Geometry is one cylinder of the inline-four preset.
const engine = defaults(getMachine("i4"));
export const gamma = 1.4;
export const gasConstant = 287; // J/kg·K
export const cv = gasConstant / (gamma - 1);
export const swept_m3 =
  (Math.PI / 4) * (engine.bore / 1000) ** 2 * (engine.stroke / 1000);
export const charge_K = 300; // assumed charge temperature at intake closing

export type ValveSetup = {
  ratio: number; // geometric compression ratio
  ivc_deg: number; // intake closes this far after bottom dead centre
  evo_deg: number; // exhaust opens this far before bottom dead centre
  intake_Pa: number;
  exhaust_Pa: number;
  heat_J_kg: number; // heat added per kilogram of trapped charge
};

// Fraction of the stroke uncovered at a crank angle, with the preset's rod.
export const travel = (angle_deg: number) =>
  position(angle_deg, engine.stroke, engine.rod) / engine.stroke;

export function volumeAt(setup: ValveSetup, angle_deg: number) {
  const clearance = swept_m3 / (setup.ratio - 1);
  return clearance + swept_m3 * travel(angle_deg);
}

export function valveCycle(setup: ValveSetup) {
  const pi = setup.intake_Pa,
    pe = setup.exhaust_Pa;
  const clearance = swept_m3 / (setup.ratio - 1);
  const bottom = clearance + swept_m3;
  const closing = 180 + setup.ivc_deg,
    opening = 540 - setup.evo_deg;
  const v1 = volumeAt(setup, closing),
    v4 = volumeAt(setup, opening);
  // Quasi-static filling: the cylinder holds charge at the intake pressure
  // until the valve closes, so trapped mass follows the volume at closing.
  const perVolume = pi / (gasConstant * charge_K);
  const trapped = perVolume * v1;
  const compression = v1 / clearance,
    expansion = v4 / clearance;
  const t1 = charge_K,
    t2 = t1 * compression ** (gamma - 1),
    p2 = pi * compression ** gamma;
  const t3 = t2 + setup.heat_J_kg / cv,
    p3 = (p2 * t3) / t2;
  const t4 = t3 * expansion ** (1 - gamma),
    p4 = p3 * expansion ** -gamma;
  const heat = trapped * setup.heat_J_kg;
  // Work done by the gas on the piston over each segment, in closed form.
  const segments = {
    intakeStroke: pi * swept_m3, // 0° to 180°
    pushBack: -pi * (bottom - v1), // 180° to intake closing
    compression: -trapped * cv * (t2 - t1),
    expansion: trapped * cv * (t3 - t4),
    afterOpening: pe * (bottom - v4), // exhaust opening to 540°
    exhaustStroke: -pe * swept_m3, // 540° to 720°
  };
  const closed = segments.compression + segments.expansion;
  const exchange =
    segments.intakeStroke +
    segments.pushBack +
    segments.afterOpening +
    segments.exhaustStroke;
  const net = closed + exchange;
  return {
    clearance,
    bottom,
    closing,
    opening,
    volumes: [v1, clearance, clearance, v4],
    pressures: [pi, p2, p3, p4],
    temperatures: [t1, t2, t3, t4],
    compression,
    expansion,
    trapped,
    drawn: perVolume * swept_m3, // through the intake port by 180°
    pushed: perVolume * (bottom - v1), // back through it before closing
    atTop: perVolume * clearance, // already in the clearance volume
    heat,
    segments,
    closed,
    exchange,
    net,
    closedEfficiency: heat > 0 ? closed / heat : 0,
    efficiency: heat > 0 ? net / heat : 0,
    imep_Pa: net / swept_m3,
  };
}

// Cylinder pressure against crank angle. Where the pressure steps at
// constant volume the angle appears twice, once for each side.
export function pressureTrace(setup: ValveSetup, step_deg = 0.25) {
  const c = valveCycle(setup);
  const [p1, , p3, p4] = c.pressures;
  const angles = new Set<number>([0, 180, 360, 540, 720, c.closing, c.opening]);
  for (let a = 0; a <= 720 + 1e-9; a += step_deg) angles.add(+a.toFixed(9));
  const samples: { angle: number; volume: number; pressure: number }[] = [];
  for (const angle of [...angles].sort((a, b) => a - b)) {
    const volume = volumeAt(setup, angle);
    const push = (pressure: number) =>
      samples.push({ angle, volume, pressure });
    if (angle <= c.closing) push(p1);
    else if (angle < 360) push(p1 * (c.volumes[0] / volume) ** gamma);
    else if (angle === 360) {
      push(c.pressures[1]);
      push(p3);
    } else if (angle < c.opening) push(p3 * (c.clearance / volume) ** gamma);
    else if (angle === c.opening) {
      push(p4);
      push(setup.exhaust_Pa);
    } else push(setup.exhaust_Pa);
  }
  return samples;
}

// ∮ p dV by the trapezoid rule, split at the valve events, with the mass
// that crosses the intake port in each direction.
export function integrateTrace(setup: ValveSetup, step_deg = 0.25) {
  const c = valveCycle(setup);
  const samples = pressureTrace(setup, step_deg);
  const perVolume = setup.intake_Pa / (gasConstant * charge_K);
  let closed = 0,
    exchange = 0,
    drawn = 0,
    pushed = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1],
      b = samples[i];
    const dV = b.volume - a.volume;
    const work = ((a.pressure + b.pressure) / 2) * dV;
    if (a.angle >= c.closing && b.angle <= c.opening) closed += work;
    else exchange += work;
    if (b.angle <= c.closing) {
      if (dV > 0) drawn += perVolume * dV;
      else pushed -= perVolume * dV;
    }
  }
  return { closed, exchange, net: closed + exchange, drawn, pushed };
}

const setupOf = (p: Params): ValveSetup => ({
  ratio: p.cr,
  ivc_deg: p.ivc,
  evo_deg: p.evo,
  intake_Pa: p.intake * 1000,
  exhaust_Pa: p.exhaust * 1000,
  heat_J_kg: p.heat * 1000,
});

type State = ReturnType<typeof build>;
const states = new Map<string, State>();
function build(p: Params) {
  const setup = setupOf(p);
  const atBottom = { ...setup, ivc_deg: 0, evo_deg: 0 };
  return {
    setup,
    cycle: valveCycle(setup),
    numeric: integrateTrace(setup),
    trace: pressureTrace(setup, 2),
    otto: valveCycle(atBottom),
    ottoTrace: pressureTrace(atBottom, 2),
  };
}
function state(p: Params) {
  const key = JSON.stringify(p);
  let s = states.get(key);
  if (!s) {
    if (states.size > 48) states.clear();
    states.set(key, (s = build(p)));
  }
  return s;
}

// Pressure just after a crank angle, on a uniform grid for plotting.
function pressureAfter(setup: ValveSetup, angle: number) {
  const c = valveCycle(setup);
  const v = volumeAt(setup, angle);
  if (angle < c.closing) return c.pressures[0];
  if (angle < 360) return c.pressures[0] * (c.volumes[0] / v) ** gamma;
  if (angle < c.opening) return c.pressures[2] * (c.clearance / v) ** gamma;
  return setup.exhaust_Pa;
}

const strokes = ["intake", "compression", "expansion", "exhaust"];

export const valveTiming: Bench = {
  id: "valve-timing",
  name: "Intake closing and exhaust opening",
  family: "Heat engines and cycles",
  question:
    "What do closing the intake valve late and opening the exhaust valve early each cost in work and efficiency?",
  summary:
    "Start with both events at bottom dead centre, where the cycle is the ideal Otto cycle. Then delay intake closing and watch the trapped charge, the compression ratio and the pumping loop change together. Open the exhaust early and see the expansion work given up. Then lower the intake pressure to trap the same charge and compare the pumping work.",
  source: {
    label: "MIT OCW 2.61 · Ideal cycle analysis",
    url: "https://ocw.mit.edu/courses/2-61-internal-combustion-engines-spring-2017/resources/mit2_61s17_lec3/",
  },
  related: "i4",
  period_s: 6,
  limits: [
    "There are no gas dynamics or valve-flow losses. Valves open and close instantly, the cylinder sits at the port pressure whenever a valve is open, and ram and tuning effects that reward late closing at speed are absent.",
    "The charge at intake closing is taken to be at 300 K. Hot residual gas is not mixed in, so trapped mass depends only on pressure and cylinder volume at closing.",
    "The working gas is cold air with γ = 1.4 and heat is added at constant volume. Peak temperature and pressure are far above those of a real engine, and there is no heat loss, friction or finite burn.",
    "Engine speed does not enter. The cycle is quasi-static. Pumping work is counted while a valve is open, from exhaust opening to intake closing, so it includes pushing charge back.",
  ],
  controls: [
    {
      title: "Valve events",
      items: [
        control("ivc", "Intake closes after BDC", 40, 0, 90, "°"),
        control("evo", "Exhaust opens before BDC", 40, 0, 90, "°"),
      ],
    },
    {
      title: "Cylinder",
      items: [control("cr", "Compression ratio", 10.5, 6, 16, "", 0.5)],
    },
    {
      title: "Charge",
      items: [
        control("intake", "Intake pressure", 100, 30, 200, "kPa", 5),
        control("exhaust", "Exhaust pressure", 105, 100, 250, "kPa", 5),
        control("heat", "Heat added", 2000, 500, 3000, "kJ/kg", 50),
      ],
    },
  ],
  solve(p) {
    const { cycle: c, otto, setup } = state(p);
    const full = valveCycle({ ...setup, evo_deg: 0 });
    return {
      readings: [
        { label: "Net indicated work", value: c.net, unit: "J", digits: 1 },
        {
          label: "Indicated efficiency",
          value: c.efficiency * 100,
          unit: "%",
          digits: 2,
        },
        {
          label: "Work from closing to opening",
          value: c.closed,
          unit: "J",
          digits: 1,
        },
        {
          label: "Pumping work, opening to closing",
          value: c.exchange,
          unit: "J",
          digits: 2,
        },
        {
          label: "Effective compression ratio",
          value: c.compression,
          unit: "",
          digits: 2,
        },
        {
          label: "Effective expansion ratio",
          value: c.expansion,
          unit: "",
          digits: 2,
        },
        {
          label: "Trapped charge",
          value: c.trapped * 1e6,
          unit: "mg",
          digits: 1,
        },
        {
          label: "Charge pushed back",
          value: c.pushed * 1e6,
          unit: "mg",
          digits: 1,
        },
        { label: "Heat added", value: c.heat, unit: "J", digits: 1 },
        {
          label: "Expansion work given up",
          value: full.closed - c.closed,
          unit: "J",
          digits: 1,
        },
        {
          label: "Pressure at exhaust opening",
          value: c.pressures[3] / 1e5,
          unit: "bar",
          digits: 2,
        },
        {
          label: "Peak pressure",
          value: c.pressures[2] / 1e5,
          unit: "bar",
          digits: 1,
        },
        {
          label: "Net mean effective pressure",
          value: c.imep_Pa / 1e5,
          unit: "bar",
          digits: 2,
        },
        {
          label: "Otto efficiency at this ratio",
          value: otto.closedEfficiency * 100,
          unit: "%",
          digits: 2,
        },
      ],
      warning:
        c.pressures[3] < setup.exhaust_Pa
          ? "Cylinder pressure at exhaust opening is below the exhaust pressure, so exhaust flows back in"
          : c.net <= 0
            ? "The cycle absorbs work"
            : undefined,
    };
  },
  plots(p) {
    const { setup } = state(p);
    const atBottom = { ...setup, ivc_deg: 0, evo_deg: 0 };
    const angles = Array.from({ length: 361 }, (_, i) => 2 * i);
    const offsets = Array.from({ length: 91 }, (_, i) => i);
    const later = offsets.map((x) => valveCycle({ ...setup, ivc_deg: x }));
    const earlier = offsets.map((x) => valveCycle({ ...setup, evo_deg: x }));
    const pair = (pick: (c: ReturnType<typeof valveCycle>) => number) => [
      {
        label: "Intake closes later",
        points: offsets.map((x, i) => ({ x, y: pick(later[i]) })),
      },
      {
        label: "Exhaust opens earlier",
        points: offsets.map((x, i) => ({ x, y: pick(earlier[i]) })),
      },
    ];
    return [
      {
        title: "Cylinder pressure",
        axis: "Crank angle (°)",
        unit: "bar",
        lines: [
          {
            label: "These events",
            points: angles.map((x) => ({
              x,
              y: pressureAfter(setup, x) / 1e5,
            })),
          },
          {
            label: "Both at BDC",
            points: angles.map((x) => ({
              x,
              y: pressureAfter(atBottom, x) / 1e5,
            })),
          },
        ],
      },
      {
        title: "Indicated efficiency against one valve event",
        axis: "Angle from bottom dead centre (°)",
        unit: "%",
        lines: pair((c) => c.efficiency * 100),
        marker: { x: p.ivc, label: "Intake closing now" },
      },
      {
        title: "Net work against one valve event",
        axis: "Angle from bottom dead centre (°)",
        unit: "J",
        lines: pair((c) => c.net),
        marker: { x: p.evo, label: "Exhaust opening now" },
      },
    ];
  },
  draw(p, phase) {
    const { setup, cycle: c, otto, trace, ottoTrace } = state(p);
    const angle = 720 * phase;
    const volume = volumeAt(setup, angle);
    const pressure = pressureAfter(setup, angle);
    const intakeOpen = angle < c.closing,
      exhaustOpen = angle >= c.opening;
    // Cylinder on the left, with true slider-crank motion.
    const cx = -58,
      head = 24,
      reach = 24,
      radius = reach / 2,
      rod = (reach * engine.rod) / engine.stroke;
    const top = head - 4 - reach * travel(angle);
    const shaft: Vec = [cx, head - 4 - 4 - rod - radius];
    const a = (angle * Math.PI) / 180;
    const crankPin: Vec = [
      shaft[0] + radius * Math.sin(a),
      shaft[1] + radius * Math.cos(a),
    ];
    const [t1, , t3] = c.temperatures;
    const warmth =
      angle >= 360 && angle < c.opening
        ? (c.pressures[2] * c.clearance ** gamma * volume ** (1 - gamma)) /
          (c.trapped * gasConstant)
        : angle >= c.closing && angle < 360
          ? t1 * (c.volumes[0] / volume) ** (gamma - 1)
          : t1;
    const glow = Math.max(0, Math.min(1, (warmth - t1) / (t3 - t1 || 1)));
    const valve = (x: number, open: boolean, tone: "cool" | "hot") => [
      line(
        [
          [x, head + 13],
          [x, head - (open ? 3 : 0)],
        ],
        { stroke: "metal", width: 1.2 },
      ),
      line(
        [
          [x - 5, head - (open ? 3 : 0)],
          [x + 5, head - (open ? 3 : 0)],
        ],
        { stroke: open ? "good" : tone, width: 1.8 },
      ),
    ];
    // p–V diagram on the right, on logarithmic axes.
    const left = 12,
      right = 94,
      low = -44,
      high = 40;
    const pMin = Math.min(setup.intake_Pa, setup.exhaust_Pa) * 0.6,
      pMax = Math.max(c.pressures[2], otto.pressures[2]) * 1.3;
    const place = (v: number, pr: number): Vec => [
      left +
        4 +
        ((right - left - 8) * Math.log(v / c.clearance)) /
          Math.log(c.bottom / c.clearance),
      low +
        4 +
        ((high - low - 8) * Math.log(Math.max(pr, pMin) / pMin)) /
          Math.log(pMax / pMin),
    ];
    const loop = (samples: typeof trace) =>
      samples.map((s) => place(s.volume, s.pressure));
    const strokeName = strokes[Math.min(3, Math.floor(angle / 180))];
    const shapes: Shape[] = [
      // Ports.
      line(
        [
          [-94, head + 18],
          [-66, head + 7],
        ],
        { stroke: "dark", width: 7 },
      ),
      line(
        [
          [-50, head + 7],
          [-22, head + 18],
        ],
        { stroke: "dark", width: 7 },
      ),
      // Head and liner.
      rect(cx - 19, head, 38, 5, { fill: "metal" }),
      line(
        [
          [cx - 17, head],
          [cx - 17, head - 40],
        ],
        { stroke: "metal", width: 2 },
      ),
      line(
        [
          [cx + 17, head],
          [cx + 17, head - 40],
        ],
        { stroke: "metal", width: 2 },
      ),
      // Gas above the piston.
      rect(cx - 16, top, 32, head - top, {
        fill: exhaustOpen ? "gas" : "cool",
        opacity: exhaustOpen ? 0.35 : 0.3,
      }),
      rect(cx - 16, top, 32, head - top, { fill: "hot", opacity: 0.8 * glow }),
      // Piston, rod and crank.
      rect(cx - 16, top - 9, 32, 9, { fill: "metal" }),
      line([[cx, top - 4], crankPin], { stroke: "metal", width: 2.2 }),
      circle(shaft, radius, { stroke: "dark", width: 1 }),
      line([shaft, crankPin], { stroke: "accent", width: 2.4 }),
      circle(crankPin, 1.8, { fill: "accent" }),
      circle(shaft, 2.2, { fill: "metal" }),
      ...valve(cx - 8, intakeOpen, "cool"),
      ...valve(cx + 8, exhaustOpen, "hot"),
      // Diagram frame, the reference loop and this cycle.
      line(
        [
          [left, high],
          [left, low],
          [right, low],
        ],
        { stroke: "muted", width: 0.6 },
      ),
      line(loop(ottoTrace), { stroke: "muted", width: 0.7, dash: true }),
      line(loop(trace), { stroke: "accent", width: 1.1 }),
      circle(place(c.volumes[0], c.pressures[0]), 1.4, { fill: "cool" }),
      circle(place(c.volumes[3], c.pressures[3]), 1.4, { fill: "hot" }),
      circle(place(volume, pressure), 2, { fill: "good" }),
      circle([right - 36, high - 0.5], 1.4, { fill: "cool" }),
      text([right - 33, high - 2], "intake closes", "cool", 4, "start"),
      circle([right - 36, high - 7.5], 1.4, { fill: "hot" }),
      text([right - 33, high - 9], "exhaust opens", "hot", 4, "start"),
      text([left + 2, high + 4], "pressure (log)", "muted", 4, "start"),
      text([right, low - 7], "volume (log)", "muted", 4, "end"),
      text(
        [cx, -57],
        `${strokeName} · ${angle.toFixed(0)}° · ${(pressure / 1e5).toFixed(1)} bar`,
        "muted",
        4.5,
      ),
    ];
    // Flow through the ports follows the piston while a valve is open.
    if (angle > 0 && angle < 180)
      shapes.push(arrow([-92, head + 25], [-76, head + 18.7], "cool"));
    else if (angle > 180 && angle < c.closing)
      shapes.push(arrow([-76, head + 18.7], [-92, head + 25], "force"));
    if (exhaustOpen && angle < 720)
      shapes.push(arrow([-40, head + 18.7], [-24, head + 25], "hot"));
    shapes.push(
      text(
        [cx, 54],
        angle < 180
          ? "charge drawn in"
          : angle < c.closing
            ? "charge pushed back"
            : exhaustOpen
              ? "exhaust leaves"
              : "valves closed",
        angle >= 180 && angle < c.closing ? "force" : "muted",
        4.5,
      ),
    );
    if (angle >= 356 && angle < 372)
      shapes.push(circle([cx, head - 2], 2.2, { fill: "accent" }));
    return shapes;
  },
  checks(p) {
    const { setup, cycle: c, numeric } = state(p);
    const atBottom = { ...setup, ivc_deg: 0, evo_deg: 0 };
    const otto = valveCycle(atBottom);
    const ottoNumeric = integrateTrace(atBottom);
    const ideal = 1 - setup.ratio ** (1 - gamma);
    const mirrored = { ...setup, ivc_deg: 90, evo_deg: 90 };
    const mirror = valveCycle(mirrored);
    const mirrorNumeric = integrateTrace(mirrored);
    const stored = c.trapped * cv * (c.temperatures[3] - c.temperatures[0]);
    const corners = c.pressures.map(
      (pr, i) => (pr * c.volumes[i]) / (gasConstant * c.temperatures[i]),
    );
    const formula =
      setup.intake_Pa * (c.volumes[0] - c.clearance) -
      setup.exhaust_Pa * (c.volumes[3] - c.clearance);
    const scale = Math.max(1, Math.abs(c.closed));
    return [
      check(
        "With intake closing and exhaust opening at bottom dead centre the cycle is the ideal Otto cycle with efficiency 1 − r^(1−γ)",
        near(ottoNumeric.closed / otto.heat, ideal, 1e-4),
        `∮p dV ÷ heat = ${((100 * ottoNumeric.closed) / otto.heat).toFixed(3)}% against ${(100 * ideal).toFixed(3)}% for r = ${setup.ratio}.`,
      ),
      check(
        "Indicated work from integrating p dV equals the sum of the closed-form segment works",
        Math.abs(numeric.net - c.net) <= 1e-4 * scale &&
          Math.abs(numeric.closed - c.closed) <= 1e-4 * scale,
        `${numeric.net.toFixed(2)} J integrated against ${c.net.toFixed(2)} J from the six segments.`,
      ),
      check(
        "Pumping work is intake pressure times the volume filled less exhaust pressure times the volume emptied",
        Math.abs(numeric.exchange - formula) <= 1e-6 * scale,
        `${numeric.exchange.toFixed(3)} J integrated over the open-valve period against ${formula.toFixed(3)} J.`,
      ),
      check(
        "Heat added equals the work between the valve events plus the internal energy left at exhaust opening",
        Math.abs(c.heat - (numeric.closed + stored)) <= 1e-4 * scale,
        `${c.heat.toFixed(1)} J = ${numeric.closed.toFixed(1)} J of work + ${stored.toFixed(1)} J carried to exhaust opening.`,
      ),
      check(
        "Charge drawn in, less charge pushed back, plus the clearance content, is the trapped mass at every corner of the cycle",
        near(numeric.drawn - numeric.pushed + c.atTop, c.trapped, 1e-9) &&
          corners.every((m) => near(m, c.trapped, 1e-9)),
        `${(numeric.drawn * 1e6).toFixed(1)} − ${(numeric.pushed * 1e6).toFixed(1)} + ${(c.atTop * 1e6).toFixed(1)} mg = ${(c.trapped * 1e6).toFixed(1)} mg, and pV ÷ RT gives ${corners.map((m) => (m * 1e6).toFixed(1)).join(", ")} mg.`,
      ),
      check(
        "With both events 90° from bottom dead centre the two ratios are equal and the closed cycle is an Otto cycle at that ratio",
        near(mirror.compression, mirror.expansion, 1e-12) &&
          near(
            mirrorNumeric.closed / mirror.heat,
            1 - mirror.compression ** (1 - gamma),
            1e-4,
          ),
        `Ratios ${mirror.compression.toFixed(3)} and ${mirror.expansion.toFixed(3)}. ∮p dV ÷ heat = ${((100 * mirrorNumeric.closed) / mirror.heat).toFixed(3)}% against ${(100 * (1 - mirror.compression ** (1 - gamma))).toFixed(3)}%.`,
      ),
    ];
  },
};

export { state as valveState, pressureAfter, engine as valveEngine };
