import { rpmRad } from "../../common";
import { arrow, circle, line, polygon, rect, text } from "../shapes";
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

// Travelling-wave ultrasonic motor, unrolled along the ring. Two piezo
// groups drive two standing bending waves a quarter wavelength apart:
//   w(x, t) = A·cos(kx)·cos(ωt) + A·sin(kx)·cos(ωt − lag)
// At lag = +90° the sum is A·cos(kx − ωt), a wave travelling towards +x.
// A point on the surface sits a height `lever` above the neutral plane, so
// bending also moves it sideways by u = −lever · ∂w/∂x.
//
// Sign convention for the shaft: positive speed and torque are against a
// wave travelling towards +x, which is the way a positive lag drives.

// Assumed ring, not taken from a product or from the cited review.
export const ring = {
  radius_m: 0.025, // mean contact radius
  waves: 9, // wavelengths round the ring
  lever_m: 0.0025, // surface height above the neutral plane
  stiffness: 1e10, // N/m² of contact layer per metre of circumference
};
const k = ring.waves / ring.radius_m;

export type Drive = { hz: number; amp_m: number; lag: number };

export const deflection = (d: Drive, x: number, t: number) => {
  const w = 2 * Math.PI * d.hz;
  return (
    d.amp_m *
    (Math.cos(k * x) * Math.cos(w * t) +
      Math.sin(k * x) * Math.cos(w * t - d.lag))
  );
};

export function surfacePoint(d: Drive, x: number, t: number) {
  const w = 2 * Math.PI * d.hz;
  return {
    w_m: deflection(d, x, t),
    u_m:
      -ring.lever_m *
      k *
      d.amp_m *
      (-Math.sin(k * x) * Math.cos(w * t) +
        Math.cos(k * x) * Math.cos(w * t - d.lag)),
  };
}

// Closed forms. Any mix of the two standing waves is a forward wave of
// amplitude F plus a backward wave of amplitude B.
export function travelling(d: Drive) {
  const w = 2 * Math.PI * d.hz,
    sine = Math.sin(d.lag);
  const forward_m = d.amp_m * Math.sqrt(Math.max(0, (1 + sine) / 2)),
    backward_m = d.amp_m * Math.sqrt(Math.max(0, (1 - sine) / 2));
  const net_m = forward_m - backward_m;
  return {
    forward_m,
    backward_m,
    net_m, // positive when the travelling part moves towards +x
    wave_m_s: w / k,
    // Sideways velocity of a surface point at the top of the tallest
    // crest, in +x terms: always against the travelling part.
    crest_m_s: -w * ring.lever_m * k * net_m,
    // Signed area ∮u·dw of the path of any surface point.
    area_m2: Math.PI * ring.lever_m * k * d.amp_m ** 2 * sine,
    // Time-averaged phase velocity seen by a least-squares fit.
    drift_m_s:
      d.amp_m > 0
        ? ((w / k) * (forward_m ** 2 - backward_m ** 2)) /
          (forward_m ** 2 + backward_m ** 2)
        : 0,
  };
}

// Numerical routes that use only deflection() and surfacePoint().
export function measured(d: Drive, n = 96) {
  const period = 1 / d.hz,
    wavelength = (2 * Math.PI) / k;
  // Project the sampled wave onto e^(∓jkx). The complex amplitude at x is
  // w(x, 0) − j·w(x, T/4).
  let fr = 0,
    fi = 0,
    br = 0,
    bi = 0;
  for (let i = 0; i < n; i++) {
    const x = (i * wavelength) / n;
    const re = deflection(d, x, 0),
      im = -deflection(d, x, period / 4);
    const c = Math.cos(k * x),
      s = Math.sin(k * x);
    fr += (re * c - im * s) / n;
    fi += (re * s + im * c) / n;
    br += (re * c + im * s) / n;
    bi += (im * c - re * s) / n;
  }
  // Least-squares phase velocity, ∂w/∂t = −c·∂w/∂x, over a period.
  const hx = wavelength / 4000,
    ht = period / 4000;
  let top = 0,
    bottom = 0;
  for (let i = 0; i < n; i++)
    for (let m = 0; m < 16; m++) {
      const x = (i * wavelength) / n,
        t = (m * period) / 16;
      const slope =
          (deflection(d, x + hx, t) - deflection(d, x - hx, t)) / (2 * hx),
        rate = (deflection(d, x, t + ht) - deflection(d, x, t - ht)) / (2 * ht);
      top -= rate * slope;
      bottom += slope * slope;
    }
  // Path area of one surface point, ∮u·dw, as an inscribed polygon. With
  // 4,000 sides it is short of the smooth path by under a millionth.
  const sides = 4000;
  const area = (x: number) => {
    let sum = 0;
    for (let m = 0; m < sides; m++) {
      const a = surfacePoint(d, x, (m * period) / sides),
        b = surfacePoint(d, x, ((m + 1) * period) / sides);
      sum += 0.5 * (a.u_m + b.u_m) * (b.w_m - a.w_m);
    }
    return sum;
  };
  // Sideways velocity at the top of the path, at the tallest crest. The
  // envelope is tallest where the forward and backward parts line up.
  const crestX = (Math.atan2(fi, fr) - Math.atan2(bi, br)) / (2 * k);
  const re = deflection(d, crestX, 0),
    im = -deflection(d, crestX, period / 4);
  const topTime = -Math.atan2(im, re) / (2 * Math.PI * d.hz);
  const crest_m_s =
    (surfacePoint(d, crestX, topTime + ht).u_m -
      surfacePoint(d, crestX, topTime - ht).u_m) /
    (2 * ht);
  return {
    forward_m: Math.hypot(fr, fi),
    backward_m: Math.hypot(br, bi),
    drift_m_s: bottom > 0 ? top / bottom : 0,
    area_m2: [area(0.1 * wavelength), area(0.37 * wavelength)],
    crest_m_s: d.amp_m > 0 ? crest_m_s : 0,
  };
}

export type Contact = { preload_N: number; mu: number; rpm: number };

// Simple assumed friction drive. The rotor is pressed on the crests of the
// travelling part through an elastic layer, so pressure follows how far a
// crest digs in: p(ψ) ∝ cos ψ + offset, where ψ is the phase from the crest
// top. The stator surface moves sideways at V·cos ψ. Coulomb friction
// pushes the rotor forwards where the stator is faster and drags it where
// the stator is slower.
function patch(d: Drive, c: Contact) {
  const wave = travelling(d);
  const amp = Math.abs(wave.net_m);
  const V = 2 * Math.PI * d.hz * ring.lever_m * k * amp;
  const direction = Math.sign(wave.net_m);
  // Rotor rim speed along the driving direction.
  const along = c.rpm * rpmRad * ring.radius_m * (direction || 1);
  const load =
    amp > 0 ? c.preload_N / (2 * ring.stiffness * ring.radius_m * amp) : 0;
  let edge = Math.PI, // half-width of the contact, in phase
    offset = 0;
  if (amp > 0 && load < Math.PI) {
    let low = 0,
      high = Math.PI;
    for (let i = 0; i < 60; i++) {
      const mid = (low + high) / 2;
      if (Math.sin(mid) - mid * Math.cos(mid) < load) low = mid;
      else high = mid;
    }
    edge = (low + high) / 2;
    offset = -Math.cos(edge);
  } else if (amp > 0) offset = load / Math.PI;
  // Share of the preload carried inside |ψ| < angle.
  const weight = (angle: number) =>
    amp > 0 ? Math.sin(angle) + offset * angle : angle;
  const share = (angle: number) =>
    weight(edge) > 0 ? weight(angle) / weight(edge) : 0;
  // The stator outruns the rotor inside |ψ| < split.
  const splitAt = (speed: number) =>
    V > 0
      ? Math.min(edge, Math.acos(Math.max(-1, Math.min(1, speed / V))))
      : speed < 0
        ? edge
        : 0;
  return { wave, amp, V, direction, along, edge, offset, share, splitAt };
}

export function frictionDrive(d: Drive, c: Contact) {
  const { V, direction, along, edge, offset, share, splitAt, amp } = patch(
    d,
    c,
  );
  const grip = c.mu * c.preload_N;
  const forceAt = (speed: number) =>
    V === 0 && speed === 0 ? 0 : grip * (2 * share(splitAt(speed)) - 1);
  const force = forceAt(along);
  // Free speed: the split where driving and dragging shares are equal.
  let low = 0,
    high = edge;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (share(mid) < 0.5) low = mid;
    else high = mid;
  }
  const free = V * Math.cos((low + high) / 2);
  // Power leaving the stator surface: friction times stator velocity.
  const reach = (angle: number) =>
    angle / 2 + Math.sin(2 * angle) / 4 + offset * Math.sin(angle);
  const split = splitAt(along);
  const weightEdge = Math.sin(edge) + offset * edge;
  const stator_W =
    amp > 0 && weightEdge > 0
      ? (grip * V * (2 * reach(split) - reach(edge))) / weightEdge
      : 0;
  const sign = direction || 1;
  return {
    torque_Nm: sign * force * ring.radius_m + 0,
    stall_Nm: direction * forceAt(0) * ring.radius_m + 0,
    free_rpm: (direction * free) / ring.radius_m / rpmRad + 0,
    ideal_rpm: (direction * V) / ring.radius_m / rpmRad + 0,
    contact: edge / Math.PI, // share of each wavelength touching
    full: amp > 0 && edge >= Math.PI && c.preload_N > 0,
    shaft_W: force * along,
    stator_W,
    heat_W: stator_W - force * along,
  };
}

// The same contact patch summed numerically, strip by strip.
export function patchSums(d: Drive, c: Contact, n = 20000) {
  const { V, along, edge, offset, amp } = patch(d, c);
  let preload = 0,
    force = 0,
    heat = 0,
    stator = 0;
  for (let i = 0; i < n; i++) {
    const angle = -edge + ((i + 0.5) * 2 * edge) / n;
    // Newtons carried by this strip, summed over every wavelength.
    const strip =
      (amp > 0
        ? ring.stiffness * amp * (Math.cos(angle) + offset) * ring.radius_m
        : c.preload_N / (2 * Math.PI)) *
      ((2 * edge) / n);
    const slip = V * Math.cos(angle) - along;
    preload += strip;
    force += c.mu * strip * Math.sign(slip);
    heat += c.mu * strip * Math.abs(slip);
    stator += c.mu * strip * Math.sign(slip) * V * Math.cos(angle);
  }
  return { preload_N: preload, force_N: force, heat_W: heat, stator_W: stator };
}

const driveOf = (p: Params): Drive => ({
  hz: p.freq * 1000,
  amp_m: p.amp * 1e-6,
  lag: (p.lag * Math.PI) / 180,
});
const contactOf = (p: Params): Contact => ({
  preload_N: p.preload,
  mu: p.mu,
  rpm: p.speed,
});

function state(p: Params) {
  const drive = driveOf(p),
    contact = contactOf(p);
  return {
    drive,
    contact,
    wave: travelling(drive),
    run: frictionDrive(drive, contact),
  };
}

const wavelength = (2 * Math.PI) / k;

export const ultrasonicMotor: Bench = {
  id: "ultrasonic-motor",
  name: "Travelling-wave ultrasonic motor",
  family: "Motors and drives",
  question:
    "How do two vibrations that go nowhere add up to a wave that carries a rotor, and why does the rotor move against it?",
  summary:
    "Scrub the wave slowly and follow one surface point round its ellipse. Then swing the phase lag through zero to stop and reverse the wave, and take the preload off to lose the drive.",
  source: {
    label:
      "Frontiers of Mechanical Engineering · Traveling-wave ultrasonic motors",
    url: "https://journal.hep.com.cn/fme/EN/10.1007/s11465-019-0577-3",
  },
  limits: [
    "The torque and speed come from a simple assumed model: Coulomb friction under a linear elastic layer, with the rotor riding only the travelling part of the wave. It is not fitted to any motor.",
    "The ring size, wave count and layer stiffness are assumed round values. No figure is taken from the cited review.",
    "The piezo ceramic, its drive electronics, resonance and the drop in amplitude under load are left out, so no electrical input or overall efficiency is given.",
    "Stick, radial slip, wear and the rotor’s own flexing are ignored.",
  ],
  period_s: 6,
  controls: [
    {
      title: "Drive",
      items: [
        control("freq", "Drive frequency", 40, 20, 60, "kHz"),
        control("amp", "Standing-wave amplitude", 1, 0, 3, "µm", 0.1),
        control("lag", "Phase lag of second wave", 90, -180, 180, "°", 5),
      ],
    },
    {
      title: "Contact",
      items: [
        control("preload", "Preload", 100, 0, 300, "N", 5),
        control("mu", "Friction coefficient", 0.2, 0.05, 0.4, "", 0.01),
      ],
    },
    {
      title: "Shaft",
      items: [control("speed", "Held speed", 30, -150, 150, "rpm")],
    },
  ],
  solve(p) {
    const { wave, run } = state(p);
    const standing = 2 * Math.min(wave.forward_m, wave.backward_m);
    return {
      readings: [
        { label: "Free speed", value: run.free_rpm, unit: "rpm", digits: 1 },
        { label: "Stall torque", value: run.stall_Nm, unit: "N·m", digits: 3 },
        {
          label: "Torque at held speed",
          value: run.torque_Nm,
          unit: "N·m",
          digits: 3,
        },
        { label: "Shaft power", value: run.shaft_W, unit: "W", digits: 2 },
        { label: "Friction heat", value: run.heat_W, unit: "W", digits: 2 },
        {
          label: "Travelling amplitude",
          value: wave.net_m * 1e6 + 0,
          unit: "µm",
          digits: 2,
        },
        {
          label: "Standing remainder",
          value: standing * 1e6,
          unit: "µm",
          digits: 2,
        },
        {
          label: "Wave speed round the ring",
          value: wave.wave_m_s,
          unit: "m/s",
          digits: 0,
        },
        {
          label: "Crest surface speed",
          value: wave.crest_m_s * 1000 + 0,
          unit: "mm/s",
          digits: 1,
        },
        {
          label: "Speed with no slip at the crest",
          value: run.ideal_rpm,
          unit: "rpm",
          digits: 1,
        },
        {
          label: "Wavelength in contact",
          value: run.contact * 100,
          unit: "%",
          digits: 1,
        },
        {
          label: "Wavelength",
          value: wavelength * 1000,
          unit: "mm",
          digits: 2,
        },
      ],
      warning:
        p.preload === 0
          ? "No contact. The rotor receives no drive."
          : p.amp === 0
            ? "No vibration. Friction only holds the rotor back."
            : wave.net_m === 0
              ? "A pure standing wave. Nothing travels, so friction only brakes."
              : run.full
                ? "The preload flattens the wave. The troughs touch and drag."
                : undefined,
    };
  },
  plots(p) {
    const { drive, contact } = state(p);
    const speeds = Array.from({ length: 121 }, (_, i) => -150 + i * 2.5);
    const lags = Array.from({ length: 73 }, (_, i) => -180 + i * 5);
    const times = Array.from({ length: 49 }, (_, i) => i / 48);
    const reversed = { ...drive, lag: -drive.lag };
    return [
      {
        title: "Torque against speed (assumed friction model)",
        axis: "Rotor speed (rpm)",
        unit: "N·m",
        lines: [
          {
            label: "As driven",
            points: speeds.map((x) => ({
              x,
              y: frictionDrive(drive, { ...contact, rpm: x }).torque_Nm,
            })),
          },
          {
            label: "Phase reversed",
            points: speeds.map((x) => ({
              x,
              y: frictionDrive(reversed, { ...contact, rpm: x }).torque_Nm,
            })),
          },
        ],
        marker: { x: p.speed, label: "Held speed" },
      },
      {
        title: "Free speed against phase lag",
        axis: "Phase lag (°)",
        unit: "rpm",
        lines: [
          {
            label: "Free speed",
            points: lags.map((x) => ({
              x,
              y: frictionDrive({ ...drive, lag: (x * Math.PI) / 180 }, contact)
                .free_rpm,
            })),
          },
          {
            label: "No slip at the crest",
            points: lags.map((x) => ({
              x,
              y: frictionDrive({ ...drive, lag: (x * Math.PI) / 180 }, contact)
                .ideal_rpm,
            })),
          },
        ],
        marker: { x: p.lag, label: "Now" },
      },
      {
        title: "One surface point over a drive period",
        axis: "Time (periods)",
        unit: "µm",
        lines: [
          {
            label: "Up and down",
            points: times.map((x) => ({
              x,
              y: surfacePoint(drive, 0, x / drive.hz).w_m * 1e6,
            })),
          },
          {
            label: "Sideways",
            points: times.map((x) => ({
              x,
              y: surfacePoint(drive, 0, x / drive.hz).u_m * 1e6,
            })),
          },
        ],
      },
    ];
  },
  draw(p, phase) {
    const { drive, wave, run } = state(p);
    const t = phase / drive.hz;
    // Three wavelengths across the picture. Heights are exaggerated: the
    // real wave is a micrometre high and its wavelength 17 mm long.
    const span = 60, // scene units per wavelength
      left = -90,
      rise = 3e6; // scene units per metre of deflection
    const along = (s: number) => (s / span) * wavelength;
    const height = (s: number) => rise * deflection(drive, along(s), t);
    const top = 13; // rest height of the stator's top surface
    const samples = Array.from({ length: 181 }, (_, i) => i);
    const surface = samples.map((s): Vec => [left + s, top + height(s)]);
    const underside = samples.map((s): Vec => [left + s, top - 12 + height(s)]);
    const crest = rise * (wave.forward_m + wave.backward_m);
    const touching = p.preload > 0;
    const rotorBase = top + crest + (touching ? 0 : 5);
    // Depth of the contact patch below the rotor face, for marking it.
    const dig =
      rise * Math.abs(wave.net_m) * (1 - Math.cos(run.contact * Math.PI));
    const shapes: Shape[] = [
      // Rotor with its friction lining.
      rect(left, rotorBase, 180, 12, { fill: "dark", stroke: "metal" }),
      rect(left, rotorBase, 180, 2.2, { fill: "accent", opacity: 0.55 }),
      // Elastic stator body.
      polygon([...surface, ...underside.reverse()], {
        fill: "metal",
        opacity: 0.5,
        stroke: "metal",
      }),
      text([88, top - 7.5 + height(170)], "stator", "dark", 4.5, "end"),
    ];
    // Marks on the rotor move a whole number of pitches per loop. Positive
    // shaft speed is towards −x in this picture.
    const pitch = 15;
    const steps = Math.max(-4, Math.min(4, Math.round(p.speed / 30)));
    for (let i = 0; i < 12; i++) {
      const x = left + (((((i - phase * steps) * pitch) % 180) + 180) % 180);
      shapes.push(
        line(
          [
            [x, rotorBase + 4.5],
            [x, rotorBase + 10],
          ],
          { stroke: "metal", width: 0.7 },
        ),
      );
    }
    // Where the stator presses into the lining.
    if (touching)
      for (const s of samples)
        if (s % 2 === 0 && top + height(s) >= rotorBase - Math.max(dig, 0.25))
          shapes.push(circle([left + s, rotorBase], 0.8, { fill: "hot" }));
    // Two rows of piezo segments half a wavelength long. Row B sits a
    // quarter wavelength along from row A and is driven `lag` later.
    const level = [
      Math.cos(2 * Math.PI * phase),
      Math.cos(2 * Math.PI * phase - drive.lag),
    ];
    for (let row = 0; row < 2; row++)
      for (let i = -1; i < 7; i++) {
        const middle = (i + 0.5 * row) * (span / 2);
        const from = Math.max(0, middle - span / 4),
          to = Math.min(180, middle + span / 4);
        if (to <= from) continue;
        const polarity = (i % 2 === 0 ? 1 : -1) * level[row];
        const tone: Tone = polarity >= 0 ? "hot" : "cool";
        shapes.push(
          rect(left + from + 0.4, -21 - 7 * row, to - from - 0.8, 6, {
            fill: tone,
            opacity: p.amp > 0 ? 0.12 + 0.78 * Math.abs(polarity) : 0.12,
          }),
        );
      }
    // Surface points and the paths they trace.
    for (const s of [15, 45, 75, 105, 135, 165]) {
      const path = Array.from({ length: 25 }, (_, i): Vec => {
        const at = surfacePoint(drive, along(s), i / 24 / drive.hz);
        return [left + s + rise * at.u_m, top + rise * at.w_m];
      });
      const now = surfacePoint(drive, along(s), t);
      shapes.push(
        line(path, { stroke: "force", width: 0.5, opacity: 0.8 }),
        circle([left + s + rise * now.u_m, top + rise * now.w_m], 1.4, {
          fill: "force",
        }),
      );
    }
    const travel = Math.sign(wave.net_m);
    if (travel !== 0)
      shapes.push(
        arrow([40 - 16 * travel, -36], [40 + 16 * travel, -36], "field"),
      );
    shapes.push(
      text(
        [18, -37.5],
        travel === 0 ? "standing wave, no travel" : "wave",
        "field",
        4.5,
        travel === 0 ? "start" : "end",
      ),
    );
    if (steps !== 0)
      shapes.push(
        arrow(
          [34 + 12 * Math.sign(steps), rotorBase + 17.5],
          [34 - 12 * Math.sign(steps), rotorBase + 17.5],
          "accent",
        ),
      );
    if (touching)
      for (const x of [-84, 84])
        shapes.push(arrow([x, rotorBase + 23], [x, rotorBase + 13], "force"));
    shapes.push(
      text([0, rotorBase + 16], `rotor ${p.speed} rpm`, "accent", 4.5),
      text(
        [-72, rotorBase + 16],
        touching ? `preload ${p.preload} N` : "lifted clear",
        touching ? "force" : "hot",
        4,
        "start",
      ),
      text([-96, -19.5], "A", "muted", 4),
      text([-96, -26.5], "B", "muted", 4),
      text([-92, -37.5], "dots: surface points", "force", 4, "start"),
      text(
        [0, -46],
        `piezo rows: B sits a quarter wavelength along and runs ${p.lag}° later`,
        "muted",
        4,
      ),
      text(
        [0, -54],
        `one loop = ${(1e6 / drive.hz).toFixed(1)} µs. Heights are drawn about ${(Math.round((rise * wavelength) / span / 10) * 10).toFixed(0)} times too tall.`,
        "muted",
        4,
      ),
    );
    return shapes;
  },
  checks(p) {
    const { drive, contact, wave, run } = state(p);
    const numeric = measured(drive);
    const mirror = measured({ ...drive, lag: -drive.lag });
    const reversedRun = frictionDrive(
      { ...drive, lag: -drive.lag },
      { ...contact, rpm: -contact.rpm },
    );
    const lifted = frictionDrive(drive, { ...contact, preload_N: 0 });
    const speedScale = wave.wave_m_s;
    const grip = Math.max(1e-9, contact.mu * contact.preload_N);
    // Pure travelling wave at a quarter-period lag, at this amplitude.
    const quarter = { ...drive, lag: Math.PI / 2 };
    let worst = 0;
    for (let i = 0; i < 40; i++) {
      const x = (i * wavelength) / 13,
        t = i / (17 * drive.hz);
      worst = Math.max(
        worst,
        Math.abs(
          deflection(quarter, x, t) -
            drive.amp_m * Math.cos(k * x - 2 * Math.PI * drive.hz * t),
        ),
      );
    }
    const pure = measured(quarter);
    const sums = patchSums(drive, contact);
    const force = run.torque_Nm / ring.radius_m;
    const powerScale = Math.max(
      1e-9,
      grip * Math.abs(wave.crest_m_s),
      Math.abs(run.shaft_W),
    );
    const um = (v: number) => (v * 1e6).toFixed(4);
    return [
      check(
        "Reverse the phase sequence to reverse wave travel. With contact removed the rotor receives no driving torque.",
        near(numeric.drift_m_s, wave.drift_m_s, 1e-5, 1e-6 * speedScale) &&
          near(mirror.drift_m_s, -numeric.drift_m_s, 1e-9, 1e-9 * speedScale) &&
          near(reversedRun.torque_Nm, -run.torque_Nm, 1e-9, 1e-12) &&
          lifted.torque_Nm === 0 &&
          lifted.stall_Nm === 0,
        `Tracking the summed waves gives ${numeric.drift_m_s.toFixed(1)} m/s as driven and ${mirror.drift_m_s.toFixed(1)} m/s with the lag reversed. Torque ${run.torque_Nm.toFixed(4)} N·m becomes ${reversedRun.torque_Nm.toFixed(4)} N·m in the mirrored case, and ${lifted.torque_Nm.toFixed(4)} N·m with no preload.`,
      ),
      check(
        "Two standing waves a quarter wavelength and a quarter period apart add up to one travelling wave",
        worst <= 1e-12 * Math.max(drive.amp_m, 1e-9) + 1e-18 &&
          near(pure.forward_m, drive.amp_m, 1e-9, 1e-15) &&
          pure.backward_m <= 1e-9 * drive.amp_m + 1e-15,
        `At 90° the sum differs from A·cos(kx − ωt) by at most ${worst.toExponential(1)} m. Projecting it gives ${um(pure.forward_m)} µm forwards and ${um(pure.backward_m)} µm backwards.`,
      ),
      check(
        "At any phase lag the sum splits into a forward and a backward wave of the predicted sizes",
        near(numeric.forward_m, wave.forward_m, 1e-9, 1e-15) &&
          near(numeric.backward_m, wave.backward_m, 1e-9, 1e-15),
        `Projected ${um(numeric.forward_m)} and ${um(numeric.backward_m)} µm. Closed form ${um(wave.forward_m)} and ${um(wave.backward_m)} µm.`,
      ),
      check(
        "Every surface point traces a closed path of the same area, π·lever·k·A²·sin(lag)",
        numeric.area_m2.every((a) =>
          near(a, wave.area_m2, 1e-5, 1e-9 * drive.amp_m ** 2 + 1e-24),
        ),
        `Path areas at two places: ${(numeric.area_m2[0] * 1e12).toFixed(4)} and ${(numeric.area_m2[1] * 1e12).toFixed(4)} µm². Closed form ${(wave.area_m2 * 1e12).toFixed(4)} µm².`,
      ),
      check(
        "At the top of its path a crest point moves against the wave",
        near(numeric.crest_m_s, wave.crest_m_s, 1e-5, 1e-9 * speedScale) &&
          wave.crest_m_s * wave.net_m <= 0,
        `Finite difference ${(numeric.crest_m_s * 1000).toFixed(3)} mm/s, closed form ${(wave.crest_m_s * 1000).toFixed(3)} mm/s, with the travelling part ${wave.net_m >= 0 ? "towards +x" : "towards −x"}.`,
      ),
      check(
        "Summing the contact patch strip by strip returns the preload, the friction force and the power split",
        near(sums.preload_N, contact.preload_N, 1e-6, 1e-9) &&
          Math.abs(sums.force_N * (Math.sign(wave.net_m) || 1) - force) <
            2e-3 * grip &&
          Math.abs(sums.heat_W - run.heat_W) < 2e-3 * powerScale &&
          Math.abs(sums.stator_W - run.stator_W) < 2e-3 * powerScale &&
          run.heat_W >= -1e-9 * powerScale,
        `Preload ${sums.preload_N.toFixed(2)} N. Force ${(sums.force_N * (Math.sign(wave.net_m) || 1)).toFixed(3)} N summed against ${force.toFixed(3)} N. Stator surface power ${run.stator_W.toFixed(3)} W = shaft ${run.shaft_W.toFixed(3)} W + heat ${run.heat_W.toFixed(3)} W, with ${sums.heat_W.toFixed(3)} W of heat summed.`,
      ),
    ];
  },
};

export { state as ultrasonicState };
