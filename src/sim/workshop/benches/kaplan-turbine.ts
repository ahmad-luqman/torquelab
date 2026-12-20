import { rad, rpmRad } from "../../common";
import { arrow, line, polygon, rect, text, tracers } from "../shapes";
import {
  check,
  choice,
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

// An assumed axial runner, not a surveyed machine: 3 m tip diameter with a
// 1.2 m hub. The triangles are drawn at the mean radius only.
export const kaplanRunner = {
  tip_m: 1.5,
  hub_m: 0.6,
  // Fraction of the axial kinetic energy the draft tube recovers. Assumed.
  draftRecovery: 0.85,
};
const area = Math.PI * (kaplanRunner.tip_m ** 2 - kaplanRunner.hub_m ** 2),
  meanRadius = (kaplanRunner.tip_m + kaplanRunner.hub_m) / 2;

export type KaplanSetup = {
  head_m: number; // net head across the turbine
  flow_m3s: number; // the flow the gates are asked to pass
  rpm: number;
  blade_deg: number; // runner blade outlet angle from the tangent
  camber_deg: number; // inlet blade angle minus outlet blade angle
  profile: number; // loss coefficient on the outlet relative velocity head
};

// Mean-radius triangles for an axial runner at a set flow and head. The
// guide vanes supply whatever inlet whirl balances the head:
//   gH = u·(Vw₁ − Vw₂) + shock + outlet whirl + blade friction + draft tube
// Whirl is positive in the direction of rotation. The loss terms, and so
// the shape of every efficiency curve here, are assumptions of this model.
export function kaplanPoint(s: KaplanSetup) {
  const omega = s.rpm * rpmRad;
  const u = omega * meanRadius;
  const axial = s.flow_m3s / area;
  const mass = rho * s.flow_m3s;
  const outlet = s.blade_deg * rad,
    inlet = (s.blade_deg + s.camber_deg) * rad;
  // The water leaves along the blade, backwards relative to the runner.
  const whirl2 = u - axial / Math.tan(outlet);
  const relative2 = axial / Math.sin(outlet);
  const swirl = whirl2 ** 2 / 2;
  const profile = (s.profile * relative2 ** 2) / 2;
  const draft = ((1 - kaplanRunner.draftRecovery) * axial ** 2) / 2;
  // Inlet whirl that would meet the blade nose without shock.
  const smooth = u - axial / Math.tan(inlet);
  // Whirl mismatch at the nose is lost: shock = (smooth − Vw₁)²/2. The head
  // balance is then a quadratic in Vw₁ with this discriminant.
  const available = g * s.head_m - profile - draft;
  const discriminant =
    u * u - 2 * u * smooth + 2 * (available + u * whirl2 - swirl);
  const attainable = discriminant >= 0 && s.flow_m3s > 0;
  const whirl1 = smooth - u + Math.sqrt(Math.max(0, discriminant));
  const shock = (smooth - whirl1) ** 2 / 2;
  const euler = u * (whirl1 - whirl2);
  const absolute1 = Math.hypot(whirl1, axial),
    absolute2 = Math.hypot(whirl2, axial);
  const relative1 = Math.hypot(u - whirl1, axial);
  const input_W = rho * g * s.flow_m3s * s.head_m;
  const live = attainable ? 1 : 0;
  const torque_Nm = attainable ? mass * meanRadius * (whirl1 - whirl2) : 0;
  return {
    attainable,
    u,
    axial,
    mass,
    whirl1,
    whirl2,
    smooth,
    relative1,
    relative2,
    euler,
    // Euler's equation in speeds alone. The blade speed is the same at
    // inlet and outlet, so only the absolute and relative terms remain.
    eulerFromSpeeds:
      (absolute1 ** 2 - absolute2 ** 2 - (relative1 ** 2 - relative2 ** 2)) / 2,
    // Guide-vane angle from the tangent, taken at the runner's mean radius.
    gate_deg: Math.atan2(axial, whirl1) / rad,
    torque_Nm,
    input_W,
    shaft_W: torque_Nm * omega,
    shock_W: live * mass * shock,
    swirl_W: live * mass * swirl,
    profile_W: live * mass * profile,
    draft_W: live * mass * draft,
    efficiency: attainable && input_W > 0 ? (torque_Nm * omega) / input_W : 0,
  };
}

// The blade angle that leaves no outlet whirl: tan β = axial speed / blade speed.
export const zeroWhirlAngle_deg = (s: KaplanSetup) =>
  Math.atan2(s.flow_m3s / area, s.rpm * rpmRad * meanRadius) / rad;

// "On cam": the governor sets the blade angle that gives the best
// efficiency at each flow. Scan, then refine by golden section.
export function camAngle_deg(s: KaplanSetup) {
  const eta = (blade_deg: number) =>
    kaplanPoint({ ...s, blade_deg }).efficiency;
  let best = 3;
  for (let angle = 3; angle <= 60; angle += 0.5)
    if (eta(angle) > eta(best)) best = angle;
  let low = Math.max(3, best - 0.5),
    high = Math.min(60, best + 0.5);
  const ratio = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 40; i++) {
    const a = high - ratio * (high - low),
      b = low + ratio * (high - low);
    if (eta(a) > eta(b)) high = b;
    else low = a;
  }
  return (low + high) / 2;
}

const setupOf = (p: Params): KaplanSetup => ({
  head_m: p.head,
  flow_m3s: p.flow,
  rpm: p.speed,
  blade_deg: p.blade,
  camber_deg: p.camber,
  profile: p.profile,
});

function state(p: Params) {
  const fixedSetup = setupOf(p);
  const cam_deg = camAngle_deg(fixedSetup);
  const fixed = kaplanPoint(fixedSetup),
    cam = kaplanPoint({ ...fixedSetup, blade_deg: cam_deg });
  const onCam = p.runner === 1;
  return {
    fixedSetup,
    fixed,
    cam,
    cam_deg,
    onCam,
    now: onCam ? cam : fixed,
    blade_deg: onCam ? cam_deg : p.blade,
  };
}

const flows = Array.from({ length: 41 }, (_, i) => 10 + 1.5 * i);

export const kaplanTurbine: Bench = {
  id: "kaplan-turbine",
  name: "Kaplan turbine",
  family: "Turbines and compressors",
  question:
    "Why does a turbine that can turn its runner blades stay efficient across a range of flows where a fixed propeller cannot?",
  summary:
    "Change the flow with the blades fixed and watch whirl pile up behind the runner. Then put the runner on cam, so the blade angle follows the gates, and compare the two efficiency curves.",
  source: {
    label: "US DOE · Types of hydropower turbines",
    url: "https://www.energy.gov/cmei/water/types-hydropower-turbines",
  },
  limits: [
    "The shape of both efficiency curves is a model assumption. It comes from four assumed losses: inlet whirl mismatch lost as shock, outlet whirl lost entirely, blade friction on the outlet relative velocity head, and a draft tube that recovers 85% of the axial kinetic energy. No measured hill chart is behind them.",
    "One streamline at the mean radius of an assumed 3 m runner with a 1.2 m hub. Real blades are twisted from hub to tip, and the guide-vane angle is quoted at the runner radius without the turn from radial to axial flow.",
    "The gates are assumed able to supply whatever whirl the head balance needs. Cavitation, tip leakage and the cam’s dependence on head are left out.",
  ],
  controls: [
    {
      title: "Operating point",
      items: [
        control("head", "Net head", 15, 5, 40, "m", 1),
        control("flow", "Flow", 40, 10, 70, "m³/s", 1),
        control("speed", "Runner speed", 200, 60, 300, "rpm", 5),
      ],
    },
    {
      title: "Runner",
      items: [
        choice("runner", "Blades", ["Fixed (propeller)", "On cam (Kaplan)"]),
        control("blade", "Fixed blade angle", 17, 8, 35, "°", 0.5),
        control("camber", "Blade camber", 6, 0, 15, "°", 0.5),
      ],
    },
    {
      title: "Assumed losses",
      items: [
        control(
          "profile",
          "Blade friction coefficient",
          0.04,
          0,
          0.1,
          "",
          0.005,
        ),
      ],
    },
  ],
  solve(p) {
    const { fixed, cam, cam_deg, now, blade_deg, onCam } = state(p);
    return {
      readings: [
        {
          label: "Hydraulic efficiency",
          value: now.efficiency * 100,
          unit: "%",
          digits: 1,
        },
        {
          label: "Fixed blades at this flow",
          value: fixed.efficiency * 100,
          unit: "%",
          digits: 1,
        },
        {
          label: "On cam at this flow",
          value: cam.efficiency * 100,
          unit: "%",
          digits: 1,
        },
        {
          label: "Shaft power",
          value: now.shaft_W / 1000,
          unit: "kW",
          digits: 0,
        },
        { label: "Blade angle in use", value: blade_deg, unit: "°", digits: 1 },
        {
          label: "Blade angle the cam calls for",
          value: cam_deg,
          unit: "°",
          digits: 1,
        },
        {
          label: "Guide-vane angle",
          value: now.gate_deg,
          unit: "°",
          digits: 1,
        },
        { label: "Outlet whirl", value: now.whirl2, unit: "m/s", digits: 2 },
        { label: "Inlet whirl", value: now.whirl1, unit: "m/s", digits: 2 },
        { label: "Blade speed", value: now.u, unit: "m/s", digits: 2 },
        { label: "Axial speed", value: now.axial, unit: "m/s", digits: 2 },
        {
          label: "Lost as outlet whirl",
          value: now.swirl_W / 1000,
          unit: "kW",
          digits: 1,
        },
        {
          label: "Lost to inlet shock",
          value: now.shock_W / 1000,
          unit: "kW",
          digits: 1,
        },
        {
          label: "Lost to blade friction and draft tube",
          value: (now.profile_W + now.draft_W) / 1000,
          unit: "kW",
          digits: 1,
        },
      ],
      warning: !now.attainable
        ? "This flow cannot pass at this head with the blades at this angle. The losses alone exceed the head."
        : now.shaft_W < 0
          ? "The runner is being driven. The water takes power from the shaft."
          : !onCam && Math.abs(now.whirl2) > 0.25 * now.u
            ? "Off design. The fixed blades leave strong whirl in the draft tube."
            : undefined,
    };
  },
  plots(p) {
    const setup = setupOf(p);
    const sweep = flows.map((x) => {
      const at = { ...setup, flow_m3s: x };
      const cam_deg = camAngle_deg(at);
      return {
        x,
        cam_deg,
        fixed: kaplanPoint(at),
        cam: kaplanPoint({ ...at, blade_deg: cam_deg }),
      };
    });
    const percent = (v: number) => Math.max(0, v * 100);
    const floor = (w: number) => Math.max(w, 0) / 1000;
    return [
      {
        title: "Efficiency against flow (assumed loss model)",
        axis: "Flow (m³/s)",
        unit: "%",
        lines: [
          {
            label: "Fixed blades",
            points: sweep.map((r) => ({
              x: r.x,
              y: percent(r.fixed.efficiency),
            })),
          },
          {
            label: "On cam",
            points: sweep.map((r) => ({
              x: r.x,
              y: percent(r.cam.efficiency),
            })),
          },
        ],
        marker: { x: p.flow, label: "Now" },
      },
      {
        title: "Angles the cam sets",
        axis: "Flow (m³/s)",
        unit: "°",
        lines: [
          {
            label: "Blade",
            points: sweep.map((r) => ({ x: r.x, y: r.cam_deg })),
          },
          {
            label: "Guide vanes",
            points: sweep.map((r) => ({ x: r.x, y: r.cam.gate_deg })),
          },
          {
            label: "Fixed",
            points: sweep.map((r) => ({ x: r.x, y: p.blade })),
          },
        ],
        marker: { x: p.flow, label: "Now" },
      },
      {
        title: "Shaft power against flow",
        axis: "Flow (m³/s)",
        unit: "kW",
        lines: [
          {
            label: "Fixed blades",
            points: sweep.map((r) => ({ x: r.x, y: floor(r.fixed.shaft_W) })),
          },
          {
            label: "On cam",
            points: sweep.map((r) => ({ x: r.x, y: floor(r.cam.shaft_W) })),
          },
        ],
        marker: { x: p.flow, label: "Now" },
      },
    ];
  },
  draw(p, phase) {
    const { fixed, cam, now, blade_deg, onCam } = state(p);
    const shapes: Shape[] = [];

    // Left: the machine in section. Water enters from the sides through the
    // gates, turns down through the runner and leaves by the draft tube.
    const axis = -72;
    const lift = 2 + 7 * Math.sin(blade_deg * rad); // steeper blades look taller
    const wall = (side: number): Vec[] => [
      [axis + side * 26, 26],
      [axis + side * 21, 24],
      [axis + side * 19, 18],
      [axis + side * 19, -8],
      [axis + side * 26, -52],
    ];
    const path = (side: number): Vec[] => [
      [axis + side * 26, 33],
      [axis + side * 17, 32],
      [axis + side * 13, 22],
      [axis + side * 13, -10],
      [axis + side * 17, -52],
    ];
    for (const side of [-1, 1])
      shapes.push(
        line(wall(side), { stroke: "metal", width: 1.4 }),
        line(
          [
            [axis + side * 26, 40],
            [axis + side * 2, 40],
          ],
          { stroke: "metal", width: 1.4 },
        ),
        // Guide vane, seen edge on.
        rect(axis + side * 22.5 - 1, 27, 2, 12, { fill: "metal" }),
        polygon(
          [
            [axis + side * 6, 6 + lift / 2],
            [axis + side * 18, 6 + lift / 2 - 1],
            [axis + side * 18, 6 - lift / 2 - 1],
            [axis + side * 6, 6 - lift / 2],
          ],
          { fill: "accent" },
        ),
      );
    if (now.attainable)
      for (const side of [-1, 1])
        shapes.push(
          ...tracers(
            path(side),
            5,
            phase * Math.max(1, Math.round(p.flow / 15)),
            "fluid",
            1.1,
          ),
        );
    shapes.push(
      rect(axis - 2, 16, 4, 40, { fill: "metal" }),
      polygon(
        [
          [axis - 6, 18],
          [axis + 6, 18],
          [axis + 6, -4],
          [axis, -16],
          [axis - 6, -4],
        ],
        { fill: "dark", stroke: "metal" },
      ),
      // Where the unrolled view on the right is cut.
      line(
        [
          [axis - 13, 20],
          [axis - 13, -8],
        ],
        { stroke: "muted", dash: true },
      ),
      text([axis, -58], p.speed.toFixed(0) + " rpm", "accent", 4.5),
    );

    // Middle: guide vanes and runner blades unrolled at the mean radius.
    // Whirl and blade motion run to the right, the through-flow downwards.
    const left = -36,
      right = 40;
    const fade = (x: number) =>
      Math.max(0, Math.min(1, (x - left) / 8, (right - x) / 8));
    const gate = Math.max(8, Math.min(now.gate_deg, 172)) * rad;
    for (let x = left + 6; x < right - 8; x += 11)
      shapes.push(
        line(
          [
            [x, 46],
            [x + 11 * Math.cos(gate), 46 - 11 * Math.sin(gate)],
          ],
          { stroke: "metal", width: 1.8 },
        ),
      );
    const pitch = 18,
      chord = 15;
    const outlet = blade_deg * rad,
      inlet = (blade_deg + p.camber) * rad;
    const travel = phase * Math.round(p.speed / 60) * pitch;
    for (let i = -1; i < 5; i++) {
      const nose = left + 12 + i * pitch + (travel % pitch);
      const mid: Vec = [
        nose - (chord / 2) * Math.cos(inlet),
        16 - (chord / 2) * Math.sin(inlet),
      ];
      const tail: Vec = [
        mid[0] - (chord / 2) * Math.cos(outlet),
        mid[1] - (chord / 2) * Math.sin(outlet),
      ];
      const visible = Math.min(fade(nose), fade(tail[0]));
      if (visible > 0)
        shapes.push(
          line([[nose, 16], mid, tail], {
            stroke: "accent",
            width: 2,
            opacity: visible,
          }),
        );
    }
    // Absolute path of the water: straight in, turned by the gates, then
    // carrying whatever whirl the runner leaves.
    const drift = (whirl: number) =>
      Math.max(-1.2, Math.min(whirl / (now.axial || 1), 1.2));
    if (now.attainable)
      for (const x of [left + 14, left + 34, left + 54]) {
        const turned = x + 28 * drift(now.whirl1);
        const route = [
          [x, 54],
          [x, 46],
          [turned, 18],
          [turned + 34 * drift(now.whirl2), -16],
        ].map(([a, b]): Vec => [Math.max(left, Math.min(a, right)), b]);
        shapes.push(
          line(route, { stroke: "fluid", width: 1.4, opacity: 0.25 }),
          ...tracers(
            route,
            5,
            phase * Math.max(1, Math.round(p.flow / 15)),
            "fluid",
            1,
          ),
        );
      }
    shapes.push(
      text([2, 56], "guide vanes " + now.gate_deg.toFixed(0) + "°", "metal", 4),
      text(
        [2, -24],
        "blades " +
          blade_deg.toFixed(1) +
          "° · " +
          (onCam ? "on cam" : "fixed") +
          " →",
        "accent",
        4.5,
      ),
    );

    // Right: velocity triangles on a common scale.
    const scale =
      44 /
      Math.max(
        now.u,
        Math.abs(now.whirl1),
        Math.abs(now.whirl2),
        now.axial * 2.4,
        1e-9,
      );
    const triangle = (at: Vec, name: string, whirl: number) => {
      const tipU: Vec = [at[0] + now.u * scale, at[1]];
      const tipV: Vec = [at[0] + whirl * scale, at[1] - now.axial * scale];
      return [
        text([at[0], at[1] + 4], name, "muted", 4, "start"),
        arrow(at, tipU, "accent"),
        arrow(at, tipV, "fluid"),
        arrow(tipU, tipV, "force"),
      ];
    };
    shapes.push(
      ...triangle([50, 40], "runner inlet", now.whirl1),
      ...triangle([50, 6], "runner outlet", now.whirl2),
      text(
        [98, -24],
        "outlet whirl " +
          (Math.abs(now.whirl2) < 0.05 ? 0 : now.whirl2).toFixed(1) +
          " m/s",
        "fluid",
        4,
        "end",
      ),
    );
    // Both machines at this flow.
    const bar = (y: number, name: string, eta: number, tone: Tone) => [
      text(
        [6, y - 1.4],
        name + " " + (eta * 100).toFixed(1) + " %",
        tone,
        4,
        "end",
      ),
      rect(8, y - 2, Math.max(0.3, 88 * Math.max(0, Math.min(eta, 1))), 4, {
        fill: tone,
        opacity: 0.85,
      }),
    ];
    shapes.push(
      ...bar(-38, "fixed blades", fixed.efficiency, onCam ? "muted" : "accent"),
      ...bar(-47, "on cam", cam.efficiency, onCam ? "accent" : "muted"),
    );
    return shapes;
  },
  checks(p) {
    const { fixedSetup, now, cam, cam_deg } = state(p);
    // A propeller built with the angle the cam picks here, then run at
    // other flows with its blades fixed.
    const built = { ...fixedSetup, blade_deg: cam_deg };
    const compare = [0.6, 0.8, 1.25, 1.5].map((factor) => {
      const at = { ...fixedSetup, flow_m3s: fixedSetup.flow_m3s * factor };
      return {
        factor,
        fixed: kaplanPoint({ ...at, blade_deg: cam_deg }).efficiency,
        cam: kaplanPoint({ ...at, blade_deg: camAngle_deg(at) }).efficiency,
      };
    });
    const ledger =
      now.shaft_W + now.shock_W + now.swirl_W + now.profile_W + now.draft_W;
    const clean_deg = zeroWhirlAngle_deg(fixedSetup);
    const clean = kaplanPoint({ ...fixedSetup, blade_deg: clean_deg });
    const steeper = kaplanPoint({ ...fixedSetup, blade_deg: clean_deg * 1.2 }),
      flatter = kaplanPoint({ ...fixedSetup, blade_deg: clean_deg * 0.8 });
    const kW = (w: number) => (w / 1000).toFixed(1);
    const pct = (v: number) => (v * 100).toFixed(1);
    return [
      check(
        "A propeller with its blades fixed at the cam’s angle for this flow matches the on-cam runner here and falls behind it at other flows",
        near(kaplanPoint(built).efficiency, cam.efficiency, 1e-12) &&
          compare.every((c) => c.fixed <= c.cam + 1e-9) &&
          (!cam.attainable || compare.some((c) => c.fixed < c.cam - 1e-6)),
        `At ${cam_deg.toFixed(1)}° both give ${pct(cam.efficiency)} %. Fixed against on cam: ` +
          compare
            .map(
              (c) =>
                `${pct(c.fixed)} / ${pct(c.cam)} % at ${(c.factor * 100).toFixed(0)}% flow`,
            )
            .join(", ") +
          ".",
      ),
      check(
        "The head supplied equals shaft work plus shock, outlet whirl, blade friction and draft-tube losses",
        !now.attainable || near(now.input_W, ledger, 1e-9, 1e-6),
        now.attainable
          ? `${kW(now.input_W)} kW in. ${kW(now.shaft_W)} + ${kW(now.shock_W)} + ${kW(now.swirl_W)} + ${kW(now.profile_W)} + ${kW(now.draft_W)} = ${kW(ledger)} kW.`
          : "This flow cannot pass at this head, so there is no balance to test.",
      ),
      check(
        "Euler work from the whirl change equals the work from the velocity triangles’ speeds",
        near(now.euler, now.eulerFromSpeeds, 1e-9, 1e-9),
        `u·ΔVw = ${now.euler.toFixed(3)} J/kg. From absolute and relative speeds: ${now.eulerFromSpeeds.toFixed(3)} J/kg.`,
      ),
      check(
        "Setting tan β = axial speed / blade speed leaves no outlet whirl; steeper blades whirl with the runner, flatter ones against it",
        Math.abs(clean.whirl2) < 1e-9 * Math.max(1, clean.u) &&
          steeper.whirl2 > 0 &&
          flatter.whirl2 < 0,
        `Outlet whirl ${Math.abs(clean.whirl2).toFixed(3)} m/s at ${clean_deg.toFixed(2)}°, ${steeper.whirl2.toFixed(2)} m/s with the angle a fifth larger and ${flatter.whirl2.toFixed(2)} m/s with it a fifth smaller.`,
      ),
    ];
  },
};

export { state as kaplanState };
