import { rpmRad } from "../../common";
import {
  arcPoints,
  arrow,
  circle,
  gear,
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
  type Vec,
} from "../types";

// Two equal involute spur gears. Standard full-depth teeth are assumed:
// a 20° pressure angle and an addendum of one module.
const pressureAngle = (20 * Math.PI) / 180;

export type GearPumpSetup = {
  teeth: number;
  module_m: number;
  face_m: number; // gear width along the shafts
  rpm: number;
  pressure_Pa: number; // outlet minus inlet
  slip: number; // m³/s of leakage per Pa, assumed laminar
  friction_Nm: number; // assumed constant drag opposing rotation
};

export function gearRadii(teeth: number, module_m: number) {
  const pitch = (module_m * teeth) / 2;
  return {
    pitch,
    tip: pitch + module_m,
    base: pitch * Math.cos(pressureAngle),
  };
}

// The contact point seals outlet from inlet. It moves along the line of
// action a distance u = base radius × ψ from the pitch point, where ψ is
// the gear angle within one tooth pitch, wrapped to ±π/teeth. Relief
// grooves are assumed to hand the seal to the next tooth pair every base
// pitch, so no liquid stays trapped in the mesh.
const wrapped = (psi: number, teeth: number) => {
  const pitch = (2 * Math.PI) / teeth;
  return psi - pitch * Math.round(psi / pitch);
};

// Volume moved per radian of shaft angle at mesh angle ψ, in m³/rad.
// Pressure acts on each gear over the radial strip between its contact
// radius ρ and its tip, so the torque per pascal on one gear is
// face × (tip² − ρ²) / 2. This route measures ρ on each gear from the
// coordinates of the contact point.
export function leverVolumePerRad(s: GearPumpSetup, psi: number) {
  const r = gearRadii(s.teeth, s.module_m);
  const u = r.base * wrapped(psi, s.teeth);
  // Pitch point at the origin, gear centres at (0, ±pitch radius). The
  // line of action is inclined at the pressure angle to the x axis.
  const x = u * Math.cos(pressureAngle),
    y = u * Math.sin(pressureAngle);
  const driver = Math.hypot(x, y - r.pitch),
    idler = Math.hypot(x, y + r.pitch);
  return (s.face_m / 2) * (2 * r.tip ** 2 - driver ** 2 - idler ** 2);
}

// The same quantity in closed form: face × (tip² − pitch² − u²).
export function meshVolumePerRad(s: GearPumpSetup, psi: number) {
  const r = gearRadii(s.teeth, s.module_m);
  const u = r.base * wrapped(psi, s.teeth);
  return s.face_m * (r.tip ** 2 - r.pitch ** 2 - u * u);
}

// Mean of the closed form over one tooth pitch, times 2π. In m³ per turn.
export function gearDisplacement(s: GearPumpSetup) {
  const r = gearRadii(s.teeth, s.module_m);
  return (
    2 *
    Math.PI *
    s.face_m *
    (r.tip ** 2 - r.pitch ** 2 - (r.base * Math.PI) ** 2 / (3 * s.teeth ** 2))
  );
}

export function gearPumpPoint(s: GearPumpSetup) {
  const displacement = gearDisplacement(s);
  const omega = s.rpm * rpmRad;
  const ideal = (displacement * s.rpm) / 60; // m³/s
  // Slip runs from outlet to inlet through the clearances whether or not
  // the gears turn. Delivery goes negative when it exceeds the ideal flow.
  const slip = s.slip * s.pressure_Pa;
  const flow = ideal - slip;
  const pressureTorque = (s.pressure_Pa * displacement) / (2 * Math.PI);
  const friction = Math.sign(s.rpm) * s.friction_Nm;
  const torque_Nm = pressureTorque + friction;
  const shaft_W = torque_Nm * omega;
  const hydraulic_W = s.pressure_Pa * flow;
  const r = gearRadii(s.teeth, s.module_m);
  const swing =
    (s.face_m * (r.base * Math.PI) ** 2 * Math.abs(omega)) / s.teeth ** 2;
  return {
    displacement,
    ideal,
    slip,
    flow,
    pressureTorque,
    torque_Nm,
    shaft_W,
    hydraulic_W,
    slip_W: s.pressure_Pa * slip,
    friction_W: friction * omega,
    volumetric: ideal > 0 ? Math.max(0, flow / ideal) : 0,
    mechanical: torque_Nm > 0 ? pressureTorque / torque_Nm : 1,
    efficiency: shaft_W > 0 ? Math.max(0, hydraulic_W / shaft_W) : 0,
    // Peak-to-peak swing of the ideal flow over its mean.
    ripple: ideal !== 0 ? swing / Math.abs(ideal) : 0,
    rippleHz: (s.teeth * Math.abs(s.rpm)) / 60,
  };
}

const bar = 1e5,
  litresPerMinute = 60000; // from m³/s

const setupOf = (p: Params): GearPumpSetup => ({
  teeth: p.teeth,
  module_m: p.module / 1000,
  face_m: p.face / 1000,
  rpm: p.speed,
  pressure_Pa: p.pressure * bar,
  slip: p.slip / 1e6 / 60 / bar,
  friction_Nm: p.friction,
});

// Tooth space between tooth 0 and tooth 1 of a gear drawn by `gear`.
function pocket(at: Vec, root: number, tip: number, teeth: number, a: number) {
  const pitch = (2 * Math.PI) / teeth;
  return [
    polar(root, a + 0.25 * pitch, at),
    ...arcPoints(at, tip, a + 0.12 * pitch, a + 0.88 * pitch, 8),
    polar(root, a + 0.75 * pitch, at),
  ];
}

export const gearPump: Bench = {
  id: "gear-pump",
  name: "External gear pump",
  family: "Pumps",
  question:
    "Which way does the liquid travel through a gear pump, and what does back pressure change?",
  summary:
    "Follow the tagged pocket around the housing while the teeth seal the centre. Then raise the back pressure and watch torque climb while the flow barely moves.",
  source: {
    label: "Viking Pump · How do external gear pumps work?",
    url: "https://www.vikingpump.com/faq/how-do-external-gear-pumps-work",
  },
  limits: [
    "Displacement is the involute geometry of standard full-depth teeth with a 20° pressure angle. Real pump gears are often modified, so check a data sheet before quoting a size.",
    "Slip is an assumed constant leakage per bar. Real slip falls with viscosity and grows with wear and temperature.",
    "Friction is an assumed constant torque. Filling is complete, so cavitation at high speed and trapped liquid in the mesh are left out.",
  ],
  controls: [
    {
      title: "Duty",
      items: [
        control("speed", "Shaft speed", 1500, 0, 3000, "rpm", 10),
        control("pressure", "Back pressure", 100, 0, 250, "bar", 5),
      ],
    },
    {
      title: "Gears",
      items: [
        control("teeth", "Teeth per gear", 12, 8, 20, "", 1),
        control("module", "Module", 3, 2, 6, "mm", 0.5),
        control("face", "Face width", 20, 10, 50, "mm", 1),
      ],
    },
    {
      title: "Losses",
      items: [
        control("slip", "Slip per bar", 10, 0, 40, "mL/min", 1),
        control("friction", "Friction torque", 1, 0, 5, "N·m", 0.1),
      ],
    },
  ],
  solve(p) {
    const r = gearPumpPoint(setupOf(p));
    return {
      readings: [
        {
          label: "Delivery",
          value: r.flow * litresPerMinute,
          unit: "L/min",
          digits: 2,
        },
        {
          label: "Displacement",
          value: r.displacement * 1e6,
          unit: "cm³/rev",
          digits: 2,
        },
        {
          label: "Displaced flow",
          value: r.ideal * litresPerMinute,
          unit: "L/min",
          digits: 2,
        },
        {
          label: "Slip back to the inlet",
          value: r.slip * litresPerMinute,
          unit: "L/min",
          digits: 2,
        },
        { label: "Shaft torque", value: r.torque_Nm, unit: "N·m", digits: 2 },
        { label: "Shaft power", value: r.shaft_W, unit: "W", digits: 0 },
        {
          label: "Power in the liquid",
          value: r.hydraulic_W,
          unit: "W",
          digits: 0,
        },
        {
          label: "Volumetric efficiency",
          value: r.volumetric * 100,
          unit: "%",
          digits: 1,
        },
        {
          label: "Overall efficiency",
          value: r.efficiency * 100,
          unit: "%",
          digits: 1,
        },
        {
          label: "Flow ripple, peak to peak",
          value: r.ripple * 100,
          unit: "%",
          digits: 1,
        },
        { label: "Ripple frequency", value: r.rippleHz, unit: "Hz", digits: 0 },
      ],
      warning:
        r.flow < 0
          ? "Slip exceeds the displaced flow. Liquid runs backwards through the clearances."
          : p.speed === 0
            ? "Shaft at rest. Nothing is delivered."
            : undefined,
    };
  },
  plots(p) {
    const setup = setupOf(p);
    const speeds = Array.from({ length: 61 }, (_, i) => i * 50);
    const pressures = Array.from({ length: 51 }, (_, i) => i * 5);
    const angles = Array.from({ length: 181 }, (_, i) => i * 0.5);
    const now = gearPumpPoint(setup);
    return [
      {
        title: "Flow against speed",
        axis: "Shaft speed (rpm)",
        unit: "L/min",
        lines: [
          {
            label: "Displaced",
            points: speeds.map((x) => ({
              x,
              y: gearPumpPoint({ ...setup, rpm: x }).ideal * litresPerMinute,
            })),
          },
          {
            label: "Delivered",
            points: speeds.map((x) => ({
              x,
              y: gearPumpPoint({ ...setup, rpm: x }).flow * litresPerMinute,
            })),
          },
        ],
        marker: { x: p.speed, label: "Now" },
      },
      {
        title: "Shaft torque against back pressure",
        axis: "Back pressure (bar)",
        unit: "N·m",
        lines: [
          {
            label: "Shaft",
            points: pressures.map((x) => ({
              x,
              y: gearPumpPoint({ ...setup, pressure_Pa: x * bar }).torque_Nm,
            })),
          },
          {
            label: "Pressure only",
            points: pressures.map((x) => ({
              x,
              y: gearPumpPoint({ ...setup, pressure_Pa: x * bar })
                .pressureTorque,
            })),
          },
        ],
        marker: { x: p.pressure, label: "Now" },
      },
      {
        title: "Displaced flow as the teeth mesh",
        axis: "Gear angle (°)",
        unit: "L/min",
        lines: [
          {
            label: "Instantaneous",
            points: angles.map((x) => ({
              x,
              y:
                meshVolumePerRad(setup, (x * Math.PI) / 180) *
                p.speed *
                rpmRad *
                litresPerMinute,
            })),
          },
          {
            label: "Mean",
            points: angles.map((x) => ({
              x,
              y: now.ideal * litresPerMinute,
            })),
          },
        ],
      },
    ];
  },
  draw(p, phase) {
    const r = gearPumpPoint(setupOf(p));
    const z = p.teeth;
    // Drawn size grows gently with the real pitch diameter.
    const pitchR = 17 + 6 * Math.sqrt((p.module * z - 16) / 104);
    const m = (2 * pitchR) / z;
    const tip = pitchR + m,
      root = pitchR - 1.25 * m;
    const upper: Vec = [0, pitchR],
      lower: Vec = [0, -pitchR];
    const tooth = (2 * Math.PI) / z;
    const turns = p.speed > 0 ? Math.max(1, Math.round(p.speed / 750)) : 0;
    // The driver turns clockwise, so its outside teeth move left to right.
    // The tagged pocket starts on the housing side, up and to the left.
    const turned = 2 * Math.PI * phase * turns;
    const start = 0.75 * Math.PI - tooth / 2;
    const driver = start - turned;
    const idler = -driver + tooth / 2;
    const wall = tip + 0.5;
    const shapes: Shape[] = [
      // Ports and housing.
      rect(-100, -8, 200, 16, { fill: "dark" }),
      circle(upper, wall + 5, { fill: "dark" }),
      circle(lower, wall + 5, { fill: "dark" }),
      rect(-100, -6, 100, 12, { fill: "fluid", opacity: 0.3 }),
      rect(0, -6, 100, 12, { fill: "fluid", opacity: 0.6 }),
      circle(upper, wall, { fill: "fluid", opacity: 0.45 }),
      circle(lower, wall, { fill: "fluid", opacity: 0.45 }),
      circle(upper, wall, { stroke: "metal", width: 0.8 }),
      circle(lower, wall, { stroke: "metal", width: 0.8 }),
    ];
    // Where the tagged tooth space is: 0 at the outlet, 0.5 at the inlet.
    const centre = driver + tooth / 2;
    const since = (((-centre / (2 * Math.PI)) % 1) + 1) % 1;
    shapes.push(
      gear(upper, root, tip, z, driver, { fill: "metal" }),
      gear(lower, root, tip, z, idler, { fill: "metal" }),
    );
    if (since >= 0.5)
      shapes.push(
        polygon(pocket(upper, root, tip, z, driver), {
          fill: "accent",
          opacity: Math.min(1, (since - 0.5) / 0.04),
        }),
      );
    else {
      // Squeezed out at the mesh, the tagged liquid leaves by the outlet.
      // The tint is gone before the pocket reaches the mesh.
      if (since < 0.15)
        shapes.push(
          polygon(pocket(upper, root, tip, z, driver), {
            fill: "accent",
            opacity: 1 - since / 0.15,
          }),
        );
      shapes.push(
        circle([tip + 6 + since * 2 * (88 - tip), 0], 3, {
          fill: "accent",
          opacity: 1 - 2 * since,
        }),
      );
    }
    if (since >= 0.3 && since < 0.5)
      // The next tagged parcel arrives at the inlet.
      shapes.push(
        circle([-96 + ((since - 0.3) / 0.2) * (90 - tip), 2], 3, {
          fill: "accent",
          opacity: (since - 0.3) / 0.2,
        }),
      );
    shapes.push(
      circle(upper, root * 0.3, { fill: "dark", stroke: "accent" }),
      circle(lower, root * 0.3, { fill: "dark" }),
      line([upper, polar(root * 0.3, driver, upper)], { stroke: "accent" }),
    );
    const moving = r.flow * litresPerMinute;
    if (moving > 0) {
      const rate = Math.max(1, Math.round(moving / 8));
      shapes.push(
        ...tracers(
          [
            [-98, -3],
            [-tip - 4, -3],
          ],
          4,
          phase * rate,
          "fluid",
          1.1,
        ),
        ...tracers(
          [
            [tip + 4, -3],
            [98, -3],
          ],
          4,
          phase * rate,
          "fluid",
          1.1,
        ),
      );
    }
    if (r.slip > 0)
      // Slip returns along the casing wall and the gear faces.
      shapes.push(
        line(arcPoints(lower, wall + 2.2, -0.45, -Math.PI + 0.6, 20), {
          stroke: "hot",
          dash: true,
          width: 0.9,
        }),
        arrow(
          polar(wall + 2.2, -Math.PI + 0.6, lower),
          polar(wall + 2.2, -Math.PI + 0.35, lower),
          "hot",
        ),
        text(
          [wall + 9, -pitchR - 22],
          "slip " + (r.slip * litresPerMinute).toFixed(2) + " L/min",
          "hot",
          4.5,
          "start",
        ),
      );
    shapes.push(
      arrow([-94, 13], [-76, 13], "fluid"),
      text([-85, 17], "inlet", "muted", 5),
      arrow([76, 13], [94, 13], "fluid"),
      text([85, 17], p.pressure.toFixed(0) + " bar", "muted", 5),
      text([85, -16], "outlet", "muted", 5),
      text(
        [wall + 9, pitchR + 14],
        "driver · " + p.speed.toFixed(0) + " rpm",
        "accent",
        5,
        "start",
      ),
      text([wall + 9, -pitchR - 14], "idler", "muted", 5, "start"),
      line(
        [
          [-wall - 9, -pitchR - 6],
          [-m, -1],
        ],
        { stroke: "muted", dash: true, width: 0.5 },
      ),
      text(
        [-wall - 10, -pitchR - 8],
        "teeth seal the centre",
        "muted",
        4.5,
        "end",
      ),
      rect(-97, -51.5, 4, 4, { fill: "accent" }),
      text([-91, -51], "one tagged pocket", "accent", 4.5, "start"),
      text([-97, 50], moving.toFixed(2) + " L/min", "fluid", 6, "start"),
      text([-97, 42], r.torque_Nm.toFixed(1) + " N·m", "force", 6, "start"),
    );
    return shapes;
  },
  checks(p) {
    const setup = setupOf(p);
    const point = gearPumpPoint(setup);
    // The survey's check, at fixed duty with this geometry and no slip.
    const tight = { ...setup, slip: 0, pressure_Pa: 50 * bar },
      slow = gearPumpPoint({ ...tight, rpm: 750 }),
      fast = gearPumpPoint({ ...tight, rpm: 1500 }),
      loaded = gearPumpPoint({ ...tight, rpm: 1500, pressure_Pa: 100 * bar });
    // Mesh-averaged flow by the midpoint rule over one tooth pitch.
    const n = 400,
      tooth = (2 * Math.PI) / setup.teeth;
    let sum = 0,
      worst = 0;
    for (let i = 0; i < n; i++) {
      const psi = -tooth / 2 + ((i + 0.5) * tooth) / n;
      const closed = meshVolumePerRad(setup, psi);
      sum += closed;
      worst = Math.max(
        worst,
        Math.abs(leverVolumePerRad(setup, psi) - closed) / closed,
      );
    }
    const integrated = (2 * Math.PI * sum) / n;
    const losses = point.hydraulic_W + point.slip_W + point.friction_W;
    const duty = gearPumpPoint({ ...setup, rpm: 1500, pressure_Pa: 50 * bar });
    return [
      check(
        "With complete filling and no leakage, doubling rpm doubles flow. Increasing back pressure at fixed rpm raises shaft torque.",
        near(fast.flow, 2 * slow.flow, 1e-12) &&
          loaded.torque_Nm > fast.torque_Nm &&
          near(loaded.flow, fast.flow, 1e-12),
        `${(slow.flow * litresPerMinute).toFixed(2)} L/min at 750 rpm and ${(fast.flow * litresPerMinute).toFixed(2)} L/min at 1,500 rpm. Torque rises from ${fast.torque_Nm.toFixed(2)} N·m at 50 bar to ${loaded.torque_Nm.toFixed(2)} N·m at 100 bar.`,
      ),
      check(
        "Lever arms measured to the contact point on both gears match the closed form",
        worst < 1e-9,
        `Across one tooth pitch the two routes to volume per radian differ by at most ${worst.toExponential(1)} of the value.`,
      ),
      check(
        "Flow integrated over one tooth pitch equals the displacement",
        near(integrated, point.displacement, 1e-5),
        `Integral ${(integrated * 1e6).toFixed(4)} cm³/rev against closed form ${(point.displacement * 1e6).toFixed(4)} cm³/rev.`,
      ),
      check(
        "Shaft power splits into liquid power, slip loss and friction",
        near(point.shaft_W, losses, 1e-9, 1e-6),
        `${point.shaft_W.toFixed(1)} W = ${point.hydraulic_W.toFixed(1)} + ${point.slip_W.toFixed(1)} + ${point.friction_W.toFixed(1)} W.`,
      ),
      check(
        "At 1,500 rpm and 50 bar, volumetric times mechanical efficiency equals liquid power over shaft power",
        near(
          duty.volumetric * duty.mechanical,
          duty.hydraulic_W / duty.shaft_W,
          1e-12,
        ),
        `${(100 * duty.volumetric).toFixed(2)}% × ${(100 * duty.mechanical).toFixed(2)}% against ${duty.hydraulic_W.toFixed(0)} W over ${duty.shaft_W.toFixed(0)} W, which is ${(100 * duty.efficiency).toFixed(2)}%.`,
      ),
    ];
  },
};

export { setupOf as gearSetup };
