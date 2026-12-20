import { rpmRad } from "../../common";
import { arrow, circle, line, polygon, rect, text, tracers } from "../shapes";
import {
  check,
  choice,
  control,
  near,
  reading,
  type Bench,
  type Params,
  type Shape,
  type Vec,
} from "../types";

// The most an ideal disk can take from the stream it sweeps.
export const betz = 16 / 27;

// Actuator-disk momentum theory. The air slows to V(1 − a) at the disk and
// to V(1 − 2a) in the far wake. Power and thrust are each worked out by
// two routes so that the checks can compare them.
export function actuatorDisk(
  wind: number,
  induction: number,
  density: number,
  area_m2: number,
) {
  const disk = wind * (1 - induction),
    wake = wind * (1 - 2 * induction);
  const mass = density * area_m2 * disk;
  const windPower_W = (density * area_m2 * wind ** 3) / 2;
  const dynamic = (density * area_m2 * wind ** 2) / 2;
  // Momentum: the stream tube loses ṁ·(V − V_wake) every second.
  const thrust_N = mass * (wind - wake);
  // Bernoulli on each side of the disk gives the pressure step across it.
  const pressureStep_Pa = (density * (wind ** 2 - wake ** 2)) / 2;
  // Energy: the kinetic energy the stream tube loses every second.
  const power_W = (mass * (wind ** 2 - wake ** 2)) / 2;
  return {
    disk,
    wake,
    mass,
    windPower_W,
    thrust_N,
    pressureThrust_N: pressureStep_Pa * area_m2,
    pressureStep_Pa,
    power_W,
    thrustPower_W: thrust_N * disk,
    cp: windPower_W > 0 ? power_W / windPower_W : 0,
    ct: dynamic > 0 ? thrust_N / dynamic : 0,
    // Stream-tube areas from continuity. The wake area has no finite value
    // at a = 1/2, where the wake stops.
    upstreamArea_m2: area_m2 * (1 - induction),
    wakeArea_m2:
      induction < 0.5 ? (area_m2 * (1 - induction)) / (1 - 2 * induction) : 0,
  };
}

// An assumed rotor characteristic, not a blade-element result: a parabola
// that is zero at standstill, peaks at the best tip-speed ratio and returns
// to zero at twice that ratio, where the rotor would freewheel.
export function rotorCp(tsr: number, best: number, peak: number) {
  const x = best > 0 ? tsr / best : 0;
  return Math.max(0, peak * x * (2 - x));
}

// The lightly loaded induction (a ≤ 1/3) at which an ideal disk would take
// this power coefficient, by bisection on 4a(1 − a)².
export function inductionFor(cp: number) {
  let low = 0,
    high = 1 / 3;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (4 * mid * (1 - mid) ** 2 < cp) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

export type RotorSetup = {
  wind: number; // m/s
  density: number; // kg/m³
  diameter_m: number;
  tsr: number; // tip speed / wind speed
  best: number; // tip-speed ratio of peak Cp
  peak: number; // peak Cp of the assumed curve
  rated_W: number;
};

// The rotor on its assumed curve. Above rated power the blades are taken
// to pitch until the power coefficient is just what the rating allows.
export function rotorPoint(s: RotorSetup) {
  const area_m2 = (Math.PI * s.diameter_m ** 2) / 4;
  const windPower_W = (s.density * area_m2 * s.wind ** 3) / 2;
  const curveCp = rotorCp(s.tsr, s.best, s.peak);
  const free_W = curveCp * windPower_W;
  const limited = free_W > s.rated_W;
  const power_W = limited ? s.rated_W : free_W;
  const cp = windPower_W > 0 ? power_W / windPower_W : 0;
  const induction = inductionFor(cp);
  const tip = s.tsr * s.wind;
  const omega = s.diameter_m > 0 ? (2 * tip) / s.diameter_m : 0;
  // Torque coefficient Cp/λ stays finite at standstill for this curve.
  const startTorque_Nm =
    s.best > 0
      ? (((2 * s.peak) / s.best) *
          (s.density * area_m2 * s.wind ** 2 * s.diameter_m)) /
        4
      : 0;
  return {
    area_m2,
    windPower_W,
    curveCp,
    limited,
    power_W,
    cp,
    induction,
    tip,
    rpm: omega / rpmRad,
    torque_Nm: omega > 0 ? power_W / omega : startTorque_Nm,
    disk: actuatorDisk(s.wind, induction, s.density, area_m2),
  };
}

// The wind speed at which this rotor first reaches its rating.
export function ratedWind(s: RotorSetup) {
  const cp = rotorCp(s.tsr, s.best, s.peak);
  const area_m2 = (Math.PI * s.diameter_m ** 2) / 4;
  return cp > 0 ? Math.cbrt((2 * s.rated_W) / (cp * s.density * area_m2)) : 0;
}

const setupOf = (p: Params): RotorSetup => ({
  wind: p.wind,
  density: p.density,
  diameter_m: p.diameter,
  tsr: p.tsr,
  best: p.best,
  peak: p.peak,
  rated_W: p.rated * 1000,
});

function state(p: Params) {
  const setup = setupOf(p);
  const rotor = rotorPoint(setup);
  const byRotor = p.mode === 1;
  const induction = byRotor ? rotor.induction : p.induction;
  const disk = actuatorDisk(p.wind, induction, p.density, rotor.area_m2);
  return { setup, rotor, byRotor, induction, disk };
}

const inductions = Array.from({ length: 51 }, (_, i) => i / 100),
  ratios = Array.from({ length: 65 }, (_, i) => i / 4),
  winds = Array.from({ length: 61 }, (_, i) => i / 2);

export const windTurbine: Bench = {
  id: "wind-turbine",
  companion: "wind-calibration",
  name: "Horizontal-axis wind turbine",
  family: "Turbines and compressors",
  question:
    "How much must a rotor slow the wind to take the most power from it, and why can it never take it all?",
  summary:
    "Raise the axial induction and watch the stream tube swell as the air slows. Then switch to the rotor, move its tip-speed ratio and raise the wind until the rating caps the power.",
  source: {
    label: "US DOE · How do wind turbines work?",
    url: "https://www.energy.gov/cmei/systems/how-do-wind-turbines-work",
  },
  limits: [
    "Actuator-disk momentum theory: steady, uniform, frictionless flow with no wake rotation. It fails above an induction of one half, where the wake would stop, so the control ends at 0.45.",
    "The rotor’s Cp curve is an assumed parabola in tip-speed ratio, not a blade-element or measured curve. It gives full torque at standstill, which real stalled blades do not.",
    "Above rated power the blades are assumed to pitch until the power just equals the rating. Drivetrain and generator losses, cut-in, cut-out, wind shear and tower shadow are left out.",
    "The source page describes how a turbine works. The Betz limit and the momentum formulas are derived here, not quoted from it.",
  ],
  controls: [
    {
      title: "Wind",
      items: [
        control("wind", "Wind speed", 9, 1, 30, "m/s", 0.5),
        control("density", "Air density", 1.225, 0.9, 1.3, "kg/m³", 0.005),
      ],
    },
    {
      title: "Actuator disk",
      items: [
        choice("mode", "Induction", ["Set by hand", "From the rotor curve"]),
        control("induction", "Axial induction", 0.33, 0, 0.45, "", 0.01),
      ],
    },
    {
      title: "Rotor",
      items: [
        control("diameter", "Rotor diameter", 100, 20, 160, "m", 5),
        control("tsr", "Tip-speed ratio", 7, 0, 16, "", 0.25),
        control("best", "Best tip-speed ratio", 7, 4, 10, "", 0.5),
        control("peak", "Peak Cp of the rotor", 0.45, 0.3, 0.55, "", 0.01),
        control("rated", "Rated power", 3000, 500, 8000, "kW", 100),
      ],
    },
  ],
  solve(p) {
    const { rotor, disk, induction } = state(p);
    const wake_m =
      disk.wakeArea_m2 > 0 ? Math.sqrt((4 * disk.wakeArea_m2) / Math.PI) : 0;
    return {
      readings: [
        {
          label: "Disk power coefficient",
          value: disk.cp,
          unit: "",
          digits: 4,
        },
        {
          label: "Disk power",
          value: disk.power_W / 1000,
          unit: "kW",
          digits: 0,
        },
        {
          label: "Betz limit for this disk",
          value: (betz * disk.windPower_W) / 1000,
          unit: "kW",
          digits: 0,
        },
        {
          label: "Power in the wind",
          value: disk.windPower_W / 1000,
          unit: "kW",
          digits: 0,
        },
        { label: "Axial induction", value: induction, unit: "", digits: 3 },
        {
          label: "Wind at the rotor",
          value: disk.disk,
          unit: "m/s",
          digits: 2,
        },
        {
          label: "Wind in the far wake",
          value: disk.wake,
          unit: "m/s",
          digits: 2,
        },
        { label: "Wake diameter", value: wake_m, unit: "m", digits: 1 },
        { label: "Thrust", value: disk.thrust_N / 1000, unit: "kN", digits: 1 },
        { label: "Thrust coefficient", value: disk.ct, unit: "", digits: 3 },
        {
          label: "Rotor power, assumed curve",
          value: rotor.power_W / 1000,
          unit: "kW",
          digits: 0,
        },
        {
          label: "Rotor power coefficient",
          value: rotor.cp,
          unit: "",
          digits: 3,
        },
        { label: "Rotor speed", value: rotor.rpm, unit: "rpm", digits: 2 },
        {
          label: "Rotor torque",
          value: rotor.torque_Nm / 1000,
          unit: "kN·m",
          digits: 0,
        },
      ],
      warning: rotor.limited
        ? "At rated power. The blades pitch to shed the extra wind."
        : p.tsr === 0
          ? "Rotor parked. It takes no power."
          : rotor.curveCp === 0
            ? "Freewheeling. The assumed curve gives no power at this tip-speed ratio."
            : undefined,
    };
  },
  plots(p) {
    const { setup, rotor, induction } = state(p);
    const area = rotor.area_m2;
    return [
      {
        title: "Momentum theory against induction",
        axis: "Induction a",
        unit: "%",
        lines: [
          {
            label: "Cp × 100",
            points: inductions.map((x) => ({
              x,
              y: 100 * actuatorDisk(p.wind, x, p.density, area).cp,
            })),
          },
          {
            label: "Ct × 100",
            points: inductions.map((x) => ({
              x,
              y: 100 * actuatorDisk(p.wind, x, p.density, area).ct,
            })),
          },
          {
            label: "16/27",
            points: inductions.map((x) => ({ x, y: 100 * betz })),
          },
        ],
        marker: { x: induction, label: "Now" },
      },
      {
        title: "Assumed rotor curve",
        axis: "Tip-speed ratio",
        unit: "%",
        lines: [
          {
            label: "Rotor Cp × 100",
            points: ratios.map((x) => ({
              x,
              y: 100 * rotorCp(x, p.best, p.peak),
            })),
          },
          { label: "16/27", points: ratios.map((x) => ({ x, y: 100 * betz })) },
        ],
        marker: { x: p.tsr, label: "Now" },
      },
      {
        title: "Power against wind speed",
        axis: "Wind (m/s)",
        unit: "kW",
        lines: [
          {
            label: "Rotor",
            points: winds.map((x) => ({
              x,
              y: rotorPoint({ ...setup, wind: x }).power_W / 1000,
            })),
          },
          {
            // Cropped at twice the rating so the rotor's curve stays legible.
            label: "Betz cropped",
            points: winds.map((x) => ({
              x,
              y:
                Math.min(
                  (betz * p.density * area * x ** 3) / 2,
                  2 * setup.rated_W,
                ) / 1000,
            })),
          },
        ],
        marker: { x: p.wind, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const { rotor, disk, induction, byRotor } = state(p);
    const hub: Vec = [-4, 5],
      radius = 16,
      ground = -54;
    // Stream-tube radius from continuity, blended smoothly through the disk.
    const upstream = radius * Math.sqrt(1 - induction),
      wake = radius * Math.sqrt((1 - induction) / (1 - 2 * induction));
    const tube = (x: number) => {
      const t = 1 / (1 + Math.exp(-(x - hub[0]) / 16));
      return upstream + (wake - upstream) * t;
    };
    const xs = Array.from({ length: 41 }, (_, i) => -100 + 5 * i);
    const edge = (side: number) =>
      xs.map((x): Vec => [x, hub[1] + side * tube(x)]);
    // Three blades seen edge-on: each shows its height above the hub.
    const thirds = Math.round((rotor.rpm * 4 * 3) / 60);
    const turn = (2 * Math.PI * phase * thirds) / 3;
    const shapes: Shape[] = [
      polygon([...edge(1), ...edge(-1).reverse()], {
        fill: "gas",
        opacity: 0.12,
      }),
      line(edge(1), { stroke: "gas", width: 1, dash: true }),
      line(edge(-1), { stroke: "gas", width: 1, dash: true }),
      line(
        [
          [-100, ground],
          [100, ground],
        ],
        { stroke: "metal" },
      ),
      // Tower and nacelle sit downwind of the rotor plane.
      polygon(
        [
          [hub[0] + 5, ground],
          [hub[0] + 9, ground],
          [hub[0] + 8, hub[1] - 2],
          [hub[0] + 6, hub[1] - 2],
        ],
        { fill: "metal" },
      ),
      rect(hub[0] + 1, hub[1] - 2.5, 12, 5, { fill: "dark", stroke: "metal" }),
    ];
    for (const fraction of [-0.7, -0.25, 0.25, 0.7])
      shapes.push(
        ...tracers(
          xs.map((x): Vec => [x, hub[1] + fraction * tube(x)]),
          6,
          phase * Math.max(1, Math.round(p.wind / 4)),
          "gas",
          1,
        ),
      );
    for (let i = 0; i < 3; i++) {
      const height = radius * Math.sin(turn + (2 * Math.PI * i) / 3);
      shapes.push(
        polygon(
          [
            [hub[0] - 1, hub[1]],
            [hub[0] + 1, hub[1]],
            [hub[0] + 0.3, hub[1] + height],
            [hub[0] - 0.3, hub[1] + height],
          ],
          { fill: "accent" },
        ),
      );
    }
    // Wind speed far upstream, at the rotor and in the far wake.
    const scale = 30 / p.wind;
    const speed = (x: number, value: number, name: string) => [
      arrow([x, -45], [x + value * scale, -45], "gas"),
      text(
        [x, -41.5],
        name + " " + value.toFixed(1) + " m/s",
        "gas",
        4,
        "start",
      ),
    ];
    shapes.push(
      circle(hub, 2, { fill: "metal" }),
      ...speed(-96, p.wind, "free wind"),
      ...speed(-50, disk.disk, "at rotor"),
      ...speed(50, disk.wake, "far wake"),
      // Thrust pushes the rotor downwind.
      arrow(
        [hub[0] + 13, hub[1]],
        [hub[0] + 13 + 26 * Math.min(1, disk.ct), hub[1]],
        "force",
      ),
      text(
        [hub[0] + 15, hub[1] + 5],
        "thrust " + (disk.thrust_N / 1000).toFixed(0) + " kN",
        "force",
        4,
        "start",
      ),
      text(
        [-98, 53],
        "Cp " +
          disk.cp.toFixed(3) +
          " · " +
          (disk.power_W / 1000).toFixed(0) +
          " kW",
        "gas",
        6,
        "start",
      ),
      text(
        [98, 53],
        byRotor
          ? "rotor curve, a = " + induction.toFixed(3)
          : "ideal disk, a = " + induction.toFixed(2),
        "muted",
        4.5,
        "end",
      ),
      text(
        [98, 46],
        "Betz limit 16/27 = " + betz.toFixed(3),
        "muted",
        4,
        "end",
      ),
      text(
        [hub[0] + 12, ground + 2.5],
        rotor.rpm.toFixed(1) + " rpm",
        "accent",
        4.5,
        "start",
      ),
    );
    return shapes;
  },
  checks(p) {
    const { setup, rotor, disk, induction } = state(p);
    const area = rotor.area_m2;
    // Scan the energy route. The grid of 1/3000 lands exactly on a = 1/3.
    let best = 0,
      highest = 0;
    for (let i = 0; i <= 1500; i++) {
      const cp = actuatorDisk(p.wind, i / 3000, p.density, area).cp;
      if (cp > highest) [best, highest] = [i / 3000, cp];
    }
    let curvePeak = 0;
    for (let i = 0; i <= 2000; i++)
      curvePeak = Math.max(curvePeak, rotorCp(i / 100, p.best, p.peak));
    const closed = 4 * rotor.induction * (1 - rotor.induction) ** 2;
    // Rated-power behaviour, tested at the best tip-speed ratio.
    const tuned = { ...setup, tsr: setup.best };
    const knee = ratedWind(tuned);
    const below = rotorPoint({ ...tuned, wind: 0.8 * knee }),
      above = rotorPoint({ ...tuned, wind: 1.5 * knee });
    const kW = (w: number) => (w / 1000).toFixed(1);
    return [
      check(
        "The momentum-theory power coefficient never exceeds 16/27 and peaks at a = 1/3",
        highest <= betz * (1 + 1e-12) &&
          near(best, 1 / 3, 1e-12) &&
          near(highest, betz, 1e-12),
        `A scan of the stream tube’s kinetic-energy loss over 1,501 inductions peaks at a = ${best.toFixed(4)} with Cp = ${highest.toFixed(5)}. 16/27 = ${betz.toFixed(5)}.`,
      ),
      check(
        "Thrust times the wind speed at the disk equals the kinetic energy the stream tube loses",
        near(disk.thrustPower_W, disk.power_W, 1e-9, 1e-6),
        `${kW(disk.thrustPower_W)} kW from thrust × disk speed against ${kW(disk.power_W)} kW from ½ṁ(V² − V_wake²).`,
      ),
      check(
        "The momentum the air loses equals the pressure step across the disk times its area",
        near(disk.thrust_N, disk.pressureThrust_N, 1e-9, 1e-6) &&
          near(disk.ct, 4 * induction * (1 - induction), 1e-9, 1e-12),
        `${(disk.thrust_N / 1000).toFixed(2)} kN from ṁ(V − V_wake) against ${(disk.pressureThrust_N / 1000).toFixed(2)} kN from a ${disk.pressureStep_Pa.toFixed(1)} Pa step. Ct = ${disk.ct.toFixed(4)} against 4a(1 − a) = ${(4 * induction * (1 - induction)).toFixed(4)}.`,
      ),
      check(
        "The assumed rotor curve stays below the Betz limit, and an ideal disk at the rotor’s induction takes the same power",
        curvePeak <= betz &&
          near(rotor.disk.cp, rotor.cp, 1e-9, 1e-12) &&
          near(closed, rotor.cp, 1e-9, 1e-12),
        `The curve peaks at Cp = ${curvePeak.toFixed(3)}. The rotor’s Cp of ${rotor.cp.toFixed(4)} needs a = ${rotor.induction.toFixed(4)}, where the disk gives ${rotor.disk.cp.toFixed(4)}.`,
      ),
      check(
        "Below rated wind speed power follows the cube of wind speed; above it the rating holds and thrust falls",
        near(below.power_W, 0.8 ** 3 * setup.rated_W, 1e-9) &&
          near(above.power_W, setup.rated_W, 1e-12) &&
          above.disk.ct < below.disk.ct,
        `At the best tip-speed ratio the rating is reached at ${knee.toFixed(2)} m/s. ${kW(below.power_W)} kW at 80% of that speed, ${kW(above.power_W)} kW at 150%. Ct falls from ${below.disk.ct.toFixed(3)} to ${above.disk.ct.toFixed(3)}.`,
      ),
    ];
  },
  predict: {
    question:
      "Keep the upstream wind speed fixed and raise axial induction to 0.45. What increases at the ideal disk?",
    choices: [
      { id: "both", label: "Both thrust and disk power" },
      { id: "power", label: "Disk power alone" },
      { id: "thrust", label: "Thrust alone" },
    ],
    test: {
      label: "Raise axial induction to 0.45",
      apply: (p) => ({ ...p, induction: 0.45 }),
    },
    unready(p) {
      if (p.mode !== 0)
        return "The rotor curve controls induction. Choose Set by hand to try a prediction.";
      if (p.induction >= 0.45)
        return "Axial induction is already at its maximum. Lower it to try a prediction.";
    },
    answer(before, after) {
      const read = (p: Params) => {
        const out = windTurbine.solve(p);
        return {
          speed: reading(out, "Wind at the rotor"),
          thrust: reading(out, "Thrust"),
          power: reading(out, "Disk power"),
        };
      };
      const a = read(before),
        b = read(after);
      const samePower = near(a.power, b.power),
        powerRises = !samePower && b.power > a.power;
      const id = !powerRises
        ? "thrust"
        : b.thrust > a.thrust
          ? "both"
          : "power";
      // Keep small changes visible even at the lowest wind speed.
      const show = (v: number) =>
        v.toLocaleString("en-US", { maximumSignificantDigits: 4 });
      return {
        id,
        explain: [
          `Thrust goes from ${show(a.thrust)} to ${show(b.thrust)} kN as the wind at the disk slows from ${a.speed.toFixed(2)} to ${b.speed.toFixed(2)} m/s.`,
          "Disk power is thrust times the wind speed through the disk.",
          samePower
            ? `The changes cancel and power stays at ${show(b.power)} kW.`
            : `Power ${powerRises ? "rises" : "falls"} from ${show(a.power)} to ${show(b.power)} kW because the ${powerRises ? "gain in thrust" : "drop in speed"} has the larger effect.`,
        ].join(" "),
      };
    },
  },
};

export { state as windState };
