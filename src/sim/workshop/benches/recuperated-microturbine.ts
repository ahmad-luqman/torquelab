import { airCp } from "../../flight";
import { arrow, circle, line, polygon, rect, text, tracers } from "../shapes";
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

// Cold-air standard: dry air as an ideal gas with constant cp = 3.5 R on
// both sides of the combustor, so (γ − 1)/γ = 2/7. Fuel mass is neglected.
const cp = airCp,
  exponent = 2 / 7,
  // ISO inlet of 59 °F and the 190 °F heat-exchanger exhaust temperature are
  // the conditions of Table 5-2 in the EPA catalog cited as this bench's source.
  ambient_K = (59 - 32) / 1.8 + 273.15,
  stack_K = (190 - 32) / 1.8 + 273.15;

export const microturbineAmbient_K = ambient_K,
  microturbineStack_K = stack_K;

export type MicroturbineSetup = {
  ratio: number; // compressor pressure ratio
  inlet_K: number; // turbine inlet temperature
  flow: number; // air, kg/s
  compressor: number; // isentropic efficiency
  turbine: number; // isentropic efficiency
  generator: number; // shaft to terminals, power electronics included
  effectiveness: number; // recuperator, 0 to 1
  loss: number; // fraction of pressure lost in each recuperator pass
  bypass: boolean; // exhaust routed around the recuperator
};

export function microturbine(s: MicroturbineSetup) {
  const capacity = s.flow * cp; // W/K, the same for air and exhaust
  const x = Math.max(1, s.ratio) ** exponent;
  const discharge_K = ambient_K * (1 + (x - 1) / s.compressor);
  // Compressed air always crosses the matrix. A bypass spares only the
  // exhaust pass, so one of the two pressure losses remains.
  const expansion = Math.max(1, s.ratio * (1 - s.loss) ** (s.bypass ? 1 : 2));
  const exhaust_K = s.inlet_K * (1 - s.turbine * (1 - expansion ** -exponent));
  // Heat only flows from the hotter stream. With the exhaust cooler than
  // the compressed air the recuperator has nothing to give.
  const preheat_K = s.bypass
    ? 0
    : s.effectiveness * Math.max(0, exhaust_K - discharge_K);
  const burner_K = discharge_K + preheat_K; // combustor inlet
  const leaving_K = exhaust_K - preheat_K; // exhaust after the recuperator
  const compressor_W = capacity * (discharge_K - ambient_K);
  const turbine_W = capacity * (s.inlet_K - exhaust_K);
  const shaft_W = turbine_W - compressor_W;
  // Below self-sustaining the generator would have to motor the shaft.
  const electric_W =
    shaft_W >= 0 ? shaft_W * s.generator : shaft_W / s.generator;
  const fuel_W = capacity * (s.inlet_K - burner_K);
  const useful_W = capacity * Math.max(0, leaving_K - stack_K);
  const stack_W = capacity * (Math.min(leaving_K, stack_K) - ambient_K);
  return {
    discharge_K,
    exhaust_K,
    burner_K,
    leaving_K,
    expansion,
    compressor_W,
    turbine_W,
    shaft_W,
    electric_W,
    generatorLoss_W: shaft_W - electric_W,
    fuel_W,
    preheat_W: capacity * preheat_K,
    useful_W,
    stack_W,
    electrical: fuel_W > 0 ? electric_W / fuel_W : 0,
    total: fuel_W > 0 ? (electric_W + useful_W) / fuel_W : 0,
  };
}

// Simple Brayton cycle with component efficiencies and no pressure loss.
// x is the isentropic temperature ratio and theta the ratio of turbine
// inlet to compressor inlet temperature.
export function simpleBrayton(
  x: number,
  theta: number,
  compressor: number,
  turbine: number,
) {
  const rise = (x - 1) / compressor;
  return (turbine * theta * (1 - 1 / x) - rise) / (theta - 1 - rise);
}

const setupOf = (p: Params): MicroturbineSetup => ({
  ratio: p.ratio,
  inlet_K: p.tit + 273.15,
  flow: p.flow,
  compressor: p.comp / 100,
  turbine: p.turb / 100,
  generator: p.gen / 100,
  effectiveness: p.eff / 100,
  loss: p.loss / 100,
  bypass: p.path === 1,
});

function state(p: Params) {
  const setup = setupOf(p);
  const through = microturbine({ ...setup, bypass: false });
  const around = microturbine({ ...setup, bypass: true });
  return { setup, through, around, now: setup.bypass ? around : through };
}

const kW = (w: number) => w / 1000;
const celsius = (k: number) => k - 273.15;
const degrees = (k: number) => celsius(k).toFixed(0) + " °C";

export const recuperatedMicroturbine: Bench = {
  id: "recuperated-microturbine",
  name: "Recuperated microturbine",
  family: "Heat engines and cycles",
  question:
    "At the same turbine inlet temperature, how much fuel does a recuperator save and how much heating output does it cost?",
  summary:
    "Switch the exhaust around the recuperator and compare fuel demand with the heat left for the building. Then raise the pressure ratio and watch the advantage shrink as the exhaust cools toward the compressed air.",
  source: {
    label: "US EPA · Catalog of CHP Technologies, Section 5: Microturbines",
    url: "https://www.epa.gov/sites/default/files/2015-07/documents/catalog_of_chp_technologies_section_5._characterization_-_microturbines.pdf#page=7",
  },
  related: "ts",
  limits: [
    "Air is an ideal gas with constant specific heat on both sides of the combustor. Fuel mass, combustion efficiency, bearing losses and the fuel gas booster are left out, so efficiencies read a few points high.",
    "Effectiveness and pressure loss are independent sliders. In a real matrix more surface buys effectiveness with pressure drop, and both change at part load.",
    "The heat-recovery exchanger cools the exhaust to a fixed 88 °C (190 °F), the figure in the EPA table, whatever the water temperature. Useful heat is everything above that.",
    "The bench holds turbine inlet temperature and air flow. A real unit follows load by changing speed and firing temperature together.",
  ],
  controls: [
    {
      title: "Cycle",
      items: [
        control("ratio", "Pressure ratio", 3.5, 1.5, 8, "", 0.1),
        control("tit", "Turbine inlet temperature", 900, 700, 1000, "°C", 10),
        control("flow", "Air flow", 0.3, 0.1, 1, "kg/s", 0.01),
      ],
    },
    {
      title: "Recuperator",
      items: [
        choice("path", "Exhaust path", ["Through recuperator", "Bypassed"]),
        control("eff", "Effectiveness", 85, 0, 95, "%"),
        control("loss", "Pressure loss per pass", 3, 0, 8, "%", 0.5),
      ],
    },
    {
      title: "Machines",
      items: [
        control("comp", "Compressor efficiency", 79, 60, 90, "%"),
        control("turb", "Turbine efficiency", 85, 65, 92, "%"),
        control("gen", "Generator and electronics", 90, 80, 100, "%"),
      ],
    },
  ],
  solve(p) {
    const { through, around, now } = state(p);
    return {
      readings: [
        {
          label: "Fuel heat, recuperator in",
          value: kW(through.fuel_W),
          unit: "kW",
        },
        { label: "Fuel heat, bypassed", value: kW(around.fuel_W), unit: "kW" },
        {
          label: "Heating output, recuperator in",
          value: kW(through.useful_W),
          unit: "kW",
        },
        {
          label: "Heating output, bypassed",
          value: kW(around.useful_W),
          unit: "kW",
        },
        {
          label: "Electrical output, recuperator in",
          value: kW(through.electric_W),
          unit: "kW",
          digits: 2,
        },
        {
          label: "Electrical output, bypassed",
          value: kW(around.electric_W),
          unit: "kW",
          digits: 2,
        },
        {
          label: "Electrical efficiency now",
          value: 100 * now.electrical,
          unit: "%",
        },
        {
          label: "Electricity plus heat now",
          value: 100 * now.total,
          unit: "%",
        },
        {
          label: "Compressor power",
          value: kW(now.compressor_W),
          unit: "kW",
        },
        {
          label: "Generator loss",
          value: kW(now.generatorLoss_W),
          unit: "kW",
          digits: 2,
        },
        { label: "Stack loss", value: kW(now.stack_W), unit: "kW", digits: 2 },
        {
          label: "Compressor discharge",
          value: celsius(now.discharge_K),
          unit: "°C",
          digits: 0,
        },
        {
          label: "Turbine exhaust",
          value: celsius(now.exhaust_K),
          unit: "°C",
          digits: 0,
        },
        {
          label: "Exhaust to heat recovery",
          value: celsius(now.leaving_K),
          unit: "°C",
          digits: 0,
        },
      ],
      warning:
        now.shaft_W <= 0
          ? "The turbine cannot drive its own compressor at these settings"
          : through.exhaust_K <= through.discharge_K
            ? "Turbine exhaust is cooler than the compressed air, so the recuperator has nothing to give"
            : now.leaving_K <= stack_K
              ? "The exhaust leaves below the heat-recovery temperature, so no heating output is credited"
              : undefined,
    };
  },
  plots(p) {
    const { setup, now } = state(p);
    const percent = (v: number) => Math.max(0, 100 * v);
    const ratios = Array.from({ length: 66 }, (_, i) => 1.5 + i * 0.1);
    const byRatio = ratios.map((ratio) => ({
      x: ratio,
      through: microturbine({ ...setup, ratio, bypass: false }),
      around: microturbine({ ...setup, ratio, bypass: true }),
    }));
    const grades = Array.from({ length: 96 }, (_, i) => i);
    const byGrade = grades.map((x) => ({
      x,
      ...microturbine({ ...setup, effectiveness: x / 100, bypass: false }),
    }));
    const firing = Array.from({ length: 61 }, (_, i) => 700 + i * 5);
    const byFiring = firing.map((x) => ({
      x,
      through: microturbine({ ...setup, inlet_K: x + 273.15, bypass: false }),
      around: microturbine({ ...setup, inlet_K: x + 273.15, bypass: true }),
    }));
    return [
      {
        title: "Electrical efficiency against pressure ratio",
        axis: "Pressure ratio",
        unit: "%",
        lines: [
          {
            label: "Recuperator in",
            points: byRatio.map((r) => ({
              x: r.x,
              y: percent(r.through.electrical),
            })),
          },
          {
            label: "Bypassed",
            points: byRatio.map((r) => ({
              x: r.x,
              y: percent(r.around.electrical),
            })),
          },
        ],
        marker: {
          x: p.ratio,
          label: percent(now.electrical).toFixed(1) + " % now",
        },
      },
      {
        title: "Fuel demand and heating output against effectiveness",
        axis: "Effectiveness (%)",
        unit: "kW",
        lines: [
          {
            label: "Fuel heat",
            points: byGrade.map((r) => ({ x: r.x, y: kW(r.fuel_W) })),
          },
          {
            label: "Heating output",
            points: byGrade.map((r) => ({ x: r.x, y: kW(r.useful_W) })),
          },
        ],
        // The curve keeps both pressure-loss passes, so it has no point
        // for the bypass, which keeps one.
        marker: setup.bypass ? undefined : { x: p.eff, label: "Now" },
      },
      {
        title: "Efficiency against turbine inlet temperature",
        axis: "Inlet (°C)",
        unit: "%",
        lines: [
          {
            label: "Electrical",
            points: byFiring.map((r) => ({
              x: r.x,
              y: percent(r.through.electrical),
            })),
          },
          {
            label: "Bypassed",
            points: byFiring.map((r) => ({
              x: r.x,
              y: percent(r.around.electrical),
            })),
          },
          {
            label: "With heat",
            points: byFiring.map((r) => ({
              x: r.x,
              y: percent(r.through.total),
            })),
          },
        ],
        marker: { x: p.tit, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const { setup, now } = state(p);
    const running = now.shaft_W > 0;
    const shaftY = -34;
    const speed = Math.max(1, Math.round(p.flow / 0.15));
    // Flow routes. Air rises from the compressor, crosses the matrix and
    // turns down into the combustor. Exhaust climbs through or around it.
    const intake: Vec[] = [
      [-71, 2],
      [-71, -26],
      [-64, -26],
    ];
    const cold: Vec[] = [
      [-44, -28],
      [-34, -28],
      [-34, 17],
      [-4, 17],
    ];
    const warm: Vec[] = [
      [-4, 17],
      [36, 17],
      [62, 17],
      [62, 6],
    ];
    const fired: Vec[] = [
      [62, -12],
      [62, shaftY],
      [30, shaftY],
    ];
    const riser: Vec[] = [
      [16, -21],
      [16, -4],
    ];
    const matrix: Vec[] = [
      [16, -4],
      [16, 36],
    ];
    const around: Vec[] = [
      [16, -4],
      [-14, -4],
      [-14, 32],
      [16, 32],
      [16, 36],
    ];
    const stack: Vec[] = [
      [16, 46],
      [16, 57],
    ];
    const pipe = (points: Vec[], live = true): Shape[] =>
      live
        ? [line(points, { stroke: "dark", width: 4 })]
        : [line(points, { stroke: "dark", width: 1.2, dash: true })];
    const blades = (x0: number, x1: number, half0: number, half1: number) =>
      Array.from({ length: 4 }, (_, i) => {
        const f = (i + 0.5) / 4;
        const x = x0 + f * (x1 - x0),
          half = half0 + f * (half1 - half0);
        const y =
          shaftY +
          half * 0.8 * Math.cos(2 * Math.PI * ((running ? phase : 0) * 3 + f));
        return line(
          [
            [x, shaftY],
            [x, y],
          ],
          { stroke: "accent", width: 1.4 },
        );
      });
    const flame = running
      ? 3 + 1.2 * Math.sin(2 * Math.PI * phase * 6)
      : now.fuel_W > 0
        ? 2
        : 0;
    const shapes: Shape[] = [
      ...pipe(intake),
      ...pipe(cold),
      ...pipe(warm),
      ...pipe(fired),
      ...pipe(riser),
      ...pipe(matrix, !setup.bypass),
      ...pipe(around, setup.bypass),
      ...pipe(stack),
      // Recuperator matrix, greyed out when the exhaust goes around it.
      rect(-4, 6, 40, 22, {
        fill: "dark",
        stroke: setup.bypass ? "muted" : "metal",
        opacity: 0.85,
      }),
      ...Array.from({ length: 7 }, (_, i) =>
        line(
          [
            [1 + i * 5, 8],
            [1 + i * 5, 26],
          ],
          { stroke: setup.bypass ? "muted" : "hot", opacity: 0.45 },
        ),
      ),
      line(
        [
          [-4, 17],
          [36, 17],
        ],
        { stroke: setup.bypass ? "cool" : "gas", width: 1.6, opacity: 0.8 },
      ),
      // Heat-recovery exchanger and stack.
      rect(4, 36, 24, 10, { fill: "dark", stroke: "metal" }),
      line(
        [
          [6, 41],
          [10, 44],
          [14, 38],
          [18, 44],
          [22, 38],
          [26, 41],
        ],
        { stroke: "fluid", width: 1.2 },
      ),
      // Generator, shaft, compressor and turbine.
      line(
        [
          [-78, shaftY],
          [10, shaftY],
        ],
        { stroke: "metal", width: 2 },
      ),
      rect(-96, -43, 18, 18, { fill: "dark", stroke: "metal", width: 1.2 }),
      circle([-87, shaftY], 5, { stroke: "field", width: 1.2 }),
      polygon(
        [
          [-64, -50],
          [-44, -42],
          [-44, -26],
          [-64, -18],
        ],
        { fill: "dark", stroke: "metal", width: 1.2 },
      ),
      ...blades(-64, -44, 16, 8),
      polygon(
        [
          [10, -50],
          [30, -42],
          [30, -26],
          [10, -18],
        ],
        { fill: "dark", stroke: "metal", width: 1.2 },
      ),
      ...blades(30, 10, 8, 16),
      // Combustor.
      rect(52, -12, 20, 18, { fill: "dark", stroke: "metal", width: 1.2 }),
      circle([62, -4], flame, { fill: "hot", opacity: 0.85 }),
      arrow([92, -3], [73, -3], "hot"),
      text(
        [98, -19],
        "fuel " + kW(now.fuel_W).toFixed(0) + " kW",
        "hot",
        4.5,
        "end",
      ),
      // Labels.
      text([-71, 5], "air " + degrees(ambient_K), "cool", 4.5),
      text([-37, -4], degrees(now.discharge_K), "cool", 4.5, "end"),
      text(
        [38, 21],
        setup.bypass
          ? degrees(now.burner_K) + ", not preheated"
          : "preheated to " + degrees(now.burner_K),
        setup.bypass ? "cool" : "gas",
        4.5,
        "start",
      ),
      text([66, -29], degrees(setup.inlet_K), "hot", 4.5, "start"),
      text([19, -14], degrees(now.exhaust_K), "hot", 4.5, "start"),
      text(
        [32, 39],
        degrees(now.leaving_K) +
          " · " +
          kW(now.useful_W).toFixed(0) +
          " kW heat",
        "fluid",
        4.5,
        "start",
      ),
      text(
        [-98, 50],
        kW(now.electric_W).toFixed(1) +
          " kW electric at " +
          (100 * now.electrical).toFixed(1) +
          " %",
        "accent",
        6,
        "start",
      ),
    ];
    if (running)
      shapes.push(
        ...tracers(intake, 2, phase * speed, "cool"),
        ...tracers(cold, 4, phase * speed, "cool"),
        ...tracers(warm, 4, phase * speed, setup.bypass ? "cool" : "gas"),
        ...tracers(fired, 3, phase * speed, "hot"),
        ...tracers(riser, 1, phase * speed, "hot"),
        ...tracers(
          setup.bypass ? around : matrix,
          setup.bypass ? 5 : 3,
          phase * speed,
          "hot",
        ),
        ...tracers(stack, 1, phase * speed, "gas"),
      );
    return shapes;
  },
  checks(p) {
    const { setup, now } = state(p);
    const capacity = setup.flow * cp;
    const balance =
      now.electric_W + now.generatorLoss_W + now.useful_W + now.stack_W;
    // Heat still in the turbine exhaust above the stack temperature, less
    // what the air took on its way to the combustor.
    const credited = Math.max(
      0,
      capacity * (now.exhaust_K - stack_K) -
        capacity * (now.burner_K - now.discharge_K),
    );
    // Generator loss from its efficiency alone, then the electrical output
    // by two routes: across the shaft, and across the plant boundary as
    // fuel less the heat carried out by the exhaust.
    const shaft = now.turbine_W - now.compressor_W;
    const loss =
      shaft >= 0
        ? (1 - setup.generator) * shaft
        : (1 - 1 / setup.generator) * shaft;
    const boundary = now.fuel_W - capacity * (now.leaving_K - ambient_K) - loss;
    const x = setup.ratio ** exponent,
      theta = setup.inlet_K / ambient_K;
    const bare = microturbine({ ...setup, effectiveness: 0, loss: 0 });
    const closed = simpleBrayton(x, theta, setup.compressor, setup.turbine);
    const ideal = microturbine({
      ...setup,
      compressor: 1,
      turbine: 1,
      generator: 1,
      effectiveness: 1,
      loss: 0,
      bypass: false,
    });
    // A perfect recuperator on ideal machines returns all exhaust heat down
    // to compressor discharge, provided the exhaust is the hotter stream.
    const limit = x * x < theta ? 1 - x / theta : 1 - 1 / x;
    const free = { ...setup, loss: 0 };
    const kept = microturbine({ ...free, bypass: false }),
      spilled = microturbine({ ...free, bypass: true });
    const saved = spilled.fuel_W - kept.fuel_W,
      given = spilled.useful_W + spilled.stack_W - kept.useful_W - kept.stack_W;
    const entropy_W_K =
      capacity *
      (Math.log(now.burner_K / now.discharge_K) +
        Math.log(now.leaving_K / now.exhaust_K));
    const carnot = 1 - ambient_K / setup.inlet_K;
    return [
      check(
        "Subtract compressor work and generator losses. Credit only the exhaust heat remaining after preheating the incoming air.",
        near(now.electric_W, shaft - loss, 1e-9, 1e-6) &&
          near(now.electric_W, boundary, 1e-9, 1e-6) &&
          near(now.useful_W, credited, 1e-9, 1e-6),
        `Turbine ${kW(now.turbine_W).toFixed(1)} − compressor ${kW(now.compressor_W).toFixed(1)} − generator loss ${kW(loss).toFixed(1)} = ${kW(shaft - loss).toFixed(1)} kW, and fuel less exhaust heat and that loss gives ${kW(boundary).toFixed(1)} kW, against ${kW(now.electric_W).toFixed(1)} kW electric. Heat credit ${kW(now.useful_W).toFixed(1)} kW after ${kW(now.preheat_W).toFixed(1)} kW of preheating, against ${kW(credited).toFixed(1)} kW from the exhaust side.`,
      ),
      check(
        "Fuel heat equals electrical output plus generator loss, useful heat and stack loss",
        near(now.fuel_W, balance, 1e-9, 1e-6),
        `${kW(now.fuel_W).toFixed(2)} kW = ${kW(now.electric_W).toFixed(2)} + ${kW(now.generatorLoss_W).toFixed(2)} + ${kW(now.useful_W).toFixed(2)} + ${kW(now.stack_W).toFixed(2)} kW.`,
      ),
      check(
        "With zero effectiveness and no pressure loss the cycle reduces to the simple Brayton efficiency",
        near(bare.shaft_W, closed * bare.fuel_W, 1e-9, 1e-6),
        `Model ${(100 * (bare.fuel_W > 0 ? bare.shaft_W / bare.fuel_W : 0)).toFixed(3)} % at the shaft against ${(100 * closed).toFixed(3)} % in closed form.`,
      ),
      check(
        "Ideal machines with a perfect recuperator reach 1 − (T1/T3)·r^((γ−1)/γ)",
        near(ideal.shaft_W, limit * ideal.fuel_W, 1e-9, 1e-6),
        `Model ${(100 * (ideal.fuel_W > 0 ? ideal.shaft_W / ideal.fuel_W : 0)).toFixed(3)} % against ${(100 * limit).toFixed(3)} % in closed form${x * x < theta ? "" : ", where the exhaust is too cool to preheat and the simple ideal cycle applies"}.`,
      ),
      check(
        "Without pressure loss the recuperator leaves electrical output alone and each kilowatt of fuel saved is a kilowatt less exhaust heat",
        near(kept.electric_W, spilled.electric_W, 1e-9, 1e-6) &&
          near(saved, given, 1e-9, 1e-6),
        `Fuel saved ${kW(saved).toFixed(2)} kW, exhaust heat given up ${kW(given).toFixed(2)} kW, electrical ${kW(kept.electric_W).toFixed(2)} and ${kW(spilled.electric_W).toFixed(2)} kW.`,
      ),
      check(
        "Heat crosses the recuperator only from hot to cold, and the cycle stays under the Carnot limit",
        entropy_W_K >= -1e-9 &&
          (now.preheat_W === 0 || now.burner_K <= now.exhaust_K + 1e-9) &&
          now.electrical <= carnot,
        `Recuperator entropy generation ${entropy_W_K.toFixed(2)} W/K. Air leaves it at ${degrees(now.burner_K)}, exhaust enters at ${degrees(now.exhaust_K)}. Electrical ${(100 * now.electrical).toFixed(1)} % against Carnot ${(100 * carnot).toFixed(1)} %.`,
      ),
    ];
  },
};

export { state as microturbineState };
