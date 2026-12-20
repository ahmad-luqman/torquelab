import { freeFrame } from "../../../sim/workshop/benches/free-piston";
import { assembly, type Params } from "../assembly";
import { charge } from "../pistons";

export default function build(p: Params) {
  const s = assembly(),
    { root, cover, steel, al, cyl, ring, navy, brass, mark } = s;
  const setup = freeFrame(p, 0).s;
  const reach = 1.881,
    u = reach / (setup.port + setup.bounceLength),
    body = 0.376,
    coil = 0.451,
    link = 2 * reach + 2 * body + coil + 0.15;
  const head = -(link + reach) / 2,
    end = -head,
    ports = head + setup.port * u,
    stator = head + reach + body + 0.075;
  const translator = s.joint();
  const chamber = s.group(root, "Chambers");
  chamber.rotation.z = -Math.PI / 2;
  const burn = charge(s, chamber, 0.407),
    spring = charge(s, chamber, 0.407);
  for (const [a, b] of [
    [head, ports],
    [ports + 0.143, stator - 0.069],
    [head + link - body, end],
  ]) {
    for (const [part, start] of [
      [root, Math.PI / 2],
      [cover, -Math.PI / 2],
    ] as const) {
      ring(
        part,
        navy,
        0.484,
        0.416,
        b - a,
        (a + b) / 2,
        0,
        0,
        "x",
        Math.PI,
        start,
      );
      for (let x = a + 0.065; x < b; x += 0.145)
        ring(part, steel, 0.568, 0.479, 0.038, x, 0, 0, "x", Math.PI, start);
    }
  }
  for (const sign of [-1, 1]) {
    const x = sign * end;
    cyl(root, steel, 0.557, 0.131, x + sign * 0.058, 0, 0, "x");
    cyl(root, navy, 0.479, 0.154, x + sign * 0.154, 0, 0, "x");
    cyl(root, brass, 0.114, 0.303, x + sign * 0.246, 0, 0, "x", 6);
    const mid = sign < 0 ? body / 2 : link - body / 2;
    cyl(translator, al, 0.407, body, mid, 0, 0, "x");
    for (let i = 0; i < 3; i++)
      ring(
        translator,
        s.iron,
        0.413,
        0.39,
        0.024,
        mid + sign * (0.035 + i * 0.046),
        0,
        0,
        "x",
      );
    cyl(translator, s.orange, 0.394, 0.037, mid + sign * 0.175, 0, 0, "x");
    s.box(root, navy, 0.58, 0.22, 1.035, sign * 2.988, -0.534, 0, 0.038);
    s.rod(
      root,
      steel,
      0.046,
      [head, -0.331, sign * 0.468],
      [end, -0.331, sign * 0.468],
    );
  }
  cyl(translator, steel, 0.074, link, link / 2, 0, 0, "x");
  const field = s.light(0x42d9ac, 0.561);
  const step = (reach + coil) / 8;
  for (let i = 0; i < 8; i++) {
    const x = stator + (i + 0.5) * step;
    for (const [part, start] of [
      [root, Math.PI / 2],
      [cover, -Math.PI / 2],
    ] as const) {
      ring(part, navy, 0.506, 0.241, step * 0.99, x, 0, 0, "x", Math.PI, start);
      for (let j = -2; j <= 2; j++)
        ring(
          part,
          s.copper,
          0.524,
          0.238,
          step * 0.133,
          x + j * step * 0.147,
          0,
          0,
          "x",
          Math.PI,
          start,
        );
    }
    for (const sign of [-1, 1])
      s.box(root, field, step * 0.697, 0.049, 0.101, x, sign * 0.377, 0);
  }
  for (let i = 0; i < 4; i++) {
    cyl(
      translator,
      i % 2 ? s.teal : s.orange,
      0.187,
      coil * 0.242,
      stator - head + ((i + 0.5) * coil) / 4,
      0,
      0,
      "x",
    );
  }
  s.box(root, steel, 6.656, 0.071, 1.283, 0, -0.692, 0, 0.033);
  mark("Combustion", root, head + 0.263, 0, 0);
  mark("Bounce chamber", root, end - 0.432, 0, 0);
  mark("Armature", translator, stator - head + coil / 2, 0, 0.181);
  mark("Generator coils", root, 0.133, 0.516, 0);
  mark("Ports", root, ports + 0.063, 0.46, 0);
  const flow = s.joint(s.guides);
  s.stream(
    flow,
    s.hot,
    [
      [ports + 0.071, 0.212, 0],
      [ports + 0.071, 0.832, 0],
    ],
    3,
    4,
    0.031,
  );
  s.stream(
    flow,
    s.water,
    [
      [ports + 0.071, -0.723, 0],
      [ports + 0.071, -0.157, 0],
    ],
    3,
    4,
    0.031,
  );
  const force = s.arrow(s.guides, s.force, [0, 0, 0], [0, 0, 0], 0.036);
  return s.finish(
    { eye: [0.245, 0.408, 1], detail: [0, 0.094, 0], zoom: 0.475 },
    (phase) => {
      const {
        at,
        open,
        glow,
        burning,
        stiffest,
        softest,
        spring: pressure,
        fast,
        moving,
        run,
      } = freeFrame(p, phase);
      const crown = head + at.x * u;
      translator.position.x = crown;
      burn(head, crown, burning ? 0xff5219 : 0x40bcfa, glow);
      spring(
        crown + link,
        end,
        0x54dfa3,
        0.25 + (0.5 * (pressure - softest)) / Math.max(1, stiffest - softest),
      );
      field.opacity = 0.134 + (0.831 * Math.abs(at.v)) / fast;
      const x = at.x * u - reach / 2;
      force.set([x, 0.759, 0], [x - (at.v * 0.89) / fast, 0.759, 0]);
      flow.visible = moving && open;
      return moving
        ? (run.kind === "runaway" ? "Transient · " : "") +
            (at.x * 1000).toFixed(1) +
            " mm · " +
            at.v.toFixed(1) +
            " m/s"
        : "At rest · No steady cycle";
    },
  );
}
