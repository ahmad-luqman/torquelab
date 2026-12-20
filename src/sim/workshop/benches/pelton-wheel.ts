import { rad, rpmRad } from "../../common";
import {
  arcPoints,
  arrow,
  circle,
  line,
  polar,
  polygon,
  rect,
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
  type Tone,
  type Vec,
} from "../types";

// Fresh water and standard gravity. Both are assumed constants.
const rho = 1000,
  g = 9.80665;

export type PeltonSetup = {
  head_m: number; // net head at the nozzle
  jet_mm: number; // jet diameter
  nozzle: number; // velocity coefficient: jet speed / √(2gH)
  ratio: number; // bucket speed / jet speed
  exit_deg: number; // angle between the leaving water and the reversed jet, in the bucket frame
  friction: number; // relative speed leaving the bucket / relative speed entering
  pitch_m: number; // pitch-circle diameter of the wheel
};

// One-dimensional impulse-turbine theory. The jet meets the bucket at the
// relative speed w₁ = V − u, leaves at k·w₁ turned through 180° − β, and the
// shaft work is the change in whirl momentum times the bucket speed.
export function peltonPoint(s: PeltonSetup) {
  const jet = s.nozzle * Math.sqrt(2 * g * s.head_m);
  const flow_m3s = (Math.PI / 4) * (s.jet_mm / 1000) ** 2 * jet;
  const mass = rho * flow_m3s;
  const bucket = s.ratio * jet;
  // A bucket that outruns the jet is never struck.
  const reached = bucket < jet;
  const relativeIn = reached ? jet - bucket : 0;
  const relativeOut = s.friction * relativeIn;
  const beta = s.exit_deg * rad;
  // Absolute velocity of the leaving water: whirl along the jet, and the
  // sideways component that carries it clear of the wheel.
  const whirlOut = reached ? bucket - relativeOut * Math.cos(beta) : jet;
  const sideOut = relativeOut * Math.sin(beta);
  const force_N = mass * (jet - whirlOut);
  const torque_Nm = (force_N * s.pitch_m) / 2;
  const omega = s.pitch_m > 0 ? (2 * bucket) / s.pitch_m : 0;
  const input_W = rho * g * flow_m3s * s.head_m;
  const shaft_W = force_N * bucket;
  return {
    jet,
    bucket,
    flow_m3s,
    mass,
    relativeIn,
    relativeOut,
    whirlOut,
    sideOut,
    leaving: Math.hypot(whirlOut, sideOut),
    force_N,
    torque_Nm,
    rpm: omega / rpmRad,
    runaway_rpm: s.pitch_m > 0 ? (2 * jet) / s.pitch_m / rpmRad : 0,
    input_W,
    shaft_W,
    // Head that never became jet speed.
    nozzle_W: input_W - (mass * jet * jet) / 2,
    // Relative kinetic energy lost on the bucket surface.
    friction_W: (mass * (relativeIn ** 2 - relativeOut ** 2)) / 2,
    // Kinetic energy still in the water as it falls to the tailrace.
    exit_W: (mass * (whirlOut ** 2 + sideOut ** 2)) / 2,
    efficiency: input_W > 0 ? shaft_W / input_W : 0,
  };
}

const setupOf = (p: Params): PeltonSetup => ({
  head_m: p.head,
  jet_mm: p.jet,
  nozzle: p.nozzle,
  ratio: p.ratio,
  exit_deg: p.exit,
  friction: p.friction,
  pitch_m: p.pitch,
});

const ratios = Array.from({ length: 61 }, (_, i) => i / 50);
const bucketCount = 16;

export const peltonWheel: Bench = {
  id: "pelton-wheel",
  name: "Pelton wheel",
  family: "Turbines and compressors",
  question:
    "How fast should a bucket move away from a water jet to turn the most head into shaft work?",
  summary:
    "Slow the wheel to a stall, then let it run away, and watch where the jet’s energy goes. Then open the bucket’s exit angle or roughen its surface and see how much stays in the leaving water.",
  source: {
    label: "US DOE · Types of hydropower turbines",
    url: "https://www.energy.gov/cmei/water/types-hydropower-turbines",
  },
  related: "newcomen",
  limits: [
    "One-dimensional theory at the pitch circle. Every bucket is assumed to catch the whole jet squarely, so there is no spill, no cut-out notch and no back-splash on the next bucket.",
    "The nozzle coefficient and the bucket friction factor are assumed constants. Real values change with needle opening, head and speed, which moves the measured peak a little below half the jet speed.",
    "Windage, bearing and generator losses are left out, so the readings are hydraulic power at the wheel, not electrical output.",
  ],
  controls: [
    {
      title: "Water",
      items: [
        control("head", "Net head", 300, 20, 1000, "m", 10),
        control("jet", "Jet diameter", 50, 10, 150, "mm", 5),
        control(
          "nozzle",
          "Nozzle velocity coefficient",
          0.98,
          0.9,
          1,
          "",
          0.01,
        ),
      ],
    },
    {
      title: "Wheel",
      items: [
        control("ratio", "Bucket speed / jet speed", 0.46, 0, 1, "", 0.01),
        control("pitch", "Pitch-circle diameter", 1, 0.4, 3, "m", 0.1),
      ],
    },
    {
      title: "Bucket",
      items: [
        control("exit", "Bucket exit angle", 15, 0, 40, "°", 1),
        control("friction", "Relative speed kept", 0.9, 0.6, 1, "", 0.01),
      ],
    },
  ],
  solve(p) {
    const r = peltonPoint(setupOf(p));
    return {
      readings: [
        {
          label: "Bucket speed for the most work",
          value: r.jet / 2,
          unit: "m/s",
          digits: 2,
        },
        {
          label: "Hydraulic efficiency",
          value: r.efficiency * 100,
          unit: "%",
          digits: 1,
        },
        {
          label: "Shaft power",
          value: r.shaft_W / 1000,
          unit: "kW",
          digits: 1,
        },
        {
          // The lift a perfect pump could give the same flow with this power.
          label: "Head recovered as shaft work",
          value: r.efficiency * p.head,
          unit: "m",
          digits: 1,
        },
        { label: "Jet speed", value: r.jet, unit: "m/s", digits: 2 },
        { label: "Bucket speed", value: r.bucket, unit: "m/s", digits: 2 },
        { label: "Wheel speed", value: r.rpm, unit: "rpm", digits: 0 },
        {
          label: "Runaway speed",
          value: r.runaway_rpm,
          unit: "rpm",
          digits: 0,
        },
        { label: "Flow", value: r.flow_m3s * 1000, unit: "L/s", digits: 1 },
        {
          label: "Shaft torque",
          value: r.torque_Nm / 1000,
          unit: "kN·m",
          digits: 2,
        },
        {
          label: "Lost in the nozzle",
          value: r.nozzle_W / 1000,
          unit: "kW",
          digits: 1,
        },
        {
          label: "Lost to bucket friction",
          value: r.friction_W / 1000,
          unit: "kW",
          digits: 1,
        },
        {
          label: "Left in the leaving water",
          value: r.exit_W / 1000,
          unit: "kW",
          digits: 1,
        },
        {
          label: "Leaving water speed",
          value: r.leaving,
          unit: "m/s",
          digits: 2,
        },
      ],
      warning:
        p.ratio === 0
          ? "Stalled. The jet pushes hardest but does no work."
          : p.ratio >= 1
            ? "Runaway. The buckets move as fast as the jet, so it cannot push them."
            : undefined,
    };
  },
  plots(p) {
    const setup = setupOf(p);
    const sweep = ratios.map((x) => ({
      x,
      ...peltonPoint({ ...setup, ratio: x }),
    }));
    const ideal = ratios.map((x) =>
      peltonPoint({ ...setup, ratio: x, exit_deg: 0, friction: 1 }),
    );
    const now = peltonPoint(setup);
    const speeds = ratios.map((x) => x * now.runaway_rpm);
    return [
      {
        title: "Hydraulic efficiency against bucket speed",
        axis: "Bucket / jet speed",
        unit: "%",
        lines: [
          {
            label: "This bucket",
            points: sweep.map((r) => ({ x: r.x, y: r.efficiency * 100 })),
          },
          {
            label: "Ideal bucket",
            points: ideal.map((r, i) => ({
              x: ratios[i],
              y: r.efficiency * 100,
            })),
          },
        ],
        marker: { x: p.ratio, label: "Now" },
      },
      {
        title: "Where the head goes",
        axis: "Bucket / jet speed",
        unit: "kW",
        lines: [
          {
            label: "Shaft",
            points: sweep.map((r) => ({ x: r.x, y: r.shaft_W / 1000 })),
          },
          {
            label: "Leaving",
            points: sweep.map((r) => ({ x: r.x, y: r.exit_W / 1000 })),
          },
          {
            label: "Friction + nozzle",
            points: sweep.map((r) => ({
              x: r.x,
              y: (r.friction_W + r.nozzle_W) / 1000,
            })),
          },
        ],
        marker: { x: p.ratio, label: "Now" },
      },
      {
        title: "Torque against wheel speed",
        axis: "Wheel speed (rpm)",
        unit: "kN·m",
        lines: [
          {
            label: "Shaft torque",
            points: sweep.map((r, i) => ({
              x: speeds[i],
              y: r.torque_Nm / 1000,
            })),
          },
        ],
        marker: { x: now.rpm, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const r = peltonPoint(setupOf(p));
    const hub: Vec = [-46, 8],
      radius = 30,
      jetY = hub[1] - radius;
    // Whole bucket pitches per loop keep the last frame meeting the first.
    const steps = Math.round(p.ratio * 2 * bucketCount);
    const angle = (2 * Math.PI * phase * steps) / bucketCount;
    const jetWidth = 1.2 + p.jet / 60;
    const shapes: Shape[] = [
      // Tailrace under the wheel.
      rect(-80, -58, 78, 8, { fill: "fluid", opacity: 0.35 }),
      line(
        [
          [-80, -44],
          [-80, -58],
          [-2, -58],
          [-2, -44],
        ],
        { stroke: "metal" },
      ),
      // Wheel disc and buckets. Each cup opens back towards the jet.
      circle(hub, radius - 5, { fill: "dark", stroke: "metal", width: 1 }),
      circle(hub, 4, { fill: "metal" }),
      ...Array.from({ length: bucketCount }, (_, i) => {
        const a = angle + (2 * Math.PI * i) / bucketCount;
        const travel = a + Math.PI / 2;
        return line(
          arcPoints(polar(radius, a, hub), 3.6, travel - 1.5, travel + 1.5, 8),
          { stroke: "accent", width: 1.5 },
        );
      }),
      // Nozzle with its needle.
      polygon(
        [
          [-99, jetY + 5],
          [-88, jetY + 5],
          [-80, jetY + 1.5],
          [-80, jetY - 1.5],
          [-88, jetY - 5],
          [-99, jetY - 5],
        ],
        { fill: "dark", stroke: "metal" },
      ),
      polygon(
        [
          [-96, jetY + 1.6],
          [-82, jetY],
          [-96, jetY - 1.6],
        ],
        { fill: "metal" },
      ),
      line(
        [
          [-80, jetY],
          [hub[0] - 2, jetY],
        ],
        { stroke: "fluid", width: jetWidth, opacity: 0.8 },
      ),
      text([hub[0], hub[1] + 9], r.rpm.toFixed(0) + " rpm", "accent", 5),
      text(
        [-50, 52],
        "η " +
          (r.efficiency * 100).toFixed(1) +
          " % · " +
          (r.shaft_W / 1000).toFixed(0) +
          " kW",
        "fluid",
        6,
      ),
    ];
    // Spent water drops off the bucket into the tailrace.
    shapes.push(
      ...tracers(
        [
          [-80, jetY],
          [hub[0] - 2, jetY],
        ],
        5,
        phase * 6,
        "fluid",
        1.1,
      ),
      ...tracers(
        [
          [hub[0] + 1, jetY - 1],
          [hub[0] + 5 + 12 * p.ratio, jetY - 9],
          [hub[0] + 6 + 20 * p.ratio, -50],
        ],
        4,
        phase * 2,
        "fluid",
        1.1,
      ),
    );

    // Inset: one bucket seen along the wheel radius. The splitter ridge
    // parts the jet and each half turns through 180° − β.
    const at: Vec = [50, 19],
      cup = 7,
      scale = r.jet > 0 ? 30 / r.jet : 0,
      beta = p.exit * rad;
    const cupArc = (radius: number) =>
      arcPoints(
        [at[0], at[1] + cup],
        radius,
        -Math.PI / 2,
        Math.PI / 2 - beta,
        16,
      );
    const mirror = (points: Vec[]) =>
      points.map(([x, y]): Vec => [x, 2 * at[1] - y]);
    const upper = cupArc(cup);
    const lip = upper.at(-1)!;
    const out: Vec = [r.whirlOut * scale, r.sideOut * scale];
    const approach: Vec[] = [
      [14, at[1]],
      [at[0], at[1]],
    ];
    const wet = { stroke: "fluid" as const, width: jetWidth, opacity: 0.8 };
    const bar = (y: number, name: string, speed: number, tone: Tone) => [
      text(
        [53, y - 1.4],
        name + " " + speed.toFixed(1) + " m/s",
        tone,
        4,
        "end",
      ),
      arrow([55, y], [55 + speed * scale, y], tone),
    ];
    shapes.push(
      line(
        [
          [10, 40],
          [98, 40],
          [98, -36],
          [10, -36],
          [10, 40],
        ],
        { stroke: "muted", dash: true, opacity: 0.5 },
      ),
      text([54, 44], "one bucket, seen from the hub", "muted", 4),
      line(approach, wet),
      line(upper, { ...wet, width: jetWidth / 2 + 0.6 }),
      line(mirror(upper), { ...wet, width: jetWidth / 2 + 0.6 }),
      line(cupArc(cup + 1.8), { stroke: "accent", width: 1.8 }),
      line(mirror(cupArc(cup + 1.8)), { stroke: "accent", width: 1.8 }),
      ...tracers([...approach, ...upper.slice(1)], 4, phase * 4, "fluid", 1),
      ...tracers(
        [...approach, ...mirror(upper).slice(1)],
        4,
        phase * 4,
        "fluid",
        1,
      ),
      // Absolute velocity of the water as it leaves each lip.
      arrow(lip, [lip[0] + out[0], lip[1] + out[1]], "force"),
      arrow(mirror([lip])[0], mirror([[lip[0] + out[0], lip[1] + out[1]]])[0]),
      ...bar(-9, "jet", r.jet, "fluid"),
      ...bar(-18, "bucket", r.bucket, "accent"),
      ...bar(-27, "leaving", r.leaving, "force"),
    );
    return shapes;
  },
  checks(p) {
    const setup = setupOf(p);
    const r = peltonPoint(setup);
    // Scan the shaft power instead of differentiating the formula.
    let best = 0,
      bestPower = -1;
    for (let i = 0; i <= 1000; i++) {
      const power = peltonPoint({ ...setup, ratio: i / 1000 }).shaft_W;
      if (power > bestPower) [best, bestPower] = [i / 1000, power];
    }
    const matched = peltonPoint({ ...setup, ratio: 1 });
    const slower = peltonPoint({ ...setup, ratio: 0.999 });
    const half = peltonPoint({ ...setup, ratio: 0.5 });
    const stall = peltonPoint({ ...setup, ratio: 0 });
    const closedForm =
      (p.nozzle ** 2 * (1 + p.friction * Math.cos(p.exit * rad))) / 2;
    const ledger = r.shaft_W + r.nozzle_W + r.friction_W + r.exit_W;
    const perfect = peltonPoint({
      ...setup,
      nozzle: 1,
      friction: 1,
      exit_deg: 0,
      ratio: 0.5,
    });
    return [
      check(
        "The hydraulic efficiency peaks at a bucket speed of half the jet speed, and runaway (zero torque) occurs when the bucket matches the jet",
        Math.abs(best - 0.5) <= 0.001 &&
          matched.torque_Nm === 0 &&
          slower.torque_Nm > 0,
        `A scan of 1,001 speeds peaks at ${best.toFixed(3)} of the jet speed. Torque is ${matched.torque_Nm.toFixed(1)} N·m at the jet speed and ${slower.torque_Nm.toFixed(1)} N·m just below it.`,
      ),
      check(
        "Input equals shaft work plus nozzle loss, bucket friction and the kinetic energy leaving the bucket",
        near(r.input_W, ledger, 1e-9, 1e-6),
        `${(r.input_W / 1000).toFixed(2)} kW in. ${(r.shaft_W / 1000).toFixed(2)} + ${(r.nozzle_W / 1000).toFixed(2)} + ${(r.friction_W / 1000).toFixed(2)} + ${(r.exit_W / 1000).toFixed(2)} = ${(ledger / 1000).toFixed(2)} kW out.`,
      ),
      check(
        "At half the jet speed the whirl-momentum efficiency equals Cv²(1 + k·cos β)/2",
        near(half.efficiency, closedForm, 1e-9),
        `Model ${(half.efficiency * 100).toFixed(3)} % against closed form ${(closedForm * 100).toFixed(3)} %.`,
      ),
      check(
        "Stall torque is twice the torque at the best speed",
        near(stall.torque_Nm, 2 * half.torque_Nm, 1e-9) && stall.shaft_W === 0,
        `${stall.torque_Nm.toFixed(1)} N·m at rest against ${half.torque_Nm.toFixed(1)} N·m at half the jet speed.`,
      ),
      check(
        "A smooth bucket that turns a loss-free jet through 180° at half its speed leaves the water at rest",
        near(perfect.efficiency, 1, 1e-12) && perfect.leaving < 1e-9,
        `Efficiency ${(perfect.efficiency * 100).toFixed(2)} % with the water leaving at ${perfect.leaving.toFixed(3)} m/s.`,
      ),
    ];
  },
};

export { setupOf as peltonSetup, bucketCount };
