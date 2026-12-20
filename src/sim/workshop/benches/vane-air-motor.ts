import { rpmRad } from "../../common";
import {
  arcPoints,
  arrow,
  circle,
  line,
  polar,
  polygon,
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

// Sliding-vane air motor. A rotor of radius r = R − e turns inside a bore
// of radius R whose centre is offset by e, so the rotor touches the bore
// along one seal line. Angles are measured at the rotor centre, from the
// seal line, in the direction of rotation. A vane at angle θ reaches out
// to the bore at
//   ρ(θ) = −e·cos θ + √(R² − e²·sin² θ)
// The inlet port lies just after the seal and the exhaust port before it.

// Assumed frame size, air properties and expansion law.
export const frame = { bore_m: 0.03, length_m: 0.04 };
export const air = {
  gamma: 1.4, // chambers expand without heat exchange
  R: 287.05, // J/(kg·K)
  supply_K: 293.15,
  atmosphere_Pa: 101325,
};

export type VaneMotor = {
  vanes: number;
  offset_m: number; // e
  supply_Pa: number; // absolute
  exhaust_Pa: number; // absolute
  closes: number; // a chamber is cut off when its trailing vane gets here
  opens: number; // and released when its leading vane gets here
  rpm: number;
  port: number; // inlet loss, Pa per (m³/s)²
};

const pitch = (m: VaneMotor) => (2 * Math.PI) / m.vanes;
const rotor = (m: VaneMotor) => frame.bore_m - m.offset_m;

export const reach = (m: VaneMotor, angle: number) =>
  -m.offset_m * Math.cos(angle) +
  Math.sqrt(frame.bore_m ** 2 - (m.offset_m * Math.sin(angle)) ** 2);

// Area between rotor and bore from the seal line to `angle`, in closed
// form: the integral of ½(ρ² − r²).
export function crescent(m: VaneMotor, angle: number) {
  const R = frame.bore_m,
    e = m.offset_m,
    s = Math.sin(angle);
  return (
    0.5 *
    ((R * R - rotor(m) ** 2) * angle +
      0.5 * e * e * Math.sin(2 * angle) -
      e * s * Math.sqrt(R * R - e * e * s * s) -
      R * R * Math.asin((e * s) / R))
  );
}

// The same area by adding thin wedges.
export function crescentBySteps(m: VaneMotor, angle: number, steps = 4000) {
  let sum = 0;
  for (let i = 0; i < steps; i++) {
    const at = ((i + 0.5) * angle) / steps;
    sum += (0.5 * (reach(m, at) ** 2 - rotor(m) ** 2) * angle) / steps;
  }
  return sum;
}

// Volume between a trailing vane at `angle` and the next vane ahead.
export const chamberVolume = (m: VaneMotor, angle: number) =>
  frame.length_m * (crescent(m, angle + pitch(m)) - crescent(m, angle));

// Area of vane face showing outside the rotor times its mean radius:
// (ρ − r) · (ρ + r) / 2 per unit length. Pressure on it gives torque.
const leverArea = (m: VaneMotor, angle: number) =>
  frame.length_m * 0.5 * (reach(m, angle) ** 2 - rotor(m) ** 2);

export function vaneMotorPoint(m: VaneMotor) {
  const cut_m3 = chamberVolume(m, m.closes);
  const release_m3 = chamberVolume(m, m.opens - pitch(m));
  // Assumed inlet loss: a pressure drop that grows with the square of the
  // volume of chambers filled per second.
  const filling = (m.vanes * cut_m3 * m.rpm) / 60;
  const fill_Pa = Math.max(m.exhaust_Pa, m.supply_Pa - m.port * filling ** 2);
  const ratio = release_m3 / cut_m3;
  const release_Pa = fill_Pa * ratio ** -air.gamma;
  // Work of one chamber over a turn: fill at constant pressure, expand,
  // then push the air out against the exhaust pressure.
  const work_J =
    fill_Pa * cut_m3 * (1 + (1 - ratio ** (1 - air.gamma)) / (air.gamma - 1)) -
    m.exhaust_Pa * release_m3;
  const torque_Nm = (m.vanes * work_J) / (2 * Math.PI);
  const mass = (fill_Pa * cut_m3) / (air.R * air.supply_K); // per chamber
  const massFlow = (m.vanes * mass * m.rpm) / 60;
  const exponent = (air.gamma - 1) / air.gamma;
  const cp = (air.gamma * air.R) / (air.gamma - 1);
  // Work the same air would give expanding ideally from supply to exhaust.
  const ideal_J =
    mass * cp * air.supply_K * (1 - (m.exhaust_Pa / m.supply_Pa) ** exponent);
  return {
    cut_m3,
    release_m3,
    ratio,
    filling,
    fill_Pa,
    release_Pa,
    work_J,
    torque_Nm,
    shaft_W: torque_Nm * m.rpm * rpmRad,
    mass,
    massFlow,
    freeAir_m3_s: (massFlow * air.R * air.supply_K) / air.atmosphere_Pa,
    ideal_J,
    ideal_W: (m.vanes * ideal_J * m.rpm) / 60,
    share: ideal_J > 0 ? work_J / ideal_J : 0,
  };
}

// Pressure in the chamber whose trailing vane is at `angle` (0…2π). The
// chamber that straddles the seal line is two pockets: see facePressures.
export function chamberPressure(m: VaneMotor, angle: number, fill_Pa: number) {
  if (angle <= m.closes) return fill_Pa;
  if (angle + pitch(m) >= m.opens) return m.exhaust_Pa;
  return (
    fill_Pa *
    (chamberVolume(m, m.closes) / chamberVolume(m, angle)) ** air.gamma
  );
}

// Pressures on the two faces of the vane at `angle`.
export function facePressures(m: VaneMotor, angle: number, fill_Pa: number) {
  const turn = 2 * Math.PI;
  const at = ((angle % turn) + turn) % turn;
  return {
    ahead: chamberPressure(m, at, fill_Pa),
    // Just past the seal the pocket behind the vane is open to the inlet.
    behind:
      at < pitch(m) ? fill_Pa : chamberPressure(m, at - pitch(m), fill_Pa),
  };
}

// Torque on the rotor with one vane at `angle`: the sum over all vanes of
// pressure difference × exposed area × arm.
export function rotorTorque(m: VaneMotor, angle: number, fill_Pa: number) {
  let sum = 0;
  for (let i = 0; i < m.vanes; i++) {
    const at = angle + i * pitch(m);
    const faces = facePressures(m, at, fill_Pa);
    sum += (faces.behind - faces.ahead) * leverArea(m, at);
  }
  return sum;
}

export function turnOfVanes(m: VaneMotor, fill_Pa: number, steps = 3000) {
  let mean = 0,
    low = Infinity,
    high = -Infinity;
  // The pattern repeats every vane pitch.
  for (let i = 0; i < steps; i++) {
    const torque = rotorTorque(m, ((i + 0.5) * pitch(m)) / steps, fill_Pa);
    mean += torque / steps;
    low = Math.min(low, torque);
    high = Math.max(high, torque);
  }
  return { mean_Nm: mean, low_Nm: low, high_Nm: high };
}

// Every chamber at the same pressure. Chamber torque is p·dV/dθ: the
// leading vane shows more face than the trailing one while the chamber
// grows, and less while it shrinks.
export function evenPressure(m: VaneMotor, pressure_Pa: number, angle: number) {
  const one = (at: number) =>
    pressure_Pa * (leverArea(m, at + pitch(m)) - leverArea(m, at));
  let sum = 0,
    largest = 0;
  for (let i = 0; i < m.vanes; i++) {
    const torque = one(angle + i * pitch(m));
    sum += torque;
    largest = Math.max(largest, Math.abs(torque));
  }
  // One chamber followed round a whole turn.
  const steps = 720;
  let work = 0;
  for (let i = 0; i < steps; i++)
    work += (one((2 * Math.PI * (i + 0.5)) / steps) * 2 * Math.PI) / steps;
  return { sum_Nm: sum, largest_Nm: largest, turn_J: work };
}

const bar = 1e5;
const degrees = Math.PI / 180;

const setupOf = (p: Params): VaneMotor => ({
  vanes: p.vanes,
  offset_m: p.offset / 1000,
  supply_Pa: air.atmosphere_Pa + p.supply * bar,
  exhaust_Pa: air.atmosphere_Pa,
  closes: p.closes * degrees,
  opens: p.opens * degrees,
  rpm: p.speed,
  port: (p.port * bar) / 1e-6, // bar per (L/s)² to Pa per (m³/s)²
});

function state(p: Params) {
  const setup = setupOf(p);
  // The drawing calls this every frame, so it stays cheap.
  return { setup, point: vaneMotorPoint(setup) };
}

export const vaneAirMotor: Bench = {
  id: "vane-air-motor",
  name: "Sliding-vane air motor",
  family: "Motors and drives",
  question:
    "If the same air pushes on both vanes of a chamber, where does the torque of a vane motor come from?",
  summary:
    "Follow one charge of air from the inlet, through cut-off and expansion, to the exhaust. The leading vane always shows more face than the trailing one while the chamber grows. Then close the inlet earlier and see the air do more work per litre.",
  source: {
    label: "Atlas Copco · Air motor design and working principle",
    url: "https://www.atlascopco.com/en-us/itba/industry-solutions/Airmotors/technicalguide/design-working-principle",
  },
  limits: [
    "The bore size, port angles and adiabatic expansion with γ = 1.4 are assumed. No dimension or performance figure is taken from the cited guide.",
    "Vane friction, leakage past the vanes and the seal line, vane thickness and the air trapped at the seal are left out, so real torque and efficiency are lower.",
    "The only loss that grows with speed is an assumed inlet pressure drop proportional to the square of the filling rate. Real motors also lose torque to vane friction and to ports that cannot empty the chambers in time.",
    "The air is dry and ideal, and it enters every chamber at 20 °C.",
  ],
  controls: [
    {
      title: "Air and shaft",
      items: [
        control("supply", "Supply pressure (gauge)", 6.3, 2, 8, "bar", 0.1),
        control("speed", "Held speed", 2000, 0, 8000, "rpm", 100),
        control("port", "Inlet loss", 1, 0, 3, "bar/(L/s)²", 0.05),
      ],
    },
    {
      title: "Rotor",
      items: [
        control("vanes", "Vanes", 6, 4, 8),
        control("offset", "Rotor offset", 4, 2, 6, "mm", 0.5),
      ],
    },
    {
      title: "Ports",
      items: [
        control("closes", "Inlet cut-off angle", 50, 20, 90, "°", 5),
        control("opens", "Exhaust opening angle", 200, 180, 250, "°", 5),
      ],
    },
  ],
  solve(p) {
    const { setup, point } = state(p);
    const turn = turnOfVanes(setup, point.fill_Pa);
    const stall = vaneMotorPoint({ ...setup, rpm: 0 });
    const mean = Math.abs(turn.mean_Nm);
    return {
      readings: [
        {
          label: "Mean torque",
          value: point.torque_Nm,
          unit: "N·m",
          digits: 2,
        },
        { label: "Shaft power", value: point.shaft_W, unit: "W", digits: 0 },
        {
          label: "Stall torque",
          value: stall.torque_Nm,
          unit: "N·m",
          digits: 2,
        },
        {
          label: "Torque ripple",
          value: mean > 0 ? (100 * (turn.high_Nm - turn.low_Nm)) / mean : 0,
          unit: "% of mean",
          digits: 0,
        },
        {
          label: "Chamber pressure at cut-off",
          value: point.fill_Pa / bar,
          unit: "bar abs",
          digits: 2,
        },
        {
          label: "Chamber pressure at release",
          value: point.release_Pa / bar,
          unit: "bar abs",
          digits: 2,
        },
        {
          label: "Volume at cut-off",
          value: point.cut_m3 * 1e6,
          unit: "cm³",
          digits: 2,
        },
        {
          label: "Volume at release",
          value: point.release_m3 * 1e6,
          unit: "cm³",
          digits: 2,
        },
        { label: "Expansion ratio", value: point.ratio, unit: "", digits: 2 },
        {
          label: "Work per chamber",
          value: point.work_J,
          unit: "J",
          digits: 2,
        },
        {
          label: "Free air used",
          value: point.freeAir_m3_s * 1000,
          unit: "L/s",
          digits: 2,
        },
        {
          label: "Share of ideal expansion work",
          value: point.share * 100,
          unit: "%",
        },
      ],
      warning:
        point.fill_Pa <= setup.exhaust_Pa
          ? "The inlet is choked at this speed. No pressure reaches the chambers."
          : point.release_Pa < setup.exhaust_Pa
            ? "The air expands below exhaust pressure before release, so the end of each stroke is a drag."
            : undefined,
    };
  },
  plots(p) {
    const { setup, point } = state(p);
    const angles = Array.from({ length: 181 }, (_, i) => i * 2);
    const speeds = Array.from({ length: 81 }, (_, i) => i * 100);
    const sweep = speeds.map((x) => ({
      x,
      ...vaneMotorPoint({ ...setup, rpm: x }),
    }));
    return [
      {
        title: "Pressure ahead of a vane over one turn",
        axis: "Vane angle from the seal (°)",
        unit: "bar abs",
        lines: [
          {
            label: "Chamber",
            points: angles.map((x) => ({
              x,
              y:
                chamberPressure(
                  setup,
                  Math.min(x * degrees, 2 * Math.PI * (1 - 1e-12)),
                  point.fill_Pa,
                ) / bar,
            })),
          },
          {
            label: "Supply",
            points: angles.map((x) => ({ x, y: setup.supply_Pa / bar })),
          },
        ],
      },
      {
        title: "Mean torque against speed",
        axis: "Shaft speed (rpm)",
        unit: "N·m",
        lines: [
          {
            label: "Torque",
            points: sweep.map((r) => ({ x: r.x, y: r.torque_Nm })),
          },
        ],
        marker: { x: p.speed, label: "Now" },
      },
      {
        title: "Power against speed",
        axis: "Shaft speed (rpm)",
        unit: "W",
        lines: [
          {
            label: "Shaft",
            points: sweep.map((r) => ({ x: r.x, y: r.shaft_W })),
          },
          {
            label: "Ideal expansion of the air used",
            points: sweep.map((r) => ({ x: r.x, y: r.ideal_W })),
          },
        ],
        marker: { x: p.speed, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const { setup, point } = state(p);
    const scale = 1400; // scene units per metre
    const centre: Vec = [-46, 4]; // rotor centre
    const seal = Math.PI / 2; // the seal line is at the top
    const bore: Vec = [centre[0], centre[1] - setup.offset_m * scale];
    const R = frame.bore_m * scale,
      r = rotor(setup) * scale;
    const step = pitch(setup);
    const turning = p.speed > 0 ? 1 : 0;
    // Trailing vane of the chamber being followed, 0…2π.
    const followed =
      (((1.1 * step + 2 * Math.PI * phase * turning) % (2 * Math.PI)) +
        2 * Math.PI) %
      (2 * Math.PI);
    const tip = (angle: number, extra = 0): Vec =>
      polar(reach(setup, angle) * scale + extra, seal + angle, centre);
    const span = (from: number, to: number): Vec[] => [
      ...Array.from({ length: 13 }, (_, i) =>
        tip(from + ((to - from) * i) / 12),
      ),
      ...arcPoints(centre, r, seal + to, seal + from, 12),
    ];
    const strength = (pressure: number) =>
      Math.max(
        0,
        Math.min(
          1,
          (pressure - setup.exhaust_Pa) /
            Math.max(1, setup.supply_Pa - setup.exhaust_Pa),
        ),
      );
    const shapes: Shape[] = [
      circle(bore, R + 7, { fill: "dark", stroke: "metal", width: 1.2 }),
      circle(bore, R, { fill: "dark", stroke: "metal", width: 0.8 }),
      // Ports cut through the housing.
      polygon(
        [
          ...arcPoints(bore, R + 7, seal + 0.12, seal + setup.closes, 10),
          ...arcPoints(bore, R, seal + setup.closes, seal + 0.12, 10),
        ],
        { fill: "gas", opacity: 0.5 },
      ),
      polygon(
        [
          ...arcPoints(bore, R + 7, seal + setup.opens, seal + 6.16, 10),
          ...arcPoints(bore, R, seal + 6.16, seal + setup.opens, 10),
        ],
        { fill: "cool", opacity: 0.35 },
      ),
    ];
    // Chambers, shaded by gauge pressure.
    for (let i = 0; i < setup.vanes; i++) {
      const from =
        (((followed + i * step) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      const pieces: [number, number, number][] =
        from + step > 2 * Math.PI
          ? [
              [from, 2 * Math.PI, setup.exhaust_Pa],
              [0, from + step - 2 * Math.PI, point.fill_Pa],
            ]
          : [[from, from + step, chamberPressure(setup, from, point.fill_Pa)]];
      for (const [a, b, pressure] of pieces)
        shapes.push(
          polygon(span(a, b), {
            fill: pressure > setup.exhaust_Pa * 1.001 ? "gas" : "cool",
            opacity: 0.12 + 0.7 * strength(pressure),
            stroke: i === 0 ? "accent" : undefined,
            width: 0.9,
          }),
        );
    }
    shapes.push(
      circle(centre, r, { fill: "dark", stroke: "metal", width: 1.1 }),
      circle(centre, r - 2.5, { fill: "metal", opacity: 0.18 }),
    );
    for (let i = 0; i < setup.vanes; i++) {
      const at = followed + i * step;
      shapes.push(
        line([polar(r * 0.55, seal + at, centre), tip(at)], {
          stroke: "accent",
          width: 1.5,
        }),
      );
    }
    shapes.push(circle(centre, 4, { fill: "dark", stroke: "metal" }));
    // The rotor turns anticlockwise in this view.
    if (turning) {
      const sweep = arcPoints(centre, 11, 0.4, 1.7, 10);
      shapes.push(
        line(sweep, { stroke: "muted", width: 1 }),
        arrow(sweep.at(-1)!, polar(11, 2.4, centre), "muted"),
      );
    }
    // Push of the followed air on its two vanes: forwards on the leading
    // one, backwards on the trailing one, each ∝ pressure × exposed face.
    const inside = chamberPressure(
      setup,
      Math.min(followed, 2 * Math.PI - step),
      point.fill_Pa,
    );
    const straddling = followed + step > 2 * Math.PI;
    if (!straddling) {
      const unitPush = Math.max(
        1e-9,
        setup.supply_Pa * leverArea(setup, Math.PI),
      );
      for (const [at, way] of [
        [followed + step, 1],
        [followed, -1],
      ]) {
        const size = (30 * inside * leverArea(setup, at)) / unitPush;
        const foot = polar(
          (r + reach(setup, at) * scale) / 2,
          seal + at,
          centre,
        );
        shapes.push(
          arrow(
            foot,
            polar(way * size, seal + at + Math.PI / 2, foot),
            "force",
          ),
        );
      }
    }
    shapes.push(
      text([-96, 54], "inlet", "gas", 4.5, "start"),
      arrow([-88, 50], polar(R + 3, seal + 0.45, bore), "gas"),
      text([4, 54], "exhaust", "cool", 4.5, "end"),
      arrow(polar(R + 3, seal - 0.55, bore), [-4, 50], "cool"),
      text([centre[0], centre[1] + r + 9], "seal line", "muted", 4),
      text([centre[0], -57], `${p.speed} rpm`, "accent", 5),
    );

    // Pressure against volume for one chamber. The enclosed area is the
    // work it does in a turn.
    const left = 22,
      base = -34,
      wide = 70,
      tall = 62;
    const most = chamberVolume(setup, Math.PI - step / 2);
    const X = (volume: number) => left + (wide * volume) / most;
    const Y = (pressure: number) =>
      base + (tall * pressure) / (air.atmosphere_Pa + 8 * bar);
    const loop: Vec[] = [[X(0), Y(point.fill_Pa)]];
    for (let i = 0; i <= 90; i++) {
      const at = ((2 * Math.PI - step) * i) / 90;
      loop.push([
        X(chamberVolume(setup, at)),
        Y(chamberPressure(setup, at, point.fill_Pa)),
      ]);
    }
    loop.push([X(0), Y(setup.exhaust_Pa)]);
    shapes.push(
      line(
        [
          [left, base + tall + 4],
          [left, base],
          [left + wide + 4, base],
        ],
        { stroke: "muted", width: 0.5 },
      ),
      polygon(loop, { fill: "gas", opacity: 0.25, stroke: "gas", width: 1 }),
      line(
        [
          [left, Y(setup.supply_Pa)],
          [left + wide, Y(setup.supply_Pa)],
        ],
        { stroke: "muted", width: 0.4, dash: true },
      ),
      text(
        [left + wide, Y(setup.supply_Pa) + 2],
        "supply",
        "muted",
        3.8,
        "end",
      ),
      text([left + wide + 4, base - 6], "chamber volume", "muted", 4, "end"),
      text([left, base + tall + 7], "pressure", "muted", 4, "start"),
    );
    if (!straddling)
      shapes.push(
        circle([X(chamberVolume(setup, followed)), Y(inside)], 1.8, {
          fill: "accent",
        }),
      );
    shapes.push(
      text(
        [left + wide + 4, -48],
        straddling
          ? "the followed chamber is crossing the seal"
          : `followed air: ${(inside / bar).toFixed(2)} bar abs`,
        "accent",
        4,
        "end",
      ),
      text(
        [left + wide + 4, -55],
        `${point.work_J.toFixed(2)} J per chamber, ${point.torque_Nm.toFixed(2)} N·m`,
        "gas",
        4,
        "end",
      ),
    );
    return shapes;
  },
  checks(p) {
    const { setup, point } = state(p);
    const turn = turnOfVanes(setup, point.fill_Pa);
    const even = evenPressure(setup, setup.supply_Pa, 0.3);
    const scale = Math.max(1e-9, even.largest_Nm);
    const whole = Math.PI * (frame.bore_m ** 2 - rotor(setup) ** 2);
    let chambers = 0;
    for (let i = 0; i < setup.vanes; i++) {
      const at = 0.2 + i * pitch(setup);
      // The chamber across the seal is counted in its two parts.
      chambers +=
        at + pitch(setup) > 2 * Math.PI
          ? frame.length_m *
            (whole -
              crescent(setup, at) +
              crescent(setup, at + pitch(setup) - 2 * Math.PI))
          : chamberVolume(setup, at);
    }
    const stepped = crescentBySteps(setup, 2.1);
    // Complete expansion with no inlet loss: pick the supply pressure that
    // reaches exhaust pressure exactly at release, for this geometry.
    const matched: VaneMotor = {
      ...setup,
      port: 0,
      supply_Pa: setup.exhaust_Pa * point.ratio ** air.gamma,
    };
    const full = vaneMotorPoint(matched);
    const fullTurn = turnOfVanes(matched, full.fill_Pa);
    const fullWork = (2 * Math.PI * fullTurn.mean_Nm) / matched.vanes;
    const torqueScale = Math.max(1e-9, Math.abs(point.torque_Nm), scale * 1e-3);
    return [
      check(
        "With the same pressure everywhere, the chamber torques sum to zero over a turn.",
        Math.abs(even.sum_Nm) < 1e-9 * scale &&
          Math.abs(even.turn_J) < 1e-9 * scale &&
          even.largest_Nm > 0,
        `At supply pressure in every chamber the largest single chamber torque is ${even.largest_Nm.toFixed(2)} N·m. All ${setup.vanes} together give ${Math.abs(even.sum_Nm).toFixed(6)} N·m, and one chamber followed round a turn does ${Math.abs(even.turn_J).toFixed(6)} J.`,
      ),
      check(
        "Summing pressure difference × exposed vane face × arm over a turn gives the same torque as the p·dV work of the chambers",
        Math.abs(turn.mean_Nm - point.torque_Nm) < 2e-4 * torqueScale,
        `Vane forces average ${turn.mean_Nm.toFixed(4)} N·m. Chamber work ${point.work_J.toFixed(4)} J × ${setup.vanes} / 2π = ${point.torque_Nm.toFixed(4)} N·m.`,
      ),
      check(
        "The chamber volumes from the offset geometry fill the crescent between rotor and bore",
        near(chambers, frame.length_m * whole, 1e-9) &&
          near(stepped, crescent(setup, 2.1), 1e-6),
        `Chambers total ${(chambers * 1e6).toFixed(3)} cm³ and the crescent is ${(frame.length_m * whole * 1e6).toFixed(3)} cm³. Area to 120°: ${(crescent(setup, 2.1) * 1e6).toFixed(3)} mm² closed form, ${(stepped * 1e6).toFixed(3)} mm² by thin wedges.`,
      ),
      check(
        "Air expanded all the way to exhaust pressure delivers its full ideal work",
        near(full.work_J, full.ideal_J, 1e-9) &&
          Math.abs(fullWork - full.ideal_J) <= 2e-4 * full.ideal_J + 1e-9,
        `With this geometry that needs ${(matched.supply_Pa / bar).toFixed(2)} bar abs. Chamber work ${full.work_J.toFixed(4)} J, vane forces ${fullWork.toFixed(4)} J, ideal expansion of the same air ${full.ideal_J.toFixed(4)} J.`,
      ),
      check(
        "The motor never gets more work from its air than an ideal expansion would",
        point.work_J <= point.ideal_J * (1 + 1e-9),
        `${point.work_J.toFixed(3)} J per chamber against ${point.ideal_J.toFixed(3)} J available: ${(100 * point.share).toFixed(1)}%.`,
      ),
    ];
  },
};

export { state as vaneState, pitch as vanePitch, rotor as rotorRadius };
