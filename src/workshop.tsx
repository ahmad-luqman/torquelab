import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useState,
  useLayoutEffect,
  useRef,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  ArrowUpRight,
  Box,
  Check as Pass,
  Download,
  BookmarkPlus,
  ChevronDown,
  Pause,
  Play,
  TriangleAlert,
  X as Fail,
} from "lucide-react";
import { getMachine, type Machine } from "./sim/catalog";
import { startGuide, type GuideId, type OpenTool } from "./sim/activities";
import { useWorkspaceView, WorkspaceHeader } from "./navigation";
import type { LibraryMode } from "./sim/discovery";
import Library from "./library";
import { readBenchLink, type BenchPageData } from "./benchLoader";
import { selectBench, startPaused } from "./benchNavigation";
import { ShareActions, SetupsDialog, savedBench, useSetups } from "./setups";
import { clamp } from "./sim/common";
import { encodeExperiment, preset } from "./sim/experiment";
import {
  benchDestination,
  type BenchEntry,
  type LibraryView,
} from "./sim/library";
import benches from "virtual:workshop-catalog";
import { encodeLab, type LabLink } from "./sim/workshop/codec";
import { has3DModel, isLabLink, labPrefix } from "./sim/workshop/link";
import { plotTable } from "./sim/workshop/report";
import {
  benchDefaults,
  type Bench,
  type Params,
  type Plot,
  type Shape,
  type Tone,
  type Vec,
} from "./sim/workshop/types";
import { Adjustment, csv, fmt, Modal, InspectorHeader } from "./widgets";
import { Predict } from "./predict";
import { Range } from "./range";
import { TracePlot } from "./tracePlot";
import "./workshop.css";

const tones: Record<Tone, string> = {
  metal: "#aeb6c4",
  dark: "#2a2f38",
  accent: "#ff713e",
  hot: "#ff5a4f",
  cool: "#4fc3ff",
  fluid: "#3fa9f5",
  gas: "#b191ff",
  force: "#ffd166",
  field: "#43d7a0",
  good: "#43d7a0",
  muted: "#8b93a3",
};

const at = ([x, y]: Vec) => x.toFixed(2) + "," + (-y).toFixed(2);

function Drawn({ shape: s }: { shape: Shape }) {
  if (s.type === "circle")
    return (
      <circle
        cx={s.at[0]}
        cy={-s.at[1]}
        r={Math.max(0, s.r)}
        fill={s.fill ? tones[s.fill] : "none"}
        stroke={s.stroke ? tones[s.stroke] : "none"}
        strokeWidth={s.width ?? 1}
        opacity={s.opacity}
      />
    );
  if (s.type === "text")
    return (
      <text
        x={s.at[0]}
        y={-s.at[1]}
        fontSize={s.size ?? 5}
        textAnchor={s.anchor ?? "middle"}
        fill={tones[s.tone ?? "muted"]}
      >
        {s.text}
      </text>
    );
  if (s.type === "arrow") {
    const [x1, y1] = s.from,
      [x2, y2] = s.to;
    const length = Math.hypot(x2 - x1, y2 - y1);
    const color = tones[s.tone ?? "force"];
    if (length < 0.5) return null;
    const ux = (x2 - x1) / length,
      uy = (y2 - y1) / length;
    const head = Math.min(4, length * 0.45);
    const base: Vec = [x2 - ux * head, y2 - uy * head];
    return (
      <g>
        <path
          d={`M${at(s.from)}L${at(base)}`}
          stroke={color}
          strokeWidth={1.3}
        />
        <polygon
          fill={color}
          points={[
            s.to,
            [base[0] - uy * head * 0.45, base[1] + ux * head * 0.45] as Vec,
            [base[0] + uy * head * 0.45, base[1] - ux * head * 0.45] as Vec,
          ]
            .map(at)
            .join(" ")}
        />
        {s.label && (
          <text
            x={x2 + ux * 3 - uy * 3}
            y={-(y2 + uy * 3 + ux * 3)}
            fontSize={4.5}
            textAnchor="middle"
            fill={color}
          >
            {s.label}
          </text>
        )}
      </g>
    );
  }
  return (
    <path
      d={"M" + s.points.map(at).join("L") + (s.closed ? "Z" : "")}
      fill={s.fill ? tones[s.fill] : "none"}
      stroke={s.stroke ? tones[s.stroke] : "none"}
      strokeWidth={s.width ?? 1}
      strokeDasharray={s.dash ? "3 2.4" : undefined}
      strokeLinejoin="round"
      strokeLinecap="round"
      opacity={s.opacity}
    />
  );
}

const BenchModel = lazy(() => import("./benchModel"));
function Schematic({
  bench,
  p,
  paused,
  visible,
  model,
  setModel,
}: {
  bench: Bench;
  p: Params;
  paused: boolean;
  visible: boolean;
  model: boolean;
  setModel: (value: boolean) => void;
}) {
  const [phase, setPhase] = useState(0);
  const [play, setPlay] = useState(!paused);
  const period = useMemo(
    () => bench.cyclePeriod?.(p) ?? bench.period_s ?? 4,
    [bench, p],
  );
  useEffect(() => {
    if (!play || !visible) return;
    let frame = 0,
      last = performance.now();
    const tick = (now: number) => {
      // A frame can start before this effect mounts. Never feed a negative
      // phase to diagrams that use it to index a stored time series.
      const elapsed = clamp((now - last) / 1000, 0, 0.1);
      last = now;
      setPhase((v) => (v + elapsed / period) % 1);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [play, period, visible]);
  const shapes = useMemo(
    () => (model ? [] : bench.draw(p, phase)),
    [bench, p, phase, model],
  );
  return (
    <section className="schematic" hidden={!visible}>
      {has3DModel(bench) && (
        <div
          className="vesselModes"
          role="group"
          aria-label={
            bench.family === "Marine" ? "Vessel view" : "Machine view"
          }
        >
          <button aria-pressed={!model} onClick={() => setModel(false)}>
            Diagram
          </button>
          <button aria-pressed={model} onClick={() => setModel(true)}>
            <Box />
            3D model
          </button>
        </div>
      )}
      {model ? (
        <Suspense
          fallback={
            <div className="vesselView" role="status">
              Loading model…
            </div>
          }
        >
          <BenchModel bench={bench} p={p} phase={phase} />
        </Suspense>
      ) : (
        <svg
          viewBox="-100 -60 200 120"
          role="img"
          aria-label={bench.name + " cross-section"}
          fontFamily="monospace"
        >
          <rect x={-100} y={-60} width={200} height={120} fill="#15171c" />
          {shapes.map((s, i) => (
            <Drawn key={i} shape={s} />
          ))}
        </svg>
      )}
      <div className="cycle">
        <button
          title={play ? "Pause animation" : "Play animation"}
          onClick={() => setPlay(!play)}
        >
          {play ? <Pause /> : <Play />}
        </button>
        <Range
          aria-label="Cycle phase"
          min={0}
          max={0.999}
          step={0.001}
          value={phase}
          onChange={(e) => {
            setPlay(false);
            setPhase(+e.target.value);
          }}
        />
        <output>{fmt(phase * 100, 0)}%</output>
      </div>
    </section>
  );
}

function nearest(plot: Plot) {
  const points = plot.lines[0].points;
  if (!plot.marker) return points.length >> 1;
  let best = 0;
  points.forEach((v, i) => {
    if (
      Math.abs(v.x - plot.marker!.x) < Math.abs(points[best].x - plot.marker!.x)
    )
      best = i;
  });
  return best;
}

function Chart({ plot, file }: { plot: Plot; file: string }) {
  // The cursor follows the operating point until the learner moves it.
  const [picked, pick] = useState<number>();
  const count = plot.lines[0].points.length;
  const index = Math.min(count - 1, picked ?? nearest(plot));
  return (
    <TracePlot
      lines={plot.lines}
      index={index}
      select={pick}
      axis={plot.axis}
      unit={plot.unit}
      title={plot.title}
      file={file}
      slider={plot.title + " cursor"}
      marker={plot.marker}
      axisBelow
      controls={
        <>
          <h2>{plot.title}</h2>
          <button
            className="text"
            title={"Download " + plot.title + " as CSV"}
            onClick={() => csv(plotTable(plot), file)}
          >
            <Download />
            CSV
          </button>
        </>
      }
    />
  );
}

function BenchPage({
  bench,
  link,
  paused,
  marine,
  openTool,
}: {
  openTool: OpenTool;
  bench: Bench;
  link: LabLink;
  paused: boolean;
  marine?: typeof import("./marineCollection");
}) {
  const [p, setParams] = useState(link.p);
  const [physics, togglePanel] = useState(false);
  const [model, setModel] = useState(link.view === "3d");
  const fleet = useMemo(() => ({ ...link.fleet, ...p }), [link.fleet, p]);
  const href = (id: string) =>
    marine ? marine.vesselLink(id, fleet, model) : labPrefix + "/" + id;
  const currentLink = (next = p, view = model, embed = link.embed) =>
    marine
      ? marine.vesselLink(bench.id, { ...link.fleet, ...next }, view, embed)
      : encodeLab(bench, next, embed, view);
  const [page, setPage] = useWorkspaceView(bench.name);
  const [modal, show] = useState<
    LibraryMode | "Saved setups" | "Save setup" | "Share experiment"
  >();
  const close = () => show(undefined);
  const setups = useSetups();
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    content.current?.scrollTo(0, 0);
  }, [page]);
  const simulator = link.embed || page === "Simulator";
  const output = useMemo(() => bench.solve(p), [bench, p]);
  const [lesson, setLesson] = useState<BenchLesson>({
    bench: bench.id,
    tested: false,
  });
  const plots = useMemo(() => bench.plots(p), [bench, p]);
  const checks = useMemo(() => bench.checks(p), [bench, p]);
  const change = (key: string, value: number) => {
    const next = { ...p, [key]: value };
    setParams(next);
    history.replaceState(history.state, "", currentLink(next));
  };
  function changeView(value: boolean) {
    setModel(value);
    history.replaceState(history.state, "", currentLink(p, value));
  }
  function openBench(target: BenchEntry, view: LibraryView) {
    if (target.id === bench.id) setPage("Simulator");
    if (marine && target.family === "Marine") {
      const next = view === "All" ? model : view === "3D";
      if (target.id !== bench.id)
        selectBench(marine.vesselLink(target.id, fleet, next));
      else if (next !== model) changeView(next);
    } else if (target.id !== bench.id) {
      selectBench(benchDestination(target, view));
    } else if (
      has3DModel(bench) &&
      view !== "All" &&
      (view === "3D") !== model
    ) {
      changeView(view === "3D");
    }
  }
  const source = bench.sourceFor?.(p) ?? bench.source;
  const companion = benches.find((b) => b.id === bench.companion);
  const physicsChecks = (
    <section>
      <h3>Physics checks</h3>
      <ul className="benchChecks">
        {checks.map((c) => (
          <li key={c.claim} className={c.pass ? "pass" : "fail"}>
            {c.pass ? <Pass /> : <Fail />}
            <span>
              <b>{c.claim}</b>
              {c.detail}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
  const related = bench.related ? getMachine(bench.related) : undefined;

  return (
    <div className={link.embed ? "workshop embed" : "app workshop"}>
      {!link.embed && (
        <WorkspaceHeader
          page={page}
          change={setPage}
          open={show}
          share={() => show("Share experiment")}
          setups={() => show("Saved setups")}
        />
      )}
      <main className="workshopBody">
        <div
          className="benchPage"
          data-page={simulator ? "Simulator" : page}
          data-bench={bench.id}
        >
          <div className="benchMain" ref={content}>
            {marine && !link.embed && (
              <marine.MarineNav bench={bench} href={href} />
            )}
            <div className="benchTitle">
              <span>{bench.family}</span>
              <h1>
                {link.embed ? (
                  bench.name
                ) : (
                  <button
                    onClick={() => show("Machines")}
                    title="Change machine"
                    aria-haspopup="dialog"
                  >
                    {bench.name}
                    <ChevronDown />
                  </button>
                )}
              </h1>
              <p className="question">{bench.question}</p>
              {(link.embed || page === "Learn") && <p>{bench.summary}</p>}
            </div>
            {output.warning && (
              <div className="benchWarning" role="status">
                <TriangleAlert />
                {output.warning}
              </div>
            )}
            <Schematic
              bench={bench}
              p={p}
              paused={paused}
              visible={simulator}
              model={model}
              setModel={changeView}
            />
            {marine && !link.embed && (
              <marine.MarineComparison
                bench={bench}
                p={fleet}
                href={href}
                trim={(value) => change("ballast", value)}
              />
            )}
            {(link.embed || page !== "Learn") &&
              plots.map((plot, i) => (
                <Chart
                  key={plot.title}
                  plot={plot}
                  file={bench.id + "-" + (i + 1)}
                />
              ))}
            {(link.embed || page !== "Analysis") && (
              <div className="benchNotes">
                {!physics && physicsChecks}
                <section>
                  <h3>What the model leaves out</h3>
                  <ul className="benchLimits">
                    {bench.limits.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                  <a href={source.url} target="_blank" rel="noreferrer">
                    {source.label}
                    <ArrowUpRight />
                  </a>
                  {companion && (
                    <a href={labPrefix + "/" + companion.id}>
                      Open {companion.name}
                      <ArrowUpRight />
                    </a>
                  )}
                  {related && (
                    <a href={"#" + related.id}>
                      Open {related.name} on the 3D bench
                      <ArrowUpRight />
                    </a>
                  )}
                </section>
              </div>
            )}
          </div>
          <aside className="benchSide">
            <InspectorHeader
              physics={physics}
              togglePanel={togglePanel}
              reset={() => {
                const next = benchDefaults(bench);
                setParams(next);
                history.replaceState(history.state, "", currentLink(next));
              }}
            />
            <div className="scroll" key={physics ? "physics" : "parameters"}>
              {!physics && bench.predict && (
                <BenchPredict
                  predict={bench.predict}
                  lesson={
                    lesson.bench === bench.id
                      ? lesson
                      : { bench: bench.id, tested: false }
                  }
                  setLesson={setLesson}
                  p={p}
                  apply={(next) => {
                    setParams(next);
                    history.replaceState(history.state, "", currentLink(next));
                  }}
                />
              )}
              {!physics &&
                bench.controls
                  .filter((s) => s.visible?.(p) ?? true)
                  .map((section) => (
                    <section className="benchControls" key={section.title}>
                      <h3>{section.title}</h3>
                      {section.items.map((c) => (
                        <Adjustment
                          key={c.key}
                          c={c}
                          v={p[c.key]}
                          change={(v) => change(c.key, v)}
                        />
                      ))}
                    </section>
                  ))}
              <section>
                <h3>Readings</h3>
                <dl className="benchReadings">
                  {output.readings.map((r) => (
                    <div key={r.label}>
                      <dt>{r.label}</dt>
                      <dd>
                        {fmt(r.value, r.digits ?? 1)} <span>{r.unit}</span>
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
              {physics && physicsChecks}
            </div>
            {!link.embed && (
              <div className="save">
                <button onClick={() => show("Save setup")}>
                  <BookmarkPlus />
                  Save setup
                </button>
              </div>
            )}
          </aside>
        </div>
      </main>
      {(modal === "Machines" || modal === "Experiments") && (
        <Library
          initial={modal}
          current={bench}
          close={close}
          choose={choose}
          openGuide={openGuide}
          openTool={openTool}
          openBench={openBench}
        />
      )}
      {modal === "Share experiment" && (
        <Modal title="Share experiment" close={close}>
          <div className="shareExperiment benchActions">
            <h3>{bench.name}</h3>
            <ShareActions
              fragment={currentLink()}
              embed={{
                title: bench.name,
                fragment: currentLink(p, model, true),
              }}
              save={() => show("Save setup")}
            />
          </div>
        </Modal>
      )}
      {(modal === "Save setup" || modal === "Saved setups") && (
        <SetupsDialog
          list={setups}
          machine={bench.name}
          naming={modal === "Save setup"}
          current={(name) => savedBench(name, bench, currentLink())}
          load={(hash) => {
            close();
            location.hash = hash;
          }}
          close={close}
        />
      )}
    </div>
  );
}

function choose(machine: Machine, params?: Params) {
  location.hash = params
    ? encodeExperiment(preset(machine, params))
    : "#" + machine.id;
}
function openGuide(id: GuideId) {
  location.hash = encodeExperiment(startGuide(id));
}

export default function Workshop({ openTool }: { openTool: OpenTool }) {
  const [state, setState] = useState<
    BenchPageData & { visit: number; paused: boolean }
  >();
  useEffect(() => {
    // Sliders replace the URL without a hashchange. External navigation
    // always starts a fresh bench, even for two links to the same machine.
    // A slow import cannot overwrite a newer selection or a Back action.
    let visit = 0;
    const restore = () => {
      const hash = location.hash;
      const ticket = ++visit;
      const paused = startPaused(hash);
      if (!isLabLink(hash)) return;
      setState(undefined);
      void readBenchLink(hash).then((page) => {
        if (ticket === visit && location.hash === hash)
          setState({ ...page, visit: ticket, paused });
      });
    };
    window.addEventListener("hashchange", restore);
    restore();
    return () => {
      visit++;
      window.removeEventListener("hashchange", restore);
    };
  }, []);
  const bench = state?.link.bench;
  if (!state)
    return (
      <div className="workshopLoading" role="status">
        Loading Workshop… <a href={labPrefix}>All benches</a>
      </div>
    );
  const { visit, link, error, marine } = state;
  if (bench)
    return (
      <BenchPage
        openTool={openTool}
        key={visit}
        bench={bench}
        paused={state.paused}
        link={link}
        marine={marine}
      />
    );
  // Keep old #lab links as a filtered entrance to the shared library.
  return (
    <Library
      key={visit}
      initial="Experiments"
      error={error}
      choose={choose}
      openGuide={openGuide}
      openTool={openTool}
      openBench={(item, view) => {
        selectBench(benchDestination(item, view));
      }}
    />
  );
}

// The verdict is computed when the test runs and then kept, so later edits
// cannot relabel it. Until the settings allow the question, a note says
// what to change. The page holds the state, so switching to Physics and
// back keeps the learner's answer.
export type BenchLesson = {
  bench: string;
  guess?: string;
  tested: boolean;
  verdict?: { id: string; explain: string };
};
function BenchPredict({
  predict,
  p,
  apply,
  lesson,
  setLesson,
}: {
  predict: NonNullable<Bench["predict"]>;
  p: Params;
  apply: (next: Params) => void;
  lesson: BenchLesson;
  setLesson: Dispatch<SetStateAction<BenchLesson>>;
}) {
  const { verdict } = lesson;
  // Predict and the test both write; merge into the latest state, starting
  // afresh when the bench has changed.
  const update = (change: Partial<BenchLesson>) =>
    setLesson((prev) => ({
      ...(prev.bench === lesson.bench
        ? prev
        : { bench: lesson.bench, tested: false }),
      ...change,
    }));
  const note = verdict ? undefined : predict.unready?.(p);
  if (note)
    return (
      <section className="predict">
        <h3>{predict.question}</h3>
        <p>{note}</p>
      </section>
    );
  return (
    <Predict
      question={predict.question}
      choices={predict.choices}
      answer={verdict?.id}
      state={{
        value: lesson,
        set: update,
      }}
      test={{
        label: predict.test.label,
        run: () => {
          const next = predict.test.apply(p);
          update({ tested: true, verdict: predict.answer(p, next) });
          apply(next);
        },
      }}
      explain={verdict?.explain}
    />
  );
}
