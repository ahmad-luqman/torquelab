import { clamp, rad, rpmRad } from "../../common";
import { arcPoints, arrow, circle, line, polar, text } from "../shapes";
import {
  check,
  control,
  near,
  type Bench,
  type Params,
  type Shape,
  type Vec,
} from "../types";

// Everything here is geometry. No measured volume per revolution is used.
// Assumptions: the tube wall is thin and keeps its perimeter, so a tube
// flattened to height h is a stadium; the track is treated as flat under
// each roller; the track holds the tube over half a turn; the liquid is
// incompressible and the tube springs back fully.
export type PeristalticSetup = {
  rollers: number;
  bore_m: number; // tube inner diameter
  track_m: number; // radius of the squeezed tube's path around the rotor
  roller_m: number; // roller radius
  rpm: number; // positive carries liquid from the left port to the right
};

const boreArea = (s: PeristalticSetup) => (Math.PI * s.bore_m ** 2) / 4;

// Open share of the bore area when the tube is flattened to height h.
// A stadium of height h whose perimeter stays π × bore has two flat sides
// π (bore − h) / 2 long, so its area is (π h / 4)(2 bore − h).
export function lumenFraction(h: number, bore: number) {
  const f = clamp(h / bore);
  return f * (2 - f);
}

// Half the length of tube that a roller squeezes at all, when the
// narrowest gap under it is `lift`.
export function pinchHalfLength(s: PeristalticSetup, lift = 0) {
  const depth = Math.min(s.bore_m - lift, s.roller_m);
  if (depth <= 0) return 0;
  return Math.sqrt(s.roller_m ** 2 - (s.roller_m - depth) ** 2);
}

// Gap under the roller a distance x along the tube from its centre line.
const gap = (s: PeristalticSetup, x: number, lift: number) =>
  lift + s.roller_m - Math.sqrt(Math.max(0, s.roller_m ** 2 - x * x));

// Liquid displaced by one roller: the bore area lost along the squeezed
// length. The closed share is (1 − h / bore)², integrated in closed form.
export function pinchVolume(s: PeristalticSetup, lift = 0) {
  const a = pinchHalfLength(s, lift);
  if (a === 0) return 0;
  const r = s.roller_m,
    d = s.bore_m,
    c = 1 - (lift + r) / d;
  const segment =
    a * Math.sqrt(Math.max(0, r * r - a * a)) + r * r * Math.asin(a / r);
  return (
    2 *
    boreArea(s) *
    (c * c * a + (c / d) * segment + (r * r * a - a ** 3 / 3) / (d * d))
  );
}

// The same volume by the midpoint rule over the stadium areas.
export function pinchVolumeNumeric(s: PeristalticSetup, lift = 0, n = 4000) {
  const a = pinchHalfLength(s, lift);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const x = -a + ((i + 0.5) * 2 * a) / n;
    sum += 1 - lumenFraction(gap(s, x, lift), s.bore_m);
  }
  return (boreArea(s) * sum * 2 * a) / n;
}

// Rate of change of the pinch volume with lift, in m³ per metre.
export function pinchVolumeSlope(s: PeristalticSetup, lift: number) {
  const a = pinchHalfLength(s, lift);
  if (a === 0) return 0;
  const r = s.roller_m,
    d = s.bore_m,
    c = 1 - (lift + r) / d;
  const segment =
    a * Math.sqrt(Math.max(0, r * r - a * a)) + r * r * Math.asin(a / r);
  return ((-2 * boreArea(s)) / d) * (2 * c * a + segment / d);
}

// Past the end of the track the tube runs straight on while the roller
// keeps to its circle. At an angle δ beyond that point the roller has
// lifted track radius × (1 − cos δ) off the tube.
const liftAt = (s: PeristalticSetup, delta: number) =>
  s.track_m * (1 - Math.cos(delta));
export const releaseAngle = (s: PeristalticSetup) =>
  Math.acos(1 - Math.min(1, s.bore_m / s.track_m));

// Volume leaving the right port per radian of rotor angle θ, in m³/rad.
// A sealing roller pushes bore area × track radius. Each roller that is
// lifting off lets the tube refill behind it, which takes liquid back.
// At θ = 0 a roller is just leaving the track.
export function portVolumePerRad(s: PeristalticSetup, theta: number) {
  const open = releaseAngle(s),
    turn = 2 * Math.PI;
  let q = boreArea(s) * s.track_m;
  for (let k = 0; k < s.rollers; k++) {
    const delta = (((theta + (turn * k) / s.rollers) % turn) + turn) % turn;
    if (delta < open)
      q += pinchVolumeSlope(s, liftAt(s, delta)) * s.track_m * Math.sin(delta);
  }
  return q;
}

// Geometric volume per turn: the tube's contents around the whole rotor
// circle less one pinch volume for each roller.
export const volumePerTurn = (s: PeristalticSetup) =>
  Math.max(
    0,
    boreArea(s) * 2 * Math.PI * s.track_m - s.rollers * pinchVolume(s),
  );

const scanSteps = 1440;

export function peristalticPoint(s: PeristalticSetup) {
  const turn = volumePerTurn(s);
  const omega = s.rpm * rpmRad;
  let low = Infinity,
    high = -Infinity;
  for (let i = 0; i < scanSteps; i++) {
    const q = portVolumePerRad(s, (2 * Math.PI * i) / scanSteps);
    low = Math.min(low, q);
    high = Math.max(high, q);
  }
  const flow = (turn * s.rpm) / 60; // signed, m³/s
  const orbit = s.track_m - s.roller_m; // roller centres
  return {
    volumePerTurn: turn,
    flow,
    pinch: pinchVolume(s),
    pillow: turn / s.rollers,
    squeezed_m: 2 * pinchHalfLength(s),
    peak: high * Math.abs(omega),
    low: low * Math.abs(omega),
    pulsation: turn > 0 ? ((high - low) * 2 * Math.PI) / turn : 0,
    pulseHz: (s.rollers * Math.abs(s.rpm)) / 60,
    tubeSpeed: s.track_m * Math.abs(omega),
    release_rad: releaseAngle(s),
    // Neighbouring rollers must not touch each other.
    collide: orbit * Math.sin(Math.PI / s.rollers) <= s.roller_m,
  };
}

const millilitresPerMinute = 6e7; // from m³/s

const setupOf = (p: Params): PeristalticSetup => ({
  rollers: p.rollers,
  bore_m: p.bore / 1000,
  track_m: p.track / 2000,
  roller_m: p.roller / 2000,
  rpm: p.speed,
});

export const peristalticPump: Bench = {
  id: "peristaltic-pump",
  name: "Peristaltic pump",
  family: "Pumps",
  question:
    "Why does a peristaltic pump deliver in pulses, and what sets the volume of each turn?",
  summary:
    "Change the roller count and trace the dip in outlet flow each time a roller lets go of the tube. Then reverse the rotor and watch the ports swap.",
  source: {
    label: "Watson-Marlow · Peristaltic pumps: how do they work?",
    url: "https://www.wmfts.com/en-us/support/pump-principles/peristaltic-pumps-how-they-work/",
  },
  limits: [
    "The volume per revolution is geometric: bore area times the track circumference, less one pinch volume per roller. It is not a measured figure for any pump head or tube, so calibrate before dosing.",
    "The tube is a thin wall that keeps its perimeter and springs back fully. Real tubing has a thick wall, recovers more slowly at speed and against suction, and wears.",
    "The track is treated as flat under each roller and as holding the tube over half a turn. Outlet pressure, pipework elasticity and the matching pulse at the inlet are left out.",
  ],
  controls: [
    {
      title: "Drive",
      items: [
        control("speed", "Rotor speed", 120, -300, 300, "rpm", 5),
        control("rollers", "Rollers", 3, 2, 6, "", 1),
      ],
    },
    {
      title: "Head and tube",
      items: [
        control("bore", "Tube bore", 6.4, 1.6, 8, "mm", 0.8),
        control("track", "Track diameter", 100, 80, 160, "mm", 5),
        control("roller", "Roller diameter", 20, 16, 28, "mm", 1),
      ],
    },
  ],
  solve(p) {
    const r = peristalticPoint(setupOf(p));
    return {
      readings: [
        {
          label: "Mean flow",
          value: r.flow * millilitresPerMinute,
          unit: "mL/min",
          digits: 0,
        },
        {
          label: "Volume per revolution, geometric",
          value: r.volumePerTurn * 1e6,
          unit: "mL",
          digits: 3,
        },
        {
          label: "Carried between two rollers",
          value: r.pillow * 1e6,
          unit: "mL",
          digits: 3,
        },
        {
          label: "Taken back at each release",
          value: r.pinch * 1e6,
          unit: "mL",
          digits: 3,
        },
        {
          label: "Peak outlet flow",
          value: r.peak * millilitresPerMinute,
          unit: "mL/min",
          digits: 0,
        },
        {
          label: "Lowest outlet flow",
          value: r.low * millilitresPerMinute,
          unit: "mL/min",
          digits: 0,
        },
        {
          label: "Pulsation, peak to peak over mean",
          value: r.pulsation * 100,
          unit: "%",
          digits: 1,
        },
        { label: "Pulse frequency", value: r.pulseHz, unit: "Hz", digits: 2 },
        {
          label: "Squeezed length under a roller",
          value: r.squeezed_m * 1000,
          unit: "mm",
          digits: 2,
        },
        {
          label: "Pinch speed along the tube",
          value: r.tubeSpeed,
          unit: "m/s",
          digits: 3,
        },
      ],
      warning: r.collide
        ? "Rollers this large would touch each other on this track."
        : p.speed === 0
          ? "Rotor at rest. The rollers hold the tube shut."
          : undefined,
    };
  },
  plots(p) {
    const setup = setupOf(p);
    const now = peristalticPoint(setup);
    const omega = Math.abs(p.speed) * rpmRad;
    const turn = Array.from({ length: 721 }, (_, i) => i * 0.5);
    const speeds = Array.from({ length: 121 }, (_, i) => -300 + i * 5);
    const along = Array.from({ length: 121 }, (_, i) => -15 + i * 0.25);
    return [
      {
        title: "Outlet flow over one turn",
        axis: "Rotor angle (°)",
        unit: "mL/min",
        lines: [
          {
            label: "Outlet",
            points: turn.map((x) => ({
              x,
              y:
                portVolumePerRad(setup, x * rad) * omega * millilitresPerMinute,
            })),
          },
          {
            label: "Mean",
            points: turn.map((x) => ({
              x,
              y: Math.abs(now.flow) * millilitresPerMinute,
            })),
          },
        ],
      },
      {
        title: "Mean flow against rotor speed",
        axis: "Rotor speed (rpm)",
        unit: "mL/min",
        lines: [
          {
            label: "Left to right",
            points: speeds.map((x) => ({
              x,
              y: ((now.volumePerTurn * x) / 60) * millilitresPerMinute,
            })),
          },
        ],
        marker: { x: p.speed, label: "Now" },
      },
      {
        title: "Share of the bore open under one roller",
        axis: "Along the tube (mm)",
        unit: "%",
        lines: [
          {
            label: "Sealing",
            points: along.map((x) => ({
              x,
              y: 100 * lumenFraction(gap(setup, x / 1000, 0), setup.bore_m),
            })),
          },
          {
            label: "Half lifted",
            points: along.map((x) => ({
              x,
              y:
                100 *
                lumenFraction(
                  gap(setup, x / 1000, setup.bore_m / 2),
                  setup.bore_m,
                ),
            })),
          },
        ],
      },
    ];
  },
  draw(p, phase) {
    const s = setupOf(p);
    const r = peristalticPoint(s);
    const n = p.rollers;
    const forward = p.speed >= 0;
    const turns =
      p.speed === 0 ? 0 : Math.max(1, Math.round(Math.abs(p.speed) / 60));
    // Rotor angle, clockwise when the speed is positive.
    const turned = 2 * Math.PI * phase * turns * (forward ? 1 : -1);
    const centre: Vec = [0, 4];
    const trackR = 28 + (10 * (p.track - 80)) / 80; // drawn track radius
    const scale = trackR / (p.track / 2); // scene units per mm
    const bore = Math.max(1.2, p.bore * scale),
      rollerR = (p.roller / 2) * scale;
    const orbit = trackR + bore / 2 - rollerR;
    const left = centre[0] - trackR,
      right = centre[0] + trackR,
      floor = -58;
    const tube: Vec[] = [
      [left, floor],
      ...arcPoints(centre, trackR, Math.PI, 0, 48),
      [right, floor],
    ];
    const shapes: Shape[] = [
      // Track, then the tube wall and the liquid inside it.
      line(arcPoints(centre, trackR + bore / 2 + 2.2, Math.PI, 0, 48), {
        stroke: "metal",
        width: 3,
        opacity: 0.4,
      }),
      line(tube, { stroke: "metal", width: bore + 1.6, opacity: 0.55 }),
      line(tube, { stroke: "dark", width: bore }),
      line(tube, { stroke: "fluid", width: bore, opacity: 0.6 }),
    ];
    // Tracer dots ride midway between rollers at the pinch speed.
    const pitch = (2 * Math.PI * trackR) / n;
    const leg = centre[1] - floor,
      total = 2 * leg + Math.PI * trackR;
    const offset = ((((turned * n) / (2 * Math.PI)) % 1) + 1) % 1;
    if (bore >= 2)
      for (let j = -Math.ceil(leg / pitch) - 1; j * pitch < total; j++) {
        const d = leg + (j + 0.5 + offset) * pitch; // distance from the left end
        if (d < 2 || d > total - 2) continue;
        const at: Vec =
          d < leg
            ? [left, floor + d]
            : d > leg + Math.PI * trackR
              ? [right, centre[1] - (d - leg - Math.PI * trackR)]
              : polar(trackR, Math.PI - (d - leg) / trackR, centre);
        shapes.push(circle(at, Math.min(1.1, bore * 0.3), { fill: "cool" }));
      }
    // Rotor arms, rollers and hub.
    for (let k = 0; k < n; k++) {
      const a = Math.PI - turned - (2 * Math.PI * k) / n;
      const at = polar(orbit, a, centre);
      shapes.push(
        line([centre, at], { stroke: "accent", width: 2.2 }),
        circle(at, rollerR, { fill: "metal", stroke: "accent", width: 1 }),
        circle(at, 1, { fill: "dark" }),
      );
    }
    shapes.push(circle(centre, 4, { fill: "accent" }));
    // Arrows at the ports. The delivering one follows the pulsing flow.
    const plateau = boreArea(s) * s.track_m;
    const share =
      turns === 0
        ? 0
        : portVolumePerRad(s, forward ? turned - Math.PI : -turned) / plateau;
    const outX = forward ? right : left,
      inX = forward ? left : right;
    const side = forward ? 1 : -1;
    if (turns)
      shapes.push(
        arrow(
          [outX + side * 10, -34],
          [outX + side * 10, -34 - 18 * clamp(share, -1, 1.2)],
          "fluid",
        ),
        arrow([inX - side * 10, -54], [inX - side * 10, -40], "fluid"),
      );
    shapes.push(
      text(
        [outX + side * (bore / 2 + 4), -29],
        "outlet",
        "muted",
        5,
        forward ? "start" : "end",
      ),
      text(
        [inX - side * (bore / 2 + 4), -34],
        "inlet",
        "muted",
        5,
        forward ? "end" : "start",
      ),
      ...["roller lets go:", "the tube refills", "and flow dips"].map(
        (words, i) =>
          text(
            [outX + side * (bore / 2 + 4), centre[1] - 7 - 6 * i],
            words,
            "muted",
            4.5,
            forward ? "start" : "end",
          ),
      ),
      text([centre[0], -50], p.speed.toFixed(0) + " rpm", "accent", 5),
      text(
        [-97, 51],
        Math.abs(r.flow * millilitresPerMinute).toFixed(0) + " mL/min",
        "fluid",
        6,
        "start",
      ),
      text(
        [-97, 43],
        (r.volumePerTurn * 1e6).toFixed(2) + " mL per turn",
        "muted",
        4.5,
        "start",
      ),
    );
    return shapes;
  },
  checks(p) {
    const setup = setupOf(p);
    const point = peristalticPoint(setup);
    const steps = 14400;
    let integral = 0,
      dips = 0,
      before = 0;
    const plateau = boreArea(setup) * setup.track_m;
    for (let i = 0; i < steps; i++) {
      const q = portVolumePerRad(setup, (2 * Math.PI * (i + 0.5)) / steps);
      integral += (q * 2 * Math.PI) / steps;
      const dipped = q < plateau * (1 - 1e-9) ? 1 : 0;
      if (dipped && !before) dips++;
      before = dipped;
    }
    const closed =
      boreArea(setup) * 2 * Math.PI * setup.track_m -
      setup.rollers * pinchVolume(setup);
    // Volume the tube takes back while one roller lifts off.
    const open = releaseAngle(setup),
      m = 4000;
    let returned = 0;
    for (let i = 0; i < m; i++) {
      const delta = ((i + 0.5) * open) / m;
      returned -=
        (pinchVolumeSlope(setup, liftAt(setup, delta)) *
          setup.track_m *
          Math.sin(delta) *
          open) /
        m;
    }
    const quadrature = pinchVolumeNumeric(setup);
    const ahead = peristalticPoint({ ...setup, rpm: 120 }),
      back = peristalticPoint({ ...setup, rpm: -120 });
    const separate = open < (2 * Math.PI) / setup.rollers;
    return [
      check(
        "Outlet flow integrated over one turn equals the volume per revolution for that head and tube, which here is geometric and not measured",
        near(integral, closed, 1e-6) &&
          near(closed, point.volumePerTurn, 1e-12),
        `Integral ${(integral * 1e6).toFixed(4)} mL against ${(closed * 1e6).toFixed(4)} mL from bore area × track circumference less ${setup.rollers} pinch volumes.`,
      ),
      check(
        "The pinch volume from summed stadium sections matches its closed form",
        near(quadrature, point.pinch, 1e-5),
        `Sum ${(quadrature * 1e6).toFixed(5)} mL against ${(point.pinch * 1e6).toFixed(5)} mL.`,
      ),
      check(
        "While a roller lifts off, the tube takes back exactly one pinch volume",
        near(returned, point.pinch, 1e-5),
        `${(returned * 1e6).toFixed(5)} mL returned over ${((open * 180) / Math.PI).toFixed(1)}° against ${(point.pinch * 1e6).toFixed(5)} mL.`,
      ),
      check(
        "Between releases the outlet runs at bore area × pinch speed, and it dips once per roller each turn",
        !separate ||
          (near(point.peak, boreArea(setup) * point.tubeSpeed, 1e-9, 1e-18) &&
            dips === setup.rollers),
        separate
          ? `Peak ${(point.peak * millilitresPerMinute).toFixed(1)} mL/min against ${(boreArea(setup) * point.tubeSpeed * millilitresPerMinute).toFixed(1)} mL/min, with ${dips} dips for ${setup.rollers} rollers.`
          : "Not applied here: one roller starts to lift before the last has let go, so the flow never settles.",
      ),
      check(
        "Reversing the rotor carries the same volume the other way",
        near(back.flow, -ahead.flow, 1e-12) &&
          near(back.peak, ahead.peak, 1e-12) &&
          ahead.flow > 0,
        `${(ahead.flow * millilitresPerMinute).toFixed(1)} mL/min at +120 rpm and ${(back.flow * millilitresPerMinute).toFixed(1)} mL/min at −120 rpm.`,
      ),
    ];
  },
};

export { setupOf as tubeSetup, gap as rollerGap, liftAt as rollerLift };
