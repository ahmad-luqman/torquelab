import { clamp, rpmRad } from "../../common";
import { vehicle } from "../../roadPlan";
import { arrow, circle, line, polar, polygon, rect, text } from "../shapes";
import { tractionRun, type TractionSample } from "../traction";
import {
  check,
  choice,
  control,
  type Bench,
  type Params,
  type Plot,
  type Shape,
  type Vec,
} from "../types";
import { weight_N } from "./standing-start";

const cases = ["Standing start", "50 km/h in fourth", "50 km/h with kickdown"];
const fmt = (x: number) => x.toFixed(2);
// Keep numerical solves out of the animation loop. The same immutable run
// feeds all three plots, the readings, the diagram and the checks.
let last: { key: string; run: ReturnType<typeof tractionRun> } | undefined;
function state(p: Params) {
  const key = JSON.stringify(p);
  if (last?.key !== key) last = { key, run: tractionRun(p) };
  return last.run;
}
function at(samples: TractionSample[], t: number) {
  let lo = 0,
    hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t > t) hi = mid;
    else lo = mid;
  }
  return t - samples[lo].t < samples[hi].t - t ? samples[lo] : samples[hi];
}

export const wheelspin: Bench = {
  id: "wheelspin",
  name: "Wheelspin and load transfer",
  family: "Power systems",
  question: "Can less torque at the wheels get the car to 100 km/h sooner?",
  summary:
    "Compare a full-torque launch with traction control. Watch the driven tread outrun the car as load moves rearward. For a passing test, start at 50 km/h in fourth and try a downshift.",
  source: {
    label: "MathWorks · Longitudinal vehicle and axle loads",
    url: "https://www.mathworks.com/help/sdl/ref/vehiclebody.html",
  },
  related: "i4",
  companion: "standing-start",
  period_s: 12,
  limits: [
    "The inline-four, 1,400 kg car and four ratios follow Standing start. The driven wheels have a combined inertia. The free wheels have negligible inertia.",
    "The car is level and pitch is in equilibrium. Resistance acts at the centre of mass. Sliding friction is assumed to be 80% of peak grip. Real tyres deform and their force varies with slip.",
    "Ideal traction control limits clutch and engine torque. The launch governor holds the selected rpm until lock. Upshifts use road speed equivalent to 6,000 rpm. The passing test can shift from fourth to second.",
    "The side view slows wheel rotation. A shift interrupts the drive for the selected time. The model omits gear inertia, active suspension and lateral forces.",
  ],
  controls: [
    {
      title: "Driver",
      items: [
        choice("start", "Start", cases),
        choice("control", "Traction control", ["Off", "On"]),
        control("launch", "Standing launch", 3000, 1500, 5000, "rpm", 100),
        control("clutch", "Sliding clutch limit", 220, 90, 270, "N·m", 10),
        control("time", "Shift interruption", 0.3, 0, 0.8, "s", 0.05),
      ],
    },
    {
      title: "Tyres",
      items: [
        choice("drive", "Driven wheels", ["Front", "Rear"]),
        control("grip", "Peak friction", 0.6, 0.25, 1.2, "", 0.05),
        control("inertia", "Driven wheel inertia", 2, 1, 5, "kg·m²", 0.25),
      ],
    },
    {
      title: "Load transfer",
      items: [
        control("front", "Static front share", 55, 40, 65, "%"),
        control("height", "Centre of mass height", 0.55, 0, 0.85, "m", 0.05),
        control("wheelbase", "Wheelbase", 2.65, 2.3, 3.15, "m", 0.05),
      ],
    },
  ],
  solve(p) {
    const r = state(p);
    const alternate = tractionRun(
      p.start ? { ...p, start: 3 - p.start } : { ...p, control: 1 - p.control },
    );
    const otherLabel = p.start
      ? p.start === 1
        ? "With kickdown"
        : "Staying in fourth"
      : p.control
        ? "Without traction control"
        : "With traction control";
    return {
      readings: [
        {
          label: r.reached
            ? p.start
              ? "50–100 km/h"
              : "0–100 km/h"
            : "Elapsed time",
          value: r.time,
          unit: "s",
          digits: 2,
        },
        ...(alternate.reached
          ? [{ label: otherLabel, value: alternate.time, unit: "s", digits: 2 }]
          : []),
        {
          label: "Peak tread overspeed",
          value: 3.6 * r.peakSlip,
          unit: "km/h",
        },
        { label: "Time spinning", value: r.spin, unit: "s", digits: 2 },
        {
          label: "Peak rearward transfer",
          value: r.peakTransfer / 1000,
          unit: "kN",
          digits: 2,
        },
        {
          label: "Peak drive force",
          value: r.peakForce / 1000,
          unit: "kN",
          digits: 2,
        },
        {
          label: "Downshifts",
          value: r.shifts.filter((s) => s.to < s.from).length,
          unit: "",
          digits: 0,
        },
        {
          label: "Upshifts",
          value: r.shifts.filter((s) => s.to > s.from).length,
          unit: "",
          digits: 0,
        },
        {
          label: "Tyre heat",
          value: Math.max(0, r.energy.tyreHeat) / 1000,
          unit: "kJ",
          digits: 2,
        },
        {
          label: "Clutch heat",
          value: Math.max(0, r.energy.clutchHeat) / 1000,
          unit: "kJ",
          digits: 2,
        },
        { label: "Fuel used", value: r.fuel * 1000, unit: "g" },
        { label: "Distance", value: r.distance, unit: "m" },
      ],
      warning: r.reached
        ? undefined
        : "The car did not reach 100 km/h in 45 seconds.",
    };
  },
  plots(p) {
    const r = state(p);
    const rows = Array.from({ length: 301 }, (_, i) =>
      at(r.samples, (r.time * i) / 300),
    );
    const lineFor = (label: string, read: (s: TractionSample) => number) => ({
      label,
      points: rows.map((s) => ({ x: s.t, y: read(s) })),
    });
    const base = {
      axis: "Time (s)",
      marker: r.shifts[0]
        ? {
            x: r.shifts[0].at,
            label: r.shifts[0].from + " → " + r.shifts[0].to,
          }
        : undefined,
    };
    const plots: Plot[] = [
      {
        ...base,
        title: "Road and tread speed",
        unit: "km/h",
        lines: [
          lineFor("Road", (s) => 3.6 * s.v),
          lineFor("Driven tread", (s) => 3.6 * s.u),
        ],
      },
      {
        ...base,
        title: "Axle loads",
        unit: "kN",
        lines: [
          lineFor("Front", (s) => s.front / 1000),
          lineFor("Rear", (s) => s.rear / 1000),
        ],
      },
      {
        ...base,
        title: "Across the clutch",
        unit: "rpm",
        lines: [
          lineFor("Engine", (s) => s.w / rpmRad),
          lineFor("Gearbox input", (s) => s.input / rpmRad),
        ],
      },
    ];
    return plots;
  },
  draw(p, phase) {
    const run = state(p);
    const s = at(run.samples, phase * run.time);
    const delta = s.u - s.v;
    const front: Vec = [53, -10],
      rear: Vec = [-53, -10];
    const centre: Vec = [
      -53 + (106 * p.front) / 100,
      -22 + (106 * p.height) / p.wheelbase,
    ];
    const shapes: Shape[] = [
      text([-94, 49], fmt(s.t) + " s", "muted", 5, "start"),
      text([0, 49], s.open ? "Clutch open" : "Gear " + s.gear, "metal", 5.8),
      text([94, 49], (3.6 * s.v).toFixed(1) + " km/h", "good", 5, "end"),
      line(
        [
          [-95, -23],
          [95, -23],
        ],
        { stroke: "muted", width: 1.2 },
      ),
      polygon(
        [
          [-83, -10],
          [-85, 8],
          [-55, 14],
          [-33, 30],
          [12, 30],
          [41, 13],
          [74, 8],
          [85, 2],
          [85, -10],
        ],
        { fill: "dark", stroke: "metal", width: 1.1 },
      ),
      polygon(
        [
          [-48, 13],
          [-31, 26],
          [-11, 26],
          [-11, 13],
        ],
        { fill: "cool", opacity: 0.4 },
      ),
      polygon(
        [
          [-7, 13],
          [-7, 26],
          [11, 26],
          [33, 13],
        ],
        { fill: "cool", opacity: 0.4 },
      ),
      rect(31, -1, 12, 8, { fill: "metal" }),
      line(
        [
          [37, 3],
          [37, -8],
          [p.drive ? -53 : 53, -8],
        ],
        { stroke: s.open ? "muted" : "accent", width: 2 },
      ),
      circle(centre, 2.5, { fill: "good", stroke: "metal" }),
      text([centre[0], centre[1] + 5], "CG", "good", 4.3),
      text(
        [0, -52],
        "Tread " +
          (s.u * 3.6).toFixed(1) +
          " km/h  ·  " +
          (Math.abs(delta) < 0.01
            ? "Rolling"
            : delta > 0
              ? "Wheelspin"
              : "Braking slip"),
        Math.abs(delta) < 0.01 ? "metal" : "hot",
        5.1,
      ),
    ];
    [front, rear].forEach(([x, y], i) => {
      const driven = i === p.drive;
      const angle = -(driven ? s.tread : s.distance) / (vehicle.radius_m * 10);
      const tone = driven ? "accent" : "muted";
      shapes.push(
        circle([x, y], 12, { fill: "dark", stroke: tone, width: 2 }),
        circle([x, y], 8, { stroke: "metal", width: 0.8 }),
      );
      for (let n = 0; n < 5; n++)
        shapes.push(
          line([[x, y], polar(8, angle + (n * 2 * Math.PI) / 5, [x, y])], {
            stroke: tone,
            width: 1.2,
          }),
        );
      shapes.push(circle([x, y], 2.5, { fill: "metal" }));
      const normal = i ? s.rear : s.front;
      shapes.push(
        arrow([x, -24], [x, -24 + (48 * normal) / weight_N], "cool"),
        text([x, -34], fmt(normal / 1000) + " kN", "cool", 4.9),
      );
      if (driven)
        shapes.push(
          arrow([x, -22], [x + clamp(s.force / 250, -35, 38), -22], "accent"),
        );
    });
    return shapes;
  },
  checks(p) {
    const r = state(p),
      e = r.energy;
    const norm = r.samples.every(
      (s) => Math.abs(s.front + s.rear - weight_N) < 1e-6,
    );
    return [
      check(
        "Axle loads add to the vehicle weight",
        norm && r.minLoad > 0,
        "The lightest axle still carries " +
          fmt(r.minLoad / 1000) +
          " kN. Total load is " +
          fmt(weight_N / 1000) +
          " kN.",
      ),
      check(
        "Contact force stays within the current axle grip",
        r.maxExcess < 1e-4,
        "The model checks the dynamic normal load and the applicable friction at every step.",
      ),
      check(
        "Crank work covers stored energy, road load and all losses",
        Math.abs(r.residual) < 1e-4 && r.minHeat >= -1e-5,
        fmt(e.crank / 1000) +
          " kJ at the crank, " +
          fmt(r.deltaK / 1000) +
          " kJ stored, " +
          fmt((e.road + e.transmission) / 1000) +
          " kJ on the road and in the gears, " +
          fmt((e.tyreHeat + e.clutchHeat) / 1000) +
          " kJ in slipping contacts.",
      ),
      check(
        "Road and tread distances agree when rolling",
        Math.abs(r.samples.at(-1)!.tread - r.distance) < 1e-4 ||
          r.energy.tyreHeat > 0,
        "Driven tread travel differs from road distance by " +
          fmt(r.samples.at(-1)!.tread - r.distance) +
          " m.",
      ),
    ];
  },
};

export { state as tractionState, at as tractionAt };
