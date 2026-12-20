import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { RotateCcw, Tags, ZoomIn } from "lucide-react";
import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { studio, dispose } from "./scene/parts";
import { placeLabels } from "./scene/labels";
import { baseLight, LightingRig } from "./scene/lighting";
import { modelFov, type BenchScene, type Build } from "./scene/workshop/scene";
import type { Bench, Params } from "./sim/workshop/types";

const builders = import.meta.glob<{ default: Build }>(
  "./scene/workshop/models/*.ts",
);

function mount(
  canvas: HTMLCanvasElement,
  labels: HTMLDivElement,
  caption: HTMLDivElement,
) {
  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
  });
  const scene = new T.Scene();
  const env = studio();
  scene.environment = env;
  const camera = new T.PerspectiveCamera(modelFov, 1, 0.05, 140);
  const lighting = new LightingRig(scene);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  lighting.apply({ ...baseLight, quality: "Fast", ev: 0.35 }, renderer);
  lighting.key.shadow.camera.left = -6;
  lighting.key.shadow.camera.right = 6;
  lighting.key.shadow.camera.updateProjectionMatrix();
  const orbit = new OrbitControls(camera, canvas);
  orbit.enablePan = false;
  let homeDistance = 0,
    ready = false,
    inside = true;
  let rig: BenchScene | undefined;
  const render = () => {
    if (!rig || !ready || !inside) return;
    renderer.render(scene, camera);
    if (
      labels.childElementCount === rig.labels.size &&
      rig.labels.size &&
      labels.classList.contains("visible")
    )
      placeLabels(rig, camera, labels);
  };
  function frame(close: boolean, part?: T.Object3D) {
    if (!rig || !homeDistance) return;
    if (part) part.getWorldPosition(orbit.target);
    else orbit.target.copy(close ? rig.detail : rig.focus);
    camera.position
      .copy(orbit.target)
      .addScaledVector(
        close ? rig.closeDirection : rig.direction,
        homeDistance * (close ? rig.zoom : 1),
      );
    orbit.update();
    render();
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!rig || !w || !h) return;
    const prev = homeDistance;
    camera.aspect = w / h;
    homeDistance = rig.distance(camera.aspect);
    orbit.minDistance = Math.max(0.4, homeDistance * 0.1);
    orbit.maxDistance = homeDistance * 3;
    renderer.setPixelRatio(Math.min(2, Math.max(1.25, devicePixelRatio)));
    renderer.setSize(w, h, false);
    camera.updateProjectionMatrix();
    if (!prev) frame(false);
    else
      camera.position
        .sub(orbit.target)
        .multiplyScalar(homeDistance / prev)
        .add(orbit.target);
    ready = true;
    render();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  const visible = new IntersectionObserver((entries) => {
    inside = entries[0].isIntersecting;
    render();
  });
  visible.observe(canvas);
  orbit.addEventListener("change", render);
  return {
    configure(build: Build, p: Params, id: string) {
      if (rig?.configure) {
        rig.configure(p);
        return rig;
      }
      const next = build(p, id);
      if (rig) {
        scene.remove(rig.root);
        dispose(rig.root);
        const shift = next.focus.clone().sub(rig.focus);
        camera.position.add(shift);
        orbit.target.add(shift);
      }
      rig = next;
      scene.add(rig.root);
      resize();
      return rig;
    },
    draw(phase: number, alternate: boolean) {
      if (!rig) return;
      const message = rig.update(phase, alternate) || "";
      if (message !== caption.textContent) caption.textContent = message;
      render();
    },
    frame,
    dispose() {
      ready = false;
      visible.disconnect();
      observer.disconnect();
      orbit.removeEventListener("change", render);
      orbit.dispose();
      if (rig) dispose(rig.root);
      lighting.dispose();
      env.dispose();
      renderer.dispose();
      // Browsers limit concurrent WebGL contexts. A long picker session
      // should release each detached canvas without waiting for GC.
      queueMicrotask(() => {
        if (!canvas.isConnected) renderer.forceContextLoss();
      });
    },
  };
}

export default function BenchModel({
  bench,
  p,
  phase,
}: {
  bench: Bench;
  p: Params;
  phase: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const caption = useRef<HTMLDivElement>(null);
  const viewer = useRef<ReturnType<typeof mount> | null>(null);
  const [alternate, toggle] = useState(false);
  const [labelled, label] = useState(false);
  const [error, report] = useState("");
  const [build, loaded] = useState<Build>();
  const [scene, show] = useState<BenchScene>();
  useEffect(() => {
    let current = true;
    const load =
      bench.family === "Marine"
        ? () => import("./scene/workshop/vesselScene")
        : builders["./scene/workshop/models/" + bench.id + ".ts"];
    if (!load) {
      report("This model is unavailable.");
      return;
    }
    void load()
      .then((module) => {
        if (current) loaded(() => module.default);
      })
      .catch(() => {
        if (current) report("The 3D model could not load.");
      });
    return () => {
      current = false;
    };
  }, [bench]);
  useLayoutEffect(() => {
    if (!build || !canvas.current || !layer.current || !caption.current) return;
    if (
      !canvas.current.getContext("webgl2", { alpha: true, antialias: true })
    ) {
      report("WebGL 2 is unavailable.");
      return;
    }
    const stage = mount(canvas.current, layer.current, caption.current);
    viewer.current = stage;
    return () => {
      viewer.current = null;
      stage.dispose();
    };
  }, [build]);
  useLayoutEffect(() => {
    if (build && viewer.current)
      show(viewer.current.configure(build, p, bench.id));
  }, [bench, build, p]);
  useLayoutEffect(() => {
    viewer.current?.draw(phase, alternate);
  }, [phase, p, scene, alternate, labelled]);
  return error ? (
    <p role="status" className="benchWarning">
      {error} Select Diagram to keep exploring.
    </p>
  ) : (
    <div className="vesselView">
      <div className="modelStage">
        {!build && <div role="status">Loading model…</div>}
        {build && (
          <canvas
            ref={canvas}
            aria-label={bench.name + " 3D model"}
            role="img"
            onDoubleClick={() => viewer.current?.frame(false)}
          />
        )}
        <div ref={layer} className={"labels" + (labelled ? " visible" : "")}>
          {scene &&
            [...scene.labels].map(([name, part]) => (
              <button
                key={name}
                title={"Inspect " + name}
                onClick={() => viewer.current?.frame(true, part)}
              >
                {name}
              </button>
            ))}
        </div>
      </div>
      {scene && (
        <div className="vesselTools">
          {scene.toggle && (
            <button onClick={() => toggle(!alternate)} aria-pressed={alternate}>
              {scene.toggle[alternate ? 1 : 0]}
            </button>
          )}
          {!!scene.labels.size && (
            <button
              title="Part labels"
              aria-label="Part labels"
              aria-pressed={labelled}
              onClick={() => label(!labelled)}
            >
              <Tags />
            </button>
          )}
          <button
            title="Inspect machinery"
            aria-label="Inspect machinery"
            onClick={() => {
              toggle(false);
              viewer.current?.frame(true);
            }}
          >
            <ZoomIn />
          </button>
          <button
            title="Reset camera"
            aria-label="Reset camera"
            onClick={() => viewer.current?.frame(false)}
          >
            <RotateCcw />
          </button>
        </div>
      )}
      {scene?.trace && !labelled && (
        <div className="modelTrace">
          <span>{scene.trace.label}</span>
          <svg viewBox="-4 0 168 52" aria-hidden="true">
            <polyline
              points={scene.trace.points}
              fill="none"
              stroke="#70c9ff"
              strokeWidth="1.8"
            />
            <path d={`M${160 * phase} 0v52`} stroke="#bbcfdd" />
            <circle
              cx={160 * phase}
              cy={scene.trace.height(phase)}
              r="3.6"
              fill="#ffca5b"
            />
          </svg>
        </div>
      )}
      <div ref={caption} className="modelCaption" />
      <div className="vesselHint">Drag to orbit · Pinch or scroll to zoom</div>
    </div>
  );
}
