import type { ShaftReading } from "./readingGuide";
import { Range } from "./range";
import { createRoot } from "react-dom/client";
import {
  Activity,
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  useMemo,
} from "react";
import { isLabLink } from "./sim/workshop/link";
import {
  Box,
  Volume2,
  VolumeX,
  ChevronDown,
  Tags,
  Maximize,
  Minimize,
  Scan,
  ScanLine,
  SunMedium,
  Pause,
  Play,
  RotateCcw,
  StepForward,
  Layers,
  Boxes,
  X,
  Camera,
  Mouse,
  Keyboard,
} from "lucide-react";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./style.css";
import type { Overlay } from "./scene/paths";
import { FlowLab } from "./flowLab";
import { FieldLab } from "./fieldLab";
import { Materials } from "./materialLab";
import { Science, Maps, Probe } from "./science";
import { LightingPanel } from "./lightingPanel";
import { baseLight } from "./scene/lighting";
import { Stage } from "./scene/stage";
import type { View } from "./scene/parts";
import {
  defaultRate,
  getMachine,
  aviation,
  space,
  steamEngine,
  combustionEngine,
  electric,
  displacement,
  type Machine,
  type Params,
} from "./sim/catalog";
import { initial, advance, sweep, retune, scrub, holdSpeed } from "./sim/bench";
import { MachineIcon, Modal, Parameters, Telemetry } from "./widgets";
import { concept } from "./spaceData";
import { SpaceIntro, SpaceLab, SpaceLearn } from "./spaceLab";
import { stageForPart } from "./steamData";
import { SteamIntro, SteamLab } from "./steamLab";
import { benchDestination } from "./sim/library";
import { selectBench } from "./benchNavigation";
import {
  guides,
  isAnalysis,
  startGuide,
  type MachineTool,
  type OpenTool,
} from "./sim/activities";
import { historyView, useWorkspaceView, WorkspaceHeader } from "./navigation";
import { Sound } from "./audio";
import { Recorder, type RecordPoint } from "./sim/recorder";
import { History, Dyno, Learn, Readings, partInfo } from "./pages";
import {
  preset,
  encodeExperiment,
  decodeExperiment,
  type Experiment,
} from "./sim/experiment";
import { views, periodDegrees, experiments } from "./sim/registry";
import {
  activeRun,
  pairFor,
  readLocation,
  snapshotExperiment,
  CompareCuts,
  ShareExperiment,
  ShaftControl,
} from "./experimentControls";
import { DrivePanel, DrivePlot } from "./driveLab";
import { nearestMapCell } from "./sim/mapSpec";
import { driveSweep } from "./sim/driveSweep";
import { MapLab, mapSettings } from "./mapLab";
import { RoadLab } from "./roadLab";
import { BalancePanel, BalancePlot } from "./balanceLab";
import { balance } from "./sim/balance";
import { companionFrame, firingComparison } from "./sim/firing";
import { FiringPanel, FiringPlot } from "./firingLab";
import { savedLink, SetupsDialog, useSetups } from "./setups";
import { useWelcome, Welcome } from "./welcome";
const Library = lazy(() => import("./library"));
function App({ initialDialog }: { initialDialog?: MachineTool }) {
  const [startup] = useState(readLocation);
  const [m, setMachine] = useState(() =>
    getMachine(activeRun(startup.experiment).id),
  );
  const [p, assignParams] = useState(() => activeRun(startup.experiment).p);
  const [selection, setSelection] = useState(() =>
    mapSettings(startup.experiment),
  );
  const [road, setRoad] = useState(startup.experiment.road);
  const [reference, pin] = useState(startup.experiment.reference);
  const [crown, setCrown] = useState(startup.experiment.crown);
  const [lab, setLab] = useState(startup.experiment.lab);
  const [weights, setWeights] = useState(startup.experiment.weights);
  const [pair, setPair] = useState(() => pairFor(startup.experiment));
  const [reading, setReading] = useState<ShaftReading>();
  const [fragment, freezeLink] = useState("");
  const [instance, refresh] = useState(0);
  const welcome = useWelcome();
  const [guided, openGuided] = useState(false);
  const activity = pair ? guides.firing.name : lab && guides[lab].name;
  const [page, setPage] = useWorkspaceView(m.name, activity),
    [modal, show] = useState<string>(
      startup.error ? "Invalid experiment" : (initialDialog ?? ""),
    ),
    [play, setPlay] = useState(!location.hash.includes("?") && !startup.error),
    [rate, setRate] = useState(() => defaultRate(m)),
    [audio, toggle] = useState(false);
  const [full, expand] = useState(false),
    [light, setLight] = useState(baseLight),
    [showLight, openLight] = useState(false),
    [labels, label] = useState(false),
    [mode, setMode] = useState<Overlay>(startup.experiment.overlay),
    [physics, togglePanel] = useState(false),
    [part, setPart] = useState(""),
    [unit, setUnit] = useState<number>(),
    [view, setView] = useState<View>(startup.experiment.view);
  const setups = useSetups();
  const { saved } = setups;
  const [error, warn] = useState(startup.error),
    [renderError, fail] = useState(false);
  const [f, update] = useState(() => initial(m, p, startup.experiment)),
    frame = useRef(f);
  const partner = useRef<typeof f | undefined>(undefined);
  const secondMachine = useMemo(
    () => (pair?.dual ? getMachine(pair.other.id) : undefined),
    [pair],
  );
  function partnerState() {
    if (!secondMachine || !pair) return;
    partner.current = companionFrame(
      secondMachine,
      pair.other.p,
      frame.current,
      partner.current,
    );
    return partner.current;
  }
  function paint(animate: boolean) {
    stage.current?.draw(frame.current, animate, partnerState());
  }
  const work = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // On small screens the controls sit below the model. Starting a
    // lesson from there must reveal its heading, not the old scroll offset.
    window.scrollTo(0, 0);
    work.current?.querySelector(".page:not(.trialPage)")?.scrollTo(0, 0);
  }, [page, instance]);
  const canvas = useRef<HTMLCanvasElement>(null),
    layer = useRef<HTMLDivElement>(null),
    stage = useRef<Stage | null>(null),
    sound = useRef<Sound | null>(null);
  const recorder = useRef(new Recorder()),
    [snapshot, capture] = useState<RecordPoint[]>([]);
  const comparison = useMemo(() => {
    if (!pair || f.heldRpm === undefined) return;
    const current = { id: m.id, p };
    return firingComparison(
      pair.second ? pair.other : current,
      pair.second ? current : pair.other,
      f.heldRpm,
    );
  }, [m, p, pair, f.heldRpm]);
  const curve = useMemo(
    () =>
      comparison
        ? comparison.curves[Number(pair!.second)]
        : sweep(m, p, selection.winding),
    [m, p, comparison, pair, selection.winding],
  );
  const drive = useMemo(
    () => (lab === "drive" ? driveSweep(m, p, f.temp, f.heldRpm) : undefined),
    [lab, m, p, f.temp, f.heldRpm],
  );
  const reactions = useMemo(
    () => (lab === "balance" ? balance(m, p, f.heldRpm!, weights) : undefined),
    [lab, m, p, f.heldRpm, weights],
  );
  const trial = lab === "road" || lab === "map";
  const simulator = page === "Simulator";
  const separate = trial && simulator;
  const currentExperiment = (state: typeof f): Experiment => ({
    ...snapshotExperiment(m, p, state, view, mode, pair),
    lab,
    ...(lab === "balance" && weights ? { weights } : {}),
    crown,
    ...(trial && { road, reference, start: undefined }),
    ...(lab === "map"
      ? selection
      : selection.winding !== undefined
        ? { winding: selection.winding }
        : {}),
  });
  const experiment = currentExperiment(f);
  // The chip opens Experiments on Guided once; any other dialog, or the
  // next opening, starts on the usual filter.
  useEffect(() => {
    if (modal !== "Experiments") openGuided(false);
  }, [modal]);
  const close = () => {
    show("");
    warn("");
  };
  function pick(name: string, index?: number) {
    setPart(name);
    setUnit(index);
  }
  function explain(focus?: ShaftReading) {
    setReading(focus);
    show("Measurements");
  }
  function setParams(q: Params) {
    // A paused edit has no subsequent integration step. Publish parameters
    // and the new operating point in one React update, preserving thermal state.
    if (!play || steamEngine(m) || space(m)) {
      frame.current = retune(m, q, frame.current);
      update(frame.current);
    }
    assignParams(q);
  }
  function load(e: Experiment, shared: boolean) {
    const { id, p: q } = activeRun(e);
    const item = getMachine(id);
    frame.current = initial(item, q, e);
    recorder.current.reset(frame.current, q);
    if (defaultRate(item) !== defaultRate(m)) setRate(defaultRate(item));
    setMachine(item);
    assignParams(q);
    update(frame.current);
    partner.current = undefined;
    setPair(pairFor(e));
    setLab(e.lab);
    setWeights(e.weights);
    setRoad(e.road);
    pin(e.reference);
    setCrown(e.crown);
    setSelection(mapSettings(e));
    refresh((v) => v + 1);
    pick("");
    close();
    warn("");
    setView(e.view);
    setMode(e.overlay);
    togglePanel(false);
    openLight(false);
    expand(false);
    setPage(historyView());
    if (shared) {
      setPlay(false);
      toggle(false);
      sound.current?.mute();
    }
  }
  function rememberExperiment() {
    const current = encodeExperiment(currentExperiment(frame.current));
    if (current !== location.hash)
      history.replaceState(history.state, "", current);
  }
  function navigate(e: Experiment, hash = encodeExperiment(e)) {
    // Going back from a point or overlay should restore the actual trial
    // that led there, including an edited cursor or vehicle plan.
    rememberExperiment();
    if (hash !== location.hash) history.pushState(null, "", hash);
    else setPage("Simulator");
    load(e, hash.includes("?"));
  }
  function choose(item: Machine) {
    navigate(preset(item), "#" + item.id);
  }
  function hold(rpm?: number) {
    frame.current = holdSpeed(m, p, frame.current, rpm);
    update(frame.current);
    paint(true);
  }
  function setWinding(winding: number) {
    setPlay(false);
    frame.current = initial(m, p, {
      rpm: frame.current.heldRpm,
      winding,
      angle: frame.current.angle,
    });
    recorder.current.reset(frame.current, p);
    update(frame.current);
    setSelection({ winding });
    paint(true);
  }
  // The ray picker lives as long as the rig. Use the latest control edits
  // when a click in the other pane switches runs.
  const latestSwitch = useRef(switchRun);
  useLayoutEffect(() => {
    latestSwitch.current = switchRun;
  });
  function switchRun(second: boolean) {
    if (!pair || second === pair.second) return;
    const item = getMachine(pair.other.id);
    const next = partnerState();
    partner.current = pair.dual ? frame.current : undefined;
    setPair({ dual: pair.dual, second, other: { id: m.id, p } });
    setMachine(item);
    assignParams(pair.other.p);
    frame.current =
      next ??
      initial(item, pair.other.p, {
        rpm: frame.current.heldRpm,
        angle: frame.current.angle,
      });
    recorder.current.reset(frame.current, pair.other.p);
    update(frame.current);
    pick("");
  }
  function alterCrank(item: Machine) {
    // A stock V6 or V12 can run faster than the custom layout replacing it.
    const rpm = Math.min(item.limit, frame.current.heldRpm!);
    frame.current = holdSpeed(item, p, frame.current, rpm);
    setMachine(item);
    update(frame.current);
    recorder.current.reset(frame.current, p);
  }
  function exitExperiment() {
    navigate({
      ...preset(m, p),
      angle: Math.floor(f.angle),
      view,
      overlay: mode,
      rpm: f.heldRpm,
      winding: selection.winding,
    });
  }
  function share() {
    freezeLink(encodeExperiment(currentExperiment(frame.current)));
    warn("");
    show("Share experiment");
  }
  function listen() {
    if (!sound.current) sound.current = new Sound();
    void sound.current.ctx.resume();
    toggle(!audio);
  }
  useEffect(() => {
    const restore = () => {
      if (isLabLink(location.hash)) return;
      const result = readLocation();
      if (result.error) {
        warn(result.error);
        show("Invalid experiment");
        return;
      }
      load(result.experiment, location.hash.includes("?"));
    };
    window.addEventListener("hashchange", restore);
    return () => window.removeEventListener("hashchange", restore);
  }, [m]);
  const save = () => {
    freezeLink("");
    warn("");
    show("Save setup");
  };
  function reset() {
    partner.current = undefined;
    frame.current = initial(m, p, {
      rpm: frame.current.heldRpm,
      winding: selection.winding,
      crown,
    });
    recorder.current.reset(frame.current, p);
    update(frame.current);
    paint(true);
  }
  const period = periodDegrees(m);
  function step(degrees?: number) {
    setPlay(false);
    const current = frame.current;
    frame.current =
      m.kind === "ramjet" || space(m)
        ? advance(m, p, current, 0.02, rate)
        : scrub(m, current, degrees ?? (current.angle + 5) % period);
    paint(true);
    update(frame.current);
  }
  useEffect(() => {
    if (!canvas.current || !layer.current) return;
    try {
      stage.current = new Stage(canvas.current, layer.current, pick);
    } catch {
      fail(true);
    }
    const visibility = () => {
      if (document.hidden) sound.current?.mute();
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      stage.current?.destroy();
      sound.current?.close();
    };
  }, []);
  useEffect(() => {
    stage.current?.highlight(part, unit);
  }, [part, unit]);
  useEffect(() => {
    stage.current?.configure(light);
  }, [light]);
  // Only the compound engine changes its cylinder proportions with
  // steam state. Other steam controls update the existing rig in place.
  const geometryKey = [
    p.bore,
    p.stroke,
    p.rod,
    p.cr,
    p.pairs,
    p.material,
    p.magnet,
    p.diameter,
    p.ecc,
    p.radius,
    p.width,
    ...(m.kind === "marine"
      ? [p.boiler, p.superheat, p.backP, p.cutoff, p.expansion]
      : []),
  ].join("/");
  const prev = useRef("");
  useEffect(() => {
    const key = m.id + view;
    const switching =
      pair?.dual &&
      stage.current?.peer &&
      stage.current.peer.config.activeB !== pair.second;
    stage.current?.build(
      m,
      p,
      view,
      !switching && key !== prev.current,
      frame.current,
    );
    prev.current = key;
    pick("");
  }, [m, view, geometryKey]);
  useEffect(() => {
    stage.current?.inspect(mode, m, p, view);
    pick("");
  }, [mode, m, view, geometryKey]);
  useEffect(() => {
    if (!secondMachine || !pair?.dual) {
      stage.current?.compare();
      partner.current = undefined;
      return;
    }
    stage.current?.compare({
      machine: secondMachine,
      params: pair.other.p,
      view,
      mode,
      activeB: pair.second,
      select: () => latestSwitch.current(!pair.second),
      frame: partnerState()!,
    });
  }, [pair, secondMachine, view, mode, instance]);
  useEffect(() => {
    if (stage.current) {
      stage.current.labels = labels;
      stage.current.dirty = true;
    }
  }, [labels]);
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (
        modal ||
        separate ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement
      )
        return;
      if (e.key === "Escape") {
        if (showLight) {
          openLight(false);
          return;
        }
        expand(false);
        pick("");
      }
      if (e.code === "Space" && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        setPlay((v) => !v);
      }
      if (e.key === ".") step();
      if (e.key === "r") reset();
      if (e.key === "l") label((v) => !v);
      if (e.key === "?") show("Keyboard shortcuts");
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  });
  useEffect(() => {
    if (separate) {
      sound.current?.mute();
      return;
    }
    if (stage.current) stage.current.params = p;
    if (!play) {
      update(frame.current);
      paint(true);
    }
    // Apply the same added shaft inertia as the balance experiment's
    // speed-ripple trace, without changing any saved engine control.
    const runningParams = reactions?.added_kgm2
      ? { ...p, inertia: p.inertia + reactions.added_kgm2 }
      : p;
    let id = 0,
      last = performance.now(),
      report = 0;
    const tick = (t: number) => {
      const dt = Math.max(0, Math.min(0.1, (t - last) / 1000));
      last = t;
      if (play)
        frame.current = advance(m, runningParams, frame.current, dt, rate);
      recorder.current.add(frame.current, p);
      if (simulator) paint(play);
      if (t - report > 65) {
        report = t;
        if (play) update(frame.current);
        sound.current?.update(
          m,
          p,
          frame.current.r,
          (play || (!!pair && simulator)) &&
            audio &&
            !space(m) &&
            !document.hidden,
          frame.current.angle,
        );
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [
    m,
    p,
    play,
    rate,
    audio,
    page,
    pair,
    f.heldRpm,
    instance,
    separate,
    reactions,
  ]);
  function screenshot() {
    if (stage.current) {
      paint(true);
      const a = document.createElement("a");
      a.href = canvas.current!.toDataURL();
      a.download = (pair?.dual ? "comparison" : m.id) + "-" + view + ".png";
      a.click();
    }
  }
  const desc =
    m.kind === "newcomen"
      ? p.rate + " cycles/min  ·  " + p.lift + " m lift"
      : steamEngine(m)
        ? p.boiler +
          " bar abs  ·  " +
          (f.r.steam!.inlet.T - 273.15).toFixed(0) +
          "°C"
        : space(m)
          ? concept(m).source + "  ·  Vacuum"
          : combustionEngine(m)
            ? displacement(m, p).toFixed(1) +
              " L  ·  " +
              (m.kind === "diesel"
                ? "Diesel"
                : ["Gasoline", "Ethanol", "Methane", "Hydrogen"][p.fuel]) +
              (m.kind === "rotary" ? "  ·  Rotary" : "  ·  4-stroke")
            : electric(m)
              ? p.voltage +
                " V  ·  " +
                (m.kind === "dc" ? "Brushed" : p.pairs * 2 + " poles")
              : aviation(m)
                ? "Mach " +
                  p.mach.toFixed(
                    Math.abs(p.mach * 100 - Math.round(p.mach * 100)) < 1e-8
                      ? 2
                      : 6,
                  ) +
                  "  ·  " +
                  p.alt +
                  " m"
                : "Helium  ·  " + p.charge + " bar";
  const shared = { m, p, f, curve };
  const sciencePage = () => {
    close();
    expand(false);
    setPage("Analysis");
  };
  const lesson = () => {
    expand(false);
    setPage("Learn");
  };
  return (
    <div className={"app " + (full ? "expanded" : "")}>
      <WorkspaceHeader
        page={page}
        change={(next) => {
          if (next === "Simulator" && activity) exitExperiment();
          else setPage(next);
        }}
        activity={activity}
        resume={() => setPage("Simulator")}
        open={show}
        share={share}
        setups={() => {
          freezeLink("");
          warn("");
          show("Saved setups");
        }}
      >
        <button
          disabled={space(m) || separate}
          title={
            separate
              ? "Sound unavailable during a batch experiment"
              : space(m)
                ? "Vacuum · no external sound"
                : audio
                  ? "Mute sound"
                  : "Enable sound"
          }
          className={audio && !space(m) ? "on" : ""}
          onClick={listen}
        >
          {audio && !space(m) ? <Volume2 /> : <VolumeX />}
        </button>
        <button
          className="shortcuts"
          title="Keyboard shortcuts"
          onClick={() => show("Keyboard shortcuts")}
        >
          <Keyboard />
        </button>
      </WorkspaceHeader>
      <main>
        <div className={separate ? "work trialWorkspace" : "work"} ref={work}>
          <div
            className={"stageArea " + (!simulator || separate ? "hidden" : "")}
          >
            <div
              className={
                space(m)
                  ? "viewport void"
                  : steamEngine(m)
                    ? "viewport steamViewport"
                    : pair?.dual
                      ? "viewport paired" + (pair.second ? " activeB" : "")
                      : "viewport"
              }
            >
              <div className="floor"></div>
              <div className="shadow"></div>
              <canvas
                ref={canvas}
                aria-label={
                  pair?.dual
                    ? "Synchronized 3D engines A and B"
                    : "3D machine assembly"
                }
              />
              {pair?.dual && comparison && (
                <div className="paneNames">
                  {[experiment.a, experiment.b!].map((run, i) => (
                    <button
                      key={i}
                      aria-pressed={pair.second === !!i}
                      onClick={() => switchRun(!!i)}
                      title={
                        "Select run " +
                        (i ? "B" : "A") +
                        " for inspection and sound"
                      }
                    >
                      <b>{i ? "B" : "A"}</b>
                      <span>{getMachine(run.id).name}</span>
                      <em>{Math.floor(f.angle)}°</em>
                    </button>
                  ))}
                </div>
              )}
              {renderError && (
                <p className="no3d">
                  WebGL 2 is unavailable. The solver, dyno and data tools remain
                  active.
                </p>
              )}
              <div
                ref={layer}
                className={"labels " + (labels ? "visible" : "")}
              />
              <Maps
                {...shared}
                mode={mode}
                change={setMode}
                inspect={() => {
                  expand(false);
                  togglePanel(true);
                }}
              />
              <div className="views">
                {views.map((s, i) => {
                  const Icon = [Layers, Box, Boxes][i];
                  return (
                    <button
                      className={s === view ? "current" : ""}
                      key={s}
                      onClick={() => setView(s)}
                      title={s}
                    >
                      <Icon />
                      <span>{s}</span>
                    </button>
                  );
                })}
              </div>
              {showLight && (
                <LightingPanel
                  light={light}
                  set={setLight}
                  close={() => openLight(false)}
                />
              )}
              <div className="tools">
                <button
                  title="Reset camera"
                  onClick={() => stage.current?.home()}
                >
                  <Scan />
                </button>
                <button
                  title="Axial view"
                  onClick={() => stage.current?.axial(m)}
                >
                  <ScanLine />
                </button>
                <button
                  className={labels ? "on" : ""}
                  title="Part labels (L)"
                  onClick={() => label(!labels)}
                >
                  <Tags />
                </button>
                <button
                  title="Lighting and quality"
                  aria-expanded={showLight}
                  className={showLight ? "on" : ""}
                  onClick={() => openLight(!showLight)}
                >
                  <SunMedium />
                </button>
                <button title="Save transparent PNG" onClick={screenshot}>
                  <Camera />
                </button>
                <button
                  title={full ? "Exit focus mode" : "Focus mode"}
                  onClick={() => expand(!full)}
                >
                  {full ? <Minimize /> : <Maximize />}
                </button>
              </div>
              {welcome.open && !activity && (
                <Welcome
                  start={() => {
                    welcome.done();
                    openGuided(true);
                    show("Experiments");
                  }}
                  dismiss={welcome.done}
                />
              )}
              <div className="status">
                <i className={play ? "" : "paused"} />
                {play ? "Running" : "Paused"}
                {f.heldRpm !== undefined && (
                  <b>
                    Held ·{" "}
                    {f.heldRpm.toLocaleString("en-US", {
                      maximumFractionDigits: 1,
                    })}{" "}
                    rpm
                  </b>
                )}
                {f.r.warning && <span>{f.r.warning}</span>}
              </div>
              <div className="playback">
                <button title="Restart" onClick={reset}>
                  <RotateCcw />
                </button>
                <button
                  className="transport"
                  title={play ? "Pause" : "Play"}
                  onClick={() => setPlay(!play)}
                >
                  {play ? (
                    <Pause fill="currentColor" />
                  ) : (
                    <Play fill="currentColor" />
                  )}
                </button>
                <button
                  title={
                    space(m)
                      ? "Step particles"
                      : m.kind === "ramjet"
                        ? "Step flow"
                        : "Step 5°"
                  }
                  onClick={() => step()}
                >
                  <StepForward />
                </button>
                <div className="divider" />
                {!play && m.kind !== "ramjet" && !space(m) ? (
                  <label className="scrub">
                    <Range
                      aria-label={
                        m.kind === "newcomen" ? "Cycle phase" : "Shaft angle"
                      }
                      min={0}
                      max={period - 1}
                      value={Math.floor(f.angle % period)}
                      onChange={(e) => step(+e.target.value)}
                    />
                    {Math.floor(f.angle % period)}°
                  </label>
                ) : (
                  <label
                    title={
                      space(m)
                        ? "Particle animation speed"
                        : m.kind === "newcomen"
                          ? "Visual pump speed"
                          : "Visual shaft speed"
                    }
                  >
                    <select
                      aria-label={
                        space(m)
                          ? "Particle animation speed"
                          : m.kind === "newcomen"
                            ? "Visual pump speed"
                            : "Visual shaft speed"
                      }
                      value={rate}
                      onChange={(e) => setRate(+e.target.value)}
                    >
                      {[256, 128, 64, 32, 16, 8, 4, 2, 1].map((n) => (
                        <option key={n} value={1 / n}>
                          {space(m)
                            ? (64 / n).toString()
                            : n === 1
                              ? "1"
                              : "1/" + n}
                          ×
                        </option>
                      ))}
                    </select>
                    <ChevronDown />
                  </label>
                )}
              </div>
              <div className="orbitHint">
                <Mouse />
                Drag to orbit
              </div>
            </div>
            {part && (
              <div className="part">
                <button title="Dismiss" onClick={() => pick("")}>
                  <X />
                </button>
                <b>{part}</b>
                <p>{partInfo(part, m)}</p>
                <Probe {...shared} part={part} unit={unit} />
                {steamEngine(m) && (
                  <button
                    className="text inspectUnit"
                    onClick={() => show("Steam cycle")}
                  >
                    Explore steam <ScanLine />
                  </button>
                )}
                {unit !== undefined && combustionEngine(m) && (
                  <button
                    className="text inspectUnit"
                    onClick={() => show("Gas flow analysis")}
                  >
                    Explore {m.kind === "rotary" ? "rotor" : "cylinder"}{" "}
                    {unit + 1} <ScanLine />
                  </button>
                )}
              </div>
            )}
          </div>
          <button
            className="machine"
            onClick={() => show("Machines")}
            title="Change machine"
            aria-haspopup="dialog"
          >
            <div>
              <MachineIcon m={m} />
            </div>
            <span>
              {m.name}
              <small>{desc}</small>
            </span>
            <ChevronDown />
          </button>
          {/* A short visit to Analysis or Learn should keep the plot selection,
              imported measurements and unfinished edits. Hidden activities
              suspend effects such as playback and calculation workers. */}
          {activity && (
            <Activity mode={simulator ? "visible" : "hidden"}>
              {lab === "map" ? (
                <MapLab
                  key={instance}
                  input={experiment}
                  change={(values) =>
                    setSelection((old) => ({ ...old, ...values }))
                  }
                  share={share}
                  exit={exitExperiment}
                  open={(e) => navigate(e)}
                />
              ) : lab === "road" ? (
                <RoadLab
                  key={instance}
                  input={experiment}
                  update={setRoad}
                  pin={pin}
                  map={() => navigate({ ...experiment, lab: "map" })}
                  set={setParams}
                  share={share}
                  exit={exitExperiment}
                />
              ) : drive ? (
                <DrivePlot
                  key={instance}
                  e={experiment}
                  rows={drive}
                  hold={hold}
                />
              ) : reactions ? (
                <BalancePlot
                  key={instance}
                  data={reactions}
                  e={experiment}
                  select={step}
                />
              ) : comparison ? (
                <FiringPlot
                  key={instance}
                  data={comparison}
                  e={experiment}
                  select={step}
                  switchRun={switchRun}
                  toggleDual={() =>
                    setPair((run) =>
                      run ? { ...run, dual: run.dual ? undefined : 1 } : run,
                    )
                  }
                />
              ) : null}
            </Activity>
          )}
          {simulator ? (
            !activity && (
              <Telemetry
                history={() => {
                  capture(recorder.current.rows.slice());
                  show("Run history");
                }}
                {...shared}
                open={explain}
              />
            )
          ) : space(m) ? (
            page === "Analysis" ? (
              <SpaceLab
                key={m.id}
                {...shared}
                saved={saved}
                save={save}
                set={setParams}
              />
            ) : (
              <SpaceLearn
                key={m.id}
                {...shared}
                choose={choose}
                lab={sciencePage}
              />
            )
          ) : page === "Analysis" ? (
            <Dyno {...shared} saved={saved} save={save} />
          ) : (
            <Learn
              {...shared}
              select={step}
              close={() => (trial ? exitExperiment() : setPage("Simulator"))}
            />
          )}
        </div>
        {separate ? null : simulator && drive ? (
          <DrivePanel
            key={instance}
            m={m}
            p={p}
            e={experiment}
            f={f}
            rows={drive}
            hold={hold}
            set={setParams}
            winding={setWinding}
            share={share}
            map={() =>
              navigate({
                ...preset(m, p),
                lab: "map",
                cell: nearestMapCell(m, p, f.heldRpm),
                winding: Math.max(-30, Math.min(220, Math.round(f.temp))),
              })
            }
            exit={exitExperiment}
          />
        ) : simulator && reactions ? (
          <BalancePanel
            key={instance}
            m={m}
            p={p}
            data={reactions}
            e={experiment}
            weights={setWeights}
            alter={alterCrank}
            set={setParams}
            hold={hold}
            share={share}
            exit={exitExperiment}
          />
        ) : simulator && comparison ? (
          <FiringPanel
            key={instance}
            result={f.r}
            explain={(second, focus) => {
              switchRun(second);
              explain(focus);
            }}
            data={comparison}
            e={experiment}
            change={setParams}
            audio={audio}
            listen={listen}
            hold={hold}
            share={share}
            inspect={(second) => {
              switchRun(second);
              setMode("Thermal");
              setPlay(false);
            }}
            exit={exitExperiment}
          />
        ) : (
          <Parameters
            speedControl={
              !pair &&
              !lab &&
              experiments(m).shaft && (
                <ShaftControl
                  m={m}
                  rpm={f.heldRpm}
                  speed={f.r.rpm}
                  set={hold}
                />
              )
            }
            held={f.heldRpm !== undefined}
            intro={
              steamEngine(m) ? (
                <SteamIntro
                  m={m}
                  learn={lesson}
                  open={() => show("Steam cycle")}
                />
              ) : (
                space(m) && (
                  <SpaceIntro m={m} learn={lesson} lab={sciencePage} />
                )
              )
            }
            physics={
              physics && (
                <Science
                  m={m}
                  p={p}
                  f={f}
                  lab={sciencePage}
                  compare={() => show("Compare materials")}
                  probe={() => show("Air gap field")}
                  flow={() =>
                    show(steamEngine(m) ? "Steam cycle" : "Gas flow analysis")
                  }
                  set={setParams}
                />
              )
            }
            togglePanel={togglePanel}
            angle={f.angle}
            m={m}
            p={p}
            set={setParams}
            save={save}
          />
        )}
      </main>
      {modal === "Machines" || modal === "Experiments" ? (
        <Suspense
          fallback={
            <Modal title="Library" close={close}>
              <div role="status">Loading…</div>
            </Modal>
          }
        >
          <Library
            initial={modal}
            filter={guided && modal === "Experiments" ? "Guided" : undefined}
            current={m}
            params={p}
            close={close}
            choose={(item, params) => {
              if (params) navigate(preset(item, params));
              else if (item.id === m.id && !activity) {
                close();
                setPage("Simulator");
              } else choose(item);
            }}
            openBench={(item, view) => {
              rememberExperiment();
              selectBench(benchDestination(item, view));
            }}
            openGuide={(id) => {
              welcome.done();
              navigate(
                startGuide(id, { machine: m, params: p, frame: frame.current }),
              );
            }}
            openTool={(name, target) => {
              if (target.id !== m.id) navigate(preset(target));
              if (isAnalysis(name)) sciencePage();
              else show(name);
            }}
          />
        </Suspense>
      ) : modal === "Saved setups" || modal === "Save setup" ? (
        <SetupsDialog
          list={setups}
          machine={m.name}
          naming={modal === "Save setup"}
          current={(name) =>
            fragment
              ? savedLink(name, fragment)
              : activity
                ? savedLink(
                    name,
                    encodeExperiment(currentExperiment(frame.current)),
                  )
                : { name, id: m.id, p }
          }
          load={(link) => {
            if (isLabLink(link)) {
              rememberExperiment();
              location.hash = link;
            } else navigate(decodeExperiment(link), link);
          }}
          close={close}
        />
      ) : (
        modal && (
          <Modal
            title={modal}
            close={close}
            wide={
              modal === "Run history" ||
              modal === "Air gap field" ||
              modal === "Steam cycle" ||
              modal === "Gas flow analysis" ||
              modal === "Compare materials" ||
              modal === "Measurements"
            }
          >
            {modal === "Compare your own cuts" && (
              <CompareCuts
                m={m}
                p={p}
                frame={f}
                saved={saved}
                open={(e) => navigate(e)}
              />
            )}
            {modal === "Share experiment" && (
              <ShareExperiment
                fragment={fragment}
                save={() => {
                  show("Save setup");
                }}
              />
            )}
            {modal === "Invalid experiment" && (
              <div>
                Unable to open this link. Check the inputs below or select a
                machine to continue.
              </div>
            )}
            {modal === "Run history" && <History rows={snapshot} m={m} />}
            {modal === "Gas flow analysis" && (
              <FlowLab
                {...shared}
                start={
                  m.kind === "rotary"
                    ? (unit ?? 0) * 3 +
                      (part.startsWith("Working gas ")
                        ? "ABC".indexOf(part.slice(-1))
                        : 0)
                    : unit
                }
                inspect={(angle) => {
                  setPage("Simulator");
                  setMode(m.kind === "stirling" ? "Gas flow" : "Airflow");
                  step(angle);
                  pick("");
                  close();
                  canvas.current?.scrollIntoView({ block: "nearest" });
                }}
              />
            )}
            {modal === "Steam cycle" && (
              <SteamLab
                {...shared}
                tune={setParams}
                start={stageForPart(part)}
                inspect={(angle, overlay = "Steam flow") => {
                  setPage("Simulator");
                  setMode(overlay);
                  step(angle);
                  pick("");
                  close();
                  canvas.current?.scrollIntoView({ block: "nearest" });
                }}
              />
            )}
            {modal === "Air gap field" && <FieldLab {...shared} />}
            {modal === "Compare materials" && (
              <Materials
                {...shared}
                apply={(material) => {
                  setParams({ ...p, material });
                  close();
                }}
              />
            )}
            {modal === "Measurements" && (
              <Readings
                {...shared}
                focus={reading}
                select={step}
                close={close}
              />
            )}
            {modal === "Keyboard shortcuts" && (
              <div className="keys">
                {[
                  ["Space", "Pause or resume"],
                  [".", "Advance shaft by 5°"],
                  ["R", "Restart simulation"],
                  ["L", "Toggle part labels"],
                  ["Esc", "Exit focus mode"],
                  ["/", "Search the library"],
                  ["?", "Show shortcuts"],
                ].map(([key, text]) => (
                  <div key={key}>
                    <kbd>{key}</kbd>
                    {text}
                  </div>
                ))}
                <p>
                  Drag the model to orbit. Scroll or pinch to zoom. Click a
                  component to inspect it. The speed selector slows the
                  displayed shaft while the bench and audio run at normal speed.
                </p>
              </div>
            )}
            {error && <p>{error}</p>}
          </Modal>
        )
      )}
    </div>
  );
}
// Workshop benches have their own page and never load the 3D stage state.
// Load it outside Suspense: React holds content revealed after a fallback
// for up to 300 ms, which left a bench link blank for that long.
type WorkshopPage = typeof import("./workshop").default;
let workshopPage: WorkshopPage | undefined;
const loadWorkshop = () =>
  import("./workshop").then((m) => (workshopPage = m.default));
if (isLabLink(location.hash)) void loadWorkshop();
function Root() {
  const [{ lab, initialDialog }, setRoute] = useState<{
    lab: boolean;
    initialDialog?: MachineTool;
  }>(() => ({ lab: isLabLink(location.hash) }));
  const [Workshop, setWorkshop] = useState(() => workshopPage);
  useEffect(() => {
    if (lab && !Workshop) void loadWorkshop().then((w) => setWorkshop(() => w));
  }, [lab, Workshop]);
  useEffect(() => {
    const route = () => setRoute({ lab: isLabLink(location.hash) });
    window.addEventListener("hashchange", route);
    return () => window.removeEventListener("hashchange", route);
  }, []);
  // Workshop uses a separate stage. Switch once and open the selected
  // tool on its example, without an intermediate history entry.
  const openTool: OpenTool = (name, target) => {
    const analysis = isAnalysis(name);
    history.pushState(
      analysis ? { torqueView: "Analysis" } : null,
      "",
      encodeExperiment(preset(target)),
    );
    setRoute({ lab: false, initialDialog: analysis ? undefined : name });
  };
  if (lab) return Workshop ? <Workshop openTool={openTool} /> : null;
  return <App initialDialog={initialDialog} />;
}
createRoot(document.getElementById("root")!).render(<Root />);
// The built app keeps working without a network after one visit.
if (import.meta.env.PROD && "serviceWorker" in navigator)
  void navigator.serviceWorker
    .register(import.meta.env.BASE_URL + "sw.js")
    .catch(() => undefined);
