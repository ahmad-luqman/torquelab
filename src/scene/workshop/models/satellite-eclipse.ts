import {
  earth,
  eclipseState,
} from "../../../sim/workshop/benches/satellite-eclipse";
import { assembly, tau, polar, T, type Params, type Point } from "../assembly";
import { planet, satellite } from "../orbit";

export default function build(p: Params) {
  const s = assembly(),
    { root, guides, mark } = s;
  const data = eclipseState(p),
    r = 1.285,
    path = (r * data.o.radius) / earth.radius_m;
  const centre = s.group(root, "Earth");
  planet(s, centre, r);
  // The marker and orbital arc keep the actual radius ratio. Offset the
  // enlarged spacecraft along its leader to keep the silhouette legible.
  const bus = s.joint(),
    spot = s.joint();
  bus.scale.setScalar(0.289);
  bus.rotation.order = "XYZ";
  bus.rotation.y = -Math.PI / 2;
  bus.rotation.x = -0.819;
  const light = satellite(s, bus, p.area);
  const link = s.movingPart(
    s.cyl(root, s.light(0xa3c8dc, 0.819), 0.009, 1, 0, 0, 0, "y", 12, 0),
  );
  const marker = s.light(0xfde784);
  s.ball(spot, marker, 0.052);
  mark("Satellite (enlarged)", bus, 0, 0.412, 0.003);
  mark("Orbital position", spot);
  mark("Earth", root, -0.343, 0.463, 1.097);
  const track = (phase: number, z = 0) => polar(path, Math.PI + tau * phase, z);
  const gap = data.exit - data.entry;
  for (const [a, b, ink] of [
    [0, data.entry, s.force],
    [data.entry, data.exit, s.water],
    [data.exit, 1, s.force],
  ] as const) {
    s.pipe(
      root,
      ink,
      0.012,
      ...Array.from({ length: 49 }, (_, i) => track(a + ((b - a) * i) / 48)),
    );
  }
  for (const [phase, name] of [
    [data.entry, "Shadow entry"],
    [data.exit, "Shadow exit"],
  ] as const) {
    const point = track(phase);
    s.ball(root, s.cream, 0.049, ...point);
    mark(name, root, ...point);
  }
  const length = 3.432;
  s.ring(
    guides,
    s.light(0x3b669b, 0.22),
    r,
    r - 0.009,
    length,
    length / 2,
    0,
    0,
    "x",
  );
  for (const sign of [-1, 1]) {
    s.rod(
      guides,
      s.light(0x5d97d1, 0.693),
      0.012,
      [0, r * sign, 0],
      [length, r * sign, 0],
    );
  }
  mark("Earth’s shadow", root, 2.827, 0, 0.735);
  for (let i = -2; i <= 2; i++) {
    const y = i * 0.471,
      x = -3.583;
    const route: Point[] = [
      [x, y, 0],
      [-Math.sqrt(r * r - y * y) - 0.162, y, 0],
    ];
    s.arrow(guides, s.force, [x, y, 0], [x + 0.742, y, 0], 0.021);
    s.stream(guides, s.force, route, 2, 6, 0.017, i * 0.047);
  }
  const cold = new T.Color(0x184777),
    hot = new T.Color(0x559fee);
  const ext = path + 0.843;
  return s.finish(
    {
      eye: [-0.522, 0.135, 1],
      focus: [-0.263, 0, 0],
      detail: [0, 0, 0],
      zoom: 0.725,
      envelope: [
        [-ext, 0, 0.468],
        [ext, 0, 0.468],
        [0, ext + 0.37, 0.438],
        [0, -ext - 0.37, 0.438],
      ],
    },
    (phase) => {
      const at = track(phase),
        theta = Math.PI + phase * tau;
      const dark = gap > 0 && phase > data.entry && phase < data.exit;
      const temp = data.panelAt(phase),
        fill = data.chargeAt(phase);
      spot.position.set(...at);
      const point = polar(path + 0.699, theta, 0.189);
      bus.position.set(...point);
      s.span(link, at, point);
      marker.color.setHex(dark ? 0x47dcff : 0xffcb53);
      light.color.copy(dark ? cold : hot);
      return (
        (dark ? "Shadow" : "Sunlit") +
        " · " +
        (temp - 273.15).toFixed(1) +
        " °C · " +
        (100 * fill).toFixed(0) +
        "% charge"
      );
    },
  );
}
