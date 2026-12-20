import { rad, rpmRad } from "../../common";
import { circle, line, polar, polygon, text, tracers } from "../shapes";
import {
  check,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
  type Vec,
} from "../types";

// Every coefficient here is assumed. The curves have the general shape of
// published rotor-sail measurements but are not taken from any of them.
const rho = 1.225, // kg/m³, air
  knot = 1852 / 3600,
  // Lift: CL = 12·tanh(SR / 3.2). It rises at 3.75 per unit spin ratio and
  // levels off near 12.
  liftCeiling = 12,
  liftKnee = 3.2,
  // Drag: a bare-cylinder 0.6 plus induced drag CL² / (π·AR) with an
  // effective aspect ratio of twice height over diameter (end plate).
  bareDrag = 0.6,
  // Rotor drive: skin friction on the spinning surface, coefficient 0.007,
  // through a 90% efficient motor and drive.
  skinFriction = 0.007,
  driveEfficiency = 0.9;

export type RotorSail = {
  wind_m_s: number; // apparent wind speed
  angle_rad: number; // apparent wind off the bow, from starboard
  spin_rpm: number; // positive counter-clockwise seen from above
  height_m: number;
  diameter_m: number;
  ship_m_s: number;
};

// Assumed lift and drag coefficients against spin ratio (surface speed over
// wind speed). Lift is odd in spin and drag is even.
export function rotorCoefficients(spinRatio: number, aspect: number) {
  const CL = liftCeiling * Math.tanh(spinRatio / liftKnee);
  return { CL, CD: bareDrag + (CL * CL) / (Math.PI * aspect) };
}

// Lift coefficient of a cylinder with circulation in ideal flow, by summing
// surface pressure. With surface speed U the circulation is 2πR·U and the
// tangential speed is 2V·sin θ + U, so Cp = 1 − (2·sin θ + SR)².
// Kutta–Joukowski gives the same thing in closed form: 2π·SR.
export function idealLiftCoefficient(spinRatio: number, steps = 720) {
  let sum = 0;
  for (let k = 0; k < steps; k++) {
    const theta = (2 * Math.PI * (k + 0.5)) / steps;
    const cp = 1 - (2 * Math.sin(theta) + spinRatio) ** 2;
    sum += -cp * Math.sin(theta);
  }
  // CL = ½ ∮ −Cp·sin θ dθ for a reference area of diameter × height.
  return (0.5 * sum * 2 * Math.PI) / steps;
}

export function rotorSail(s: RotorSail) {
  const area = s.height_m * s.diameter_m;
  const surface_m_s = (s.spin_rpm * rpmRad * s.diameter_m) / 2;
  const spinRatio = s.wind_m_s > 1e-9 ? surface_m_s / s.wind_m_s : 0;
  const { CL, CD } = rotorCoefficients(
    spinRatio,
    (2 * s.height_m) / s.diameter_m,
  );
  const q = 0.5 * rho * s.wind_m_s ** 2 * area;
  const lift_N = q * CL, // signed: positive with counter-clockwise spin
    drag_N = q * CD;
  // Ship axes: x ahead, y to port. The wind blows along `along`; lift acts
  // across it, to the right of the wind for counter-clockwise spin.
  const along: Vec = [-Math.cos(s.angle_rad), Math.sin(s.angle_rad)];
  const across: Vec = [along[1], -along[0]];
  const forward_N = lift_N * across[0] + drag_N * along[0],
    side_N = lift_N * across[1] + drag_N * along[1];
  const friction_W =
    skinFriction *
    0.5 *
    rho *
    Math.abs(surface_m_s) ** 3 *
    Math.PI *
    s.diameter_m *
    s.height_m;
  const motor_W = friction_W / driveEfficiency;
  const propulsive_W = forward_N * s.ship_m_s;
  return {
    area,
    surface_m_s,
    spinRatio,
    CL,
    CD,
    lift_N,
    drag_N,
    along,
    across,
    forward_N,
    side_N,
    motor_W,
    propulsive_W,
    net_W: propulsive_W - motor_W,
  };
}

const setupOf = (p: Params): RotorSail => ({
  wind_m_s: p.wind,
  angle_rad: p.angle * rad,
  spin_rpm: p.spin,
  height_m: p.height,
  diameter_m: p.dia,
  ship_m_s: p.ship * knot,
});

const kN = (x: number) => (x / 1000).toFixed(1) + " kN";
const kW = (x: number) => (x / 1000).toFixed(0) + " kW";

export const flettnerRotor: Bench = {
  id: "flettner-rotor",
  name: "Flettner rotor sail",
  family: "Propulsion",
  question:
    "When does a spinning cylinder on deck save more power than its own motor uses?",
  summary:
    "Sweep the apparent wind from the bow to the stern and watch the Magnus force swing with it. Then reverse the spin, and compare the push it gives the ship with the power that keeps it turning.",
  source: {
    label: "Norsepower · Rotor Sail",
    url: "https://www.norsepower.com/product/",
  },
  limits: [
    "The lift, drag and friction coefficients are assumed curves, not Norsepower data. Published values vary with end plates, Reynolds number and aspect ratio.",
    "Apparent wind is a setting. The bench does not derive it from true wind and ship speed, and it ignores the wind gradient with height.",
    "The side force is reported but not charged. On a real ship it causes leeway and rudder drag, which cost some of the gain.",
    "Net power compares thrust power directly with motor input. Propeller and engine efficiencies would change the fuel saving.",
  ],
  controls: [
    {
      title: "Apparent wind",
      items: [
        control("wind", "Wind speed", 12, 0, 30, "m/s", 0.5),
        control("angle", "Angle off the bow", 90, 0, 180, "°", 5),
      ],
    },
    {
      title: "Rotor",
      items: [
        control("spin", "Spin", 150, -250, 250, "rpm", 10),
        control("height", "Height", 30, 18, 35, "m"),
        control("dia", "Diameter", 5, 3, 5, "m", 0.5),
      ],
    },
    {
      title: "Ship",
      items: [control("ship", "Ship speed", 14, 0, 25, "kn")],
    },
  ],
  solve(p) {
    const r = rotorSail(setupOf(p));
    return {
      readings: [
        {
          label: "Net power saved",
          value: r.net_W / 1000,
          unit: "kW",
          digits: 0,
        },
        {
          label: "Force ahead",
          value: r.forward_N / 1000,
          unit: "kN",
          digits: 1,
        },
        {
          label: "Side force to port",
          value: r.side_N / 1000,
          unit: "kN",
          digits: 1,
        },
        {
          label: "Thrust power",
          value: r.propulsive_W / 1000,
          unit: "kW",
          digits: 0,
        },
        {
          label: "Rotor motor input",
          value: r.motor_W / 1000,
          unit: "kW",
          digits: 1,
        },
        { label: "Magnus lift", value: r.lift_N / 1000, unit: "kN", digits: 1 },
        { label: "Drag", value: r.drag_N / 1000, unit: "kN", digits: 1 },
        { label: "Spin ratio", value: r.spinRatio, unit: "", digits: 2 },
        { label: "Lift coefficient", value: r.CL, unit: "", digits: 2 },
        { label: "Drag coefficient", value: r.CD, unit: "", digits: 2 },
        {
          label: "Surface speed",
          value: r.surface_m_s,
          unit: "m/s",
          digits: 1,
        },
      ],
      warning:
        r.net_W < 0 && r.motor_W > 0
          ? r.forward_N <= 0
            ? "The rotor pushes the ship back at this wind angle and spin, and its motor still draws power."
            : "The rotor motor draws more power than the push returns."
          : undefined,
    };
  },
  plots(p) {
    const s = setupOf(p);
    const angles = Array.from({ length: 61 }, (_, i) => i * 3);
    const swept = angles.map((x) => rotorSail({ ...s, angle_rad: x * rad }));
    const ratios = Array.from({ length: 61 }, (_, i) => i / 10);
    const aspect = (2 * p.height) / p.dia;
    const spins = Array.from({ length: 51 }, (_, i) => -250 + i * 10);
    const spun = spins.map((x) => rotorSail({ ...s, spin_rpm: x }));
    return [
      {
        title: "Force against apparent wind angle",
        axis: "Angle off the bow (°)",
        unit: "kN",
        lines: [
          {
            label: "Ahead",
            points: swept.map((r, i) => ({
              x: angles[i],
              y: r.forward_N / 1000,
            })),
          },
          {
            label: "To port",
            points: swept.map((r, i) => ({ x: angles[i], y: r.side_N / 1000 })),
          },
        ],
        marker: { x: p.angle, label: "Now" },
      },
      {
        title: "Power against spin",
        axis: "Spin (rpm)",
        unit: "kW",
        lines: [
          {
            label: "Thrust",
            points: spun.map((r, i) => ({
              x: spins[i],
              y: r.propulsive_W / 1000,
            })),
          },
          {
            label: "Motor",
            points: spun.map((r, i) => ({ x: spins[i], y: r.motor_W / 1000 })),
          },
          {
            label: "Net",
            points: spun.map((r, i) => ({ x: spins[i], y: r.net_W / 1000 })),
          },
        ],
        marker: { x: p.spin, label: "Now" },
      },
      {
        title: "Assumed coefficients",
        axis: "Spin ratio",
        unit: "",
        lines: [
          {
            label: "Lift",
            points: ratios.map((x) => ({
              x,
              y: rotorCoefficients(x, aspect).CL,
            })),
          },
          {
            label: "Drag",
            points: ratios.map((x) => ({
              x,
              y: rotorCoefficients(x, aspect).CD,
            })),
          },
        ],
        marker: {
          x: Math.min(6, Math.abs(rotorSail(s).spinRatio)),
          label: "Now",
        },
      },
    ];
  },
  draw(p, phase) {
    const s = setupOf(p);
    const r = rotorSail(s);
    const mast: Vec = [-8, -4];
    const turns = Math.round(p.spin / 50);
    const spin = 2 * Math.PI * phase * turns;
    const hull: Vec[] = [
      [-78, -18],
      [34, -18],
      [62, -4],
      [34, 10],
      [-78, 10],
    ];
    // Arrow length follows the coefficient: 3.5 scene units per unit of CL
    // or CD. The legend carries the size in kN. Nothing is drawn in still air.
    const perUnit = p.wind > 0 ? 3.5 : 0;
    const from = (v: Vec, length: number): Vec => [
      mast[0] + v[0] * length,
      mast[1] + v[1] * length,
    ];
    const lift = from(r.across, perUnit * r.CL),
      dragTip = from(r.along, perUnit * r.CD);
    const total: Vec = [
      lift[0] + dragTip[0] - mast[0],
      lift[1] + dragTip[1] - mast[1],
    ];
    const shapes: Shape[] = [
      polygon(hull, { fill: "dark", stroke: "metal", opacity: 0.8 }),
      text([50, -14], "bow", "muted", 4),
      text([-74, -24], "starboard side", "muted", 4, "start"),
    ];
    // Wind lanes either side of the rotor.
    const beat = Math.round(p.wind / 4);
    for (const offset of [-44, -22, 22, 44]) {
      const lane: Vec[] = [
        [
          -r.along[0] * 105 + r.across[0] * offset,
          -r.along[1] * 105 + r.across[1] * offset,
        ],
        [
          r.along[0] * 105 + r.across[0] * offset,
          r.along[1] * 105 + r.across[1] * offset,
        ],
      ];
      shapes.push(line(lane, { stroke: "gas", opacity: 0.16 }));
      if (beat > 0) shapes.push(...tracers(lane, 9, phase * beat, "gas", 0.9));
    }
    shapes.push(
      // Rotor seen from above, with marks that turn with it.
      circle(mast, 5, { fill: "metal", stroke: "accent", width: 1.2 }),
      ...[0, 1, 2].map((i) =>
        circle(polar(3.1, spin + (2 * Math.PI * i) / 3, mast), 0.9, {
          fill: "accent",
        }),
      ),
      // Components across and along the wind, then their sum.
      { type: "arrow", from: mast, to: lift, tone: "cool" },
      { type: "arrow", from: mast, to: dragTip, tone: "hot" },
      { type: "arrow", from: mast, to: total, tone: "force" },
      // Legend in fixed places, so nothing collides as the wind swings.
      text(
        [0, 51],
        `${kN(Math.abs(r.forward_N))} ${r.forward_N < 0 ? "astern" : "ahead"}, ${kW(r.net_W)} net after the motor`,
        "force",
        5.2,
      ),
      text([-96, -42], "lift " + kN(Math.abs(r.lift_N)), "cool", 4.5, "start"),
      text([-96, -49], "drag " + kN(r.drag_N), "hot", 4.5, "start"),
      text(
        [-96, -56],
        "sum " + kN(Math.hypot(r.forward_N, r.side_N)),
        "force",
        4.5,
        "start",
      ),
      text(
        [96, -49],
        `wind ${p.wind} m/s, ${p.angle}° off the bow`,
        "gas",
        4.5,
        "end",
      ),
      text(
        [96, -56],
        p.spin === 0
          ? "rotor stopped"
          : `${Math.abs(p.spin)} rpm ${p.spin > 0 ? "counter-clockwise" : "clockwise"}`,
        "accent",
        4.5,
        "end",
      ),
    );
    return shapes;
  },
  checks(p) {
    const s = setupOf(p);
    const r = rotorSail(s);
    // The survey's case at fixed inputs: 12 m/s of wind and 150 rpm, with
    // this bench's wind angle, rotor size and ship speed.
    const fixed = { ...s, wind_m_s: 12, spin_rpm: 150 };
    const one = rotorSail(fixed),
      other = rotorSail({ ...fixed, spin_rpm: -150 });
    const ideal = idealLiftCoefficient(one.spinRatio);
    const ahead = rotorSail({ ...s, angle_rad: 0 }),
      aheadReversed = rotorSail({ ...s, angle_rad: 0, spin_rpm: -s.spin_rpm });
    const calm = rotorSail({ ...fixed, wind_m_s: 0 });
    return [
      check(
        "Reverse spin at fixed wind. The lift component changes sign. Charge the rotor motor’s input against any useful assistance",
        one.lift_N > 0 &&
          near(other.lift_N, -one.lift_N, 1e-12) &&
          near(other.drag_N, one.drag_N, 1e-12) &&
          near(other.motor_W, one.motor_W, 1e-12) &&
          near(
            one.net_W,
            one.forward_N * s.ship_m_s - one.motor_W,
            1e-12,
            1e-6,
          ),
        `At 12 m/s and ±150 rpm the lift is ${kN(one.lift_N)} and ${kN(other.lift_N)} with ${kN(one.drag_N)} of drag both ways. Counter-clockwise, ${kW(one.propulsive_W)} of push less ${kW(one.motor_W)} at the motor leaves ${kW(one.net_W)}; clockwise leaves ${kW(other.net_W)}.`,
      ),
      check(
        "The forces ahead and to the side recombine to the lift and drag",
        near(
          Math.hypot(r.forward_N, r.side_N),
          Math.hypot(r.lift_N, r.drag_N),
          1e-9,
          1e-9,
        ),
        `√(${kN(r.forward_N)}² + ${kN(r.side_N)}²) against √(${kN(r.lift_N)}² + ${kN(r.drag_N)}²).`,
      ),
      check(
        "The assumed lift stays below ideal flow, where summed surface pressure matches Kutta–Joukowski’s 2π × spin ratio",
        near(ideal, 2 * Math.PI * one.spinRatio, 1e-9) && one.CL < ideal,
        `At spin ratio ${one.spinRatio.toFixed(3)} the pressure sum gives ${ideal.toFixed(4)} and 2π × SR gives ${(2 * Math.PI * one.spinRatio).toFixed(4)}. The assumed curve gives ${one.CL.toFixed(3)}.`,
      ),
      check(
        "With the wind dead ahead the rotor only adds drag, whichever way it spins",
        near(ahead.forward_N, -ahead.drag_N, 1e-12, 1e-9) &&
          near(aheadReversed.forward_N, ahead.forward_N, 1e-12, 1e-9),
        `Force ahead ${kN(ahead.forward_N)} at ${p.spin} rpm and ${kN(aheadReversed.forward_N)} at ${-p.spin} rpm, against ${kN(ahead.drag_N)} of drag.`,
      ),
      check(
        "In still air there is no force, yet a spinning rotor still draws power",
        calm.forward_N === 0 && calm.side_N === 0 && calm.motor_W > 0,
        `At 150 rpm with no wind: ${kN(Math.hypot(calm.forward_N, calm.side_N))} and ${kW(calm.motor_W)} at the motor.`,
      ),
    ];
  },
};

export { setupOf as sailSetup };
