import * as T from "three";
import { vec, type Rig, tau } from "./parts";
import { clamp, rad } from "../sim/common";

// Sample actual curved surfaces instead of projecting a large world-axis
// box. The camera keeps its orbit pivot on the machine. An off-centre
// projection leaves space for controls on narrow screens.
export function cloud(
  rig: Pick<Rig, "root" | "focus" | "envelope">,
  direction: T.Vector3,
) {
  rig.root.updateMatrixWorld(true);
  const z = direction.clone().normalize(),
    x = vec()
      .crossVectors(vec(0, 1, 0), z)
      .normalize(),
    y = vec().crossVectors(z, x);
  const view = new T.Matrix4()
    .makeBasis(x, y, z)
    .setPosition(rig.focus)
    .invert();
  const v = vec(),
    local = new T.Matrix4(),
    world = new T.Matrix4(),
    instance = new T.Matrix4();
  const out: number[] = [];
  function add() {
    v.applyMatrix4(local);
    out.push(v.x, v.y, v.z);
  }
  rig.root.traverseVisible((o) => {
    if (o.userData.sweptRadius) {
      local.multiplyMatrices(view, o.matrixWorld);
      for (let i = 0; i < 64; i++) {
        const a = (i * tau) / 64,
          r = o.userData.sweptRadius + 0.038;
        v.set(0, r * Math.sin(a), r * Math.cos(a));
        add();
      }
    }
    if (
      !(o instanceof T.Mesh) ||
      !o.material.depthTest ||
      o.userData.gasIndex !== undefined
    )
      return;
    const positions = o.geometry.attributes.position;
    const step = Math.max(1, Math.floor(positions.count / 80));
    world.multiplyMatrices(view, o.matrixWorld);
    const n = o instanceof T.InstancedMesh ? o.count : 1;
    for (let i = 0; i < n; i++) {
      if (o instanceof T.InstancedMesh) {
        o.getMatrixAt(i, instance);
        local.multiplyMatrices(world, instance);
      } else local.copy(world);
      for (let k = 0; k < positions.count; k += step) {
        v.fromBufferAttribute(positions, k);
        add();
      }
    }
  });
  // Additional extrema of mechanisms that can extend outside the
  // static envelope between two sampled crank angles.
  local.multiplyMatrices(view, rig.root.matrixWorld);
  for (const pt of rig.envelope ?? []) {
    v.copy(pt);
    add();
  }
  return out;
}

export function fit(
  rig: Rig,
  camera: T.PerspectiveCamera,
  canvas: HTMLCanvasElement,
  direction: T.Vector3,
  pane?: { width: number; height: number },
) {
  const w = pane?.width ?? canvas.clientWidth,
    h = pane?.height ?? canvas.clientHeight;
  if (!w || !h) return rig.size * 2.42;
  const viewport = canvas.parentElement!;
  const rect = canvas.getBoundingClientRect();
  const bounds = (selector: string) =>
    viewport.querySelector(selector)?.getBoundingClientRect();
  const tools = bounds(".tools"),
    map = bounds(".mapButtons"),
    values = bounds(".liveProbe"),
    play = bounds(".playback"),
    status = bounds(".status");
  const machine = viewport
    .closest(".work")
    ?.querySelector(".machine")
    ?.getBoundingClientRect();
  const mobile = window.matchMedia("(max-width:780px)").matches;
  const left =
    pane || mobile
      ? 10
      : Math.max(
          14,
          Math.min(
            0.275 * w,
            Math.max(
              values?.width ? values.right : 0,
              viewport.matches(".void,.steamViewport") || !values?.width
                ? (map?.right ?? 0)
                : 0,
            ) -
              rect.left +
              11,
          ),
        );
  const right =
    pane || mobile
      ? w - 10
      : Math.min(w - 14, (tools?.left ?? rect.right) - rect.left - 12);
  const top = pane
    ? Math.min(38, h * 0.22)
    : Math.max(
        12,
        Math.min(
          h * 0.2,
          ((mobile ? map : machine)?.bottom ?? rect.top) - rect.top + 9,
        ),
      );
  const bottom = pane
    ? h - 9
    : Math.min(
        h - 12,
        (play?.top ?? rect.bottom) - rect.top - 12,
        mobile && status?.height ? status.top - rect.top - 7 : h,
      );
  const focal = (h * 0.5) / Math.tan(camera.fov * 0.5 * rad);
  const points = cloud(rig, direction);
  let d =
    rig.size * 2.31 * (mobile && !pane ? Math.max(1, 1.22 / camera.aspect) : 1);
  let l = 0,
    r = 0,
    t = 0,
    b = 0;
  for (let step = 0; step < 6; step++) {
    l = r = t = b = 0;
    for (let i = 0; i < points.length; i += 3) {
      const scale = focal / Math.max(0.1, d - points[i + 2]);
      const x = points[i] * scale,
        y = -points[i + 1] * scale;
      l = Math.min(x, l);
      r = Math.max(x, r);
      t = Math.min(t, y);
      b = Math.max(b, y);
    }
    const factor = Math.max((r - l) / (right - left), (b - t) / (bottom - top));
    if (factor < 1 || step === 5) break;
    d *= 1 + (factor - 1) * 0.91 + 0.005;
  }
  const cx = clamp(w / 2, left - l, right - r),
    cy = clamp(h / 2, top - t, bottom - b);
  camera.setViewOffset(w, h, w / 2 - cx, h / 2 - cy, w, h);
  return d;
}
