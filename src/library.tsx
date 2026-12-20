import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import {
  Activity as Pulse,
  ArrowLeft,
  Axis3d,
  Box,
  Droplets,
  Fan,
  Flame,
  FlaskConical,
  Grid3x3,
  LayoutGrid,
  Plus,
  RotateCcw,
  Route,
  Search,
  Ship,
  Spline,
  Unplug,
  Waves,
  Wind,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";
import benches from "virtual:workshop-catalog";
import { Brand, GitHubLink, LibraryButtons } from "./navigation";
import { defaults, getMachine, type Machine, type Params } from "./sim/catalog";
import type { GuideId, OpenTool } from "./sim/activities";
import {
  discovery,
  type Section,
  type Choice,
  type Activity,
  type LibraryFilter,
  type LibraryMode,
} from "./sim/discovery";
import {
  benchDestination,
  type BenchEntry,
  type LibraryView,
} from "./sim/library";
import type { Family } from "./sim/workshop/types";
import { MachineIcon, Modal } from "./widgets";
import "./library.css";

const browse = discovery(benches);
const icons: Record<Family, LucideIcon> = {
  Pumps: Droplets,
  "Turbines and compressors": Fan,
  "Motors and drives": Zap,
  "Heat engines and cycles": Flame,
  Propulsion: Wind,
  "Power systems": Unplug,
  Marine: Ship,
  Diagnosis: Pulse,
};
const guideIcons: Record<GuideId, LucideIcon> = {
  firing: Waves,
  balance: Axis3d,
  road: Route,
  map: Grid3x3,
  drive: Zap,
};
const filters: Record<LibraryMode, [LibraryFilter, LucideIcon][]> = {
  Machines: [
    ["All", LayoutGrid],
    ["3D", Box],
    ["Diagram", Spline],
  ],
  Experiments: [
    ["All", LayoutGrid],
    ["Guided", FlaskConical],
    ["Workshop", Spline],
    ["Tools", Wrench],
  ],
};
const Builder = lazy(() =>
  import("./builder").then(({ Builder }) => ({ default: Builder })),
);

type Props = {
  initial: LibraryMode;
  // The filter to open on, such as Guided from the welcome chip.
  filter?: LibraryFilter;
  current?: Machine | BenchEntry;
  params?: Params;
  choose: (machine: Machine, params?: Params) => void;
  openBench: (bench: BenchEntry, view: LibraryView) => void;
  openGuide: (guide: GuideId) => void;
  openTool: OpenTool;
  close?: () => void;
  error?: string;
};

export default function Library({
  initial,
  filter: start,
  current,
  params,
  choose,
  openBench,
  openGuide,
  openTool,
  close,
  error,
}: Props) {
  const [building, build] = useState(false);
  const [mode, setMode] = useState(initial);
  const [family, setFamily] = useState("");
  const [filter, setFilter] = useState<LibraryFilter>(
    start ?? (close ? "All" : "Workshop"),
  );
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const machines = mode === "Machines";
  const { sections, count, groups } = useMemo(
    () => browse(mode, query, filter, family, current),
    [mode, query, filter, family, current],
  );
  useEffect(() => {
    if (!close) document.title = mode + " · TorqueLab";
  }, [mode, close]);
  useEffect(() => {
    if (!building && matchMedia("(pointer: fine)").matches)
      input.current?.focus();
  }, [building, mode]);
  useEffect(() => {
    const selected = results.current?.querySelector("[aria-current]");
    if (machines && filter === "All" && !family && !query && selected)
      selected.scrollIntoView({ block: "center" });
    else results.current?.scrollTo(0, 0);
  }, [filter, family, query, current, machines, building]);

  const canWiden =
    !count &&
    !!query.trim() &&
    (!!family || filter !== "All") &&
    browse(mode, query, "All", "", current).count > 0;
  function reset() {
    setFamily("");
    setFilter("All");
    if (!canWiden) setQuery("");
    input.current?.focus();
  }
  function switchMode(next: LibraryMode) {
    if (next === mode) return;
    setMode(next);
    setFilter("All");
    setFamily("");
  }
  function visit(item: BenchEntry, view: LibraryView) {
    close?.();
    openBench(item, view);
  }
  function launch(item: Machine | BenchEntry) {
    if ("kind" in item) choose(item);
    else visit(item, filter === "Diagram" || filter === "3D" ? filter : "All");
  }
  const tabs = <LibraryButtons open={switchMode} selected={mode} />;
  const body = (
    <div className="library">
      <div className="libraryTools">
        <div className="machineSearch">
          <Search />
          <input
            ref={input}
            type="search"
            placeholder="Name, ID or question"
            aria-label={machines ? "Search machines" : "Search experiments"}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter") {
                // Never let Enter activate the opener after closing the dialog.
                e.preventDefault();
                const entries = Array.from(
                  results.current?.querySelectorAll<HTMLElement>(
                    "[data-result]",
                  ) ?? [],
                );
                const exact = entries.filter((el) =>
                  [
                    el.dataset.result,
                    el.dataset.machine,
                    el.dataset.bench,
                  ].some(
                    (s) => s?.toLowerCase() === query.trim().toLowerCase(),
                  ),
                );
                if (entries.length === 1) entries[0].click();
                else if (exact.length === 1) exact[0].click();
                else entries[0]?.focus();
              }
              if (e.key === "ArrowDown") {
                e.preventDefault();
                results.current
                  ?.querySelector<HTMLElement>("[data-result]")
                  ?.focus();
              }
            }}
          />
          <output>
            {count} {count === 1 ? "result" : "results"}
          </output>
        </div>
        <div
          className="libraryViews"
          role="group"
          aria-label={machines ? "View type" : "Experiment type"}
        >
          {filters[mode].map(([name, Icon]) => (
            <button
              key={name}
              aria-pressed={filter === name}
              onClick={() => setFilter(name)}
            >
              <Icon />
              {name}
            </button>
          ))}
        </div>
        {machines && (
          <button className="build" onClick={() => build(true)}>
            <Plus />
            Build engine
          </button>
        )}
        <select
          aria-label="Machine family"
          value={family}
          onChange={(e) => setFamily(e.target.value)}
        >
          {groups.map(({ name, count }) => (
            <option key={name} value={name} disabled={!!name && count === 0}>
              {name || "All families"} ({count})
            </option>
          ))}
        </select>
      </div>
      <div className="libraryBody">
        <div
          className="libraryFamilies"
          role="group"
          aria-label="Machine family"
        >
          {groups.map(({ name, count }) => (
            <button
              key={name}
              aria-pressed={family === name}
              disabled={!!name && count === 0}
              onClick={() => setFamily(name)}
            >
              {name || "All families"}
              <span aria-hidden="true">{count}</span>
            </button>
          ))}
        </div>
        <div className="libraryResults" ref={results}>
          {!count && (
            <div className="noMachines">
              No matches for these filters.
              <button className="text" onClick={reset}>
                <RotateCcw />
                {canWiden ? "Search all" : "Reset search"}
              </button>
            </div>
          )}
          {sections.map((section) => (
            <Results
              key={section.kind + section.title}
              section={section}
              filter={filter}
              current={current?.id}
              searching={!!query.trim()}
              choose={launch}
              visit={(bench) => visit(bench, "Diagram")}
              openGuide={openGuide}
              openTool={openTool}
            />
          ))}
        </div>
      </div>
    </div>
  );
  if (building) {
    const base = current && "kind" in current ? current : getMachine("i4");
    return (
      <Modal
        title="Build engine"
        close={close ?? (() => build(false))}
        heading={
          <h2>
            <button title="Back to library" onClick={() => build(false)}>
              <ArrowLeft />
            </button>
            Build engine
          </h2>
        }
      >
        <Suspense fallback={<div role="status">Loading…</div>}>
          <Builder
            base={base}
            params={params ?? defaults(base)}
            choose={choose}
          />
        </Suspense>
      </Modal>
    );
  }
  if (!close)
    return (
      <div className="app libraryPage">
        <div className="catalogHeading">
          <Brand />
          {tabs}
          <GitHubLink />
        </div>
        {error && (
          <p className="benchWarning" role="alert">
            Unable to open this workshop link. {error}
          </p>
        )}
        {body}
      </div>
    );
  return (
    <Modal
      title={machines ? "Select machine" : "Experiments"}
      close={close}
      heading={tabs}
    >
      {body}
    </Modal>
  );
}

function MachineCard({
  entry: { item, model, diagram, family },
  active,
  searching,
  select,
}: {
  entry: Choice;
  active: boolean;
  searching: boolean;
  select: () => void;
}) {
  const Icon = "family" in item && icons[item.family];
  const format = diagram ? (model ? "3D + diagram" : "Diagram") : "3D";
  return (
    <button
      data-machine={item.id}
      data-result={item.name}
      className={active ? "selected" : ""}
      aria-current={active || undefined}
      onClick={select}
    >
      {"kind" in item ? <MachineIcon m={item} /> : Icon && <Icon />}
      <span>
        {item.name}
        <small>
          {family} <b>{format}</b>
        </small>
        {searching && "family" in item && (
          <span className="matchQuestion">{item.question}</span>
        )}
      </span>
    </button>
  );
}

function Results({
  section,
  filter,
  current,
  searching,
  choose,
  visit,
  openGuide,
  openTool,
}: {
  section: Section;
  filter: LibraryFilter;
  current?: string;
  searching: boolean;
  choose: (item: Machine | BenchEntry) => void;
  visit: (item: BenchEntry) => void;
} & Pick<Props, "openGuide" | "openTool">) {
  function link(item: BenchEntry) {
    return {
      href: benchDestination(item, "Diagram"),
      onClick: (event: MouseEvent<HTMLAnchorElement>) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        event.preventDefault();
        visit(item);
      },
    };
  }
  // In the overview the live tools serve as shortcuts. Searching or
  // filtering to Tools shows the full description for each one.
  const shortcuts =
    section.kind === "activities" && filter === "All" && !searching
      ? section.items.filter((item) => item.here && item.action.kind === "tool")
      : [];
  function activity(
    { name, question, action, target, here }: Activity,
    compact = false,
  ) {
    const Icon =
      action.kind === "guide"
        ? guideIcons[action.id]
        : action.kind === "collection"
          ? Ship
          : Wrench;
    const content = (
      <>
        <b>
          <Icon />
          {name}
        </b>
        {!compact && <span>{question}</span>}
        {!here && <small>Opens {target}</small>}
      </>
    );
    if (action.kind === "collection")
      return (
        <a key={name} data-result={name} {...link(action.bench)}>
          {content}
        </a>
      );
    return (
      <button
        key={name}
        data-result={name}
        title={compact ? question : undefined}
        onClick={() => {
          if (action.kind === "guide") openGuide(action.id);
          else openTool(action.id, action.machine);
        }}
      >
        {content}
      </button>
    );
  }
  return (
    <section
      className={section.kind === "questions" ? "benchIndex" : section.kind}
    >
      {section.title && (
        <h3>
          {section.kind === "questions" &&
            filter !== "Workshop" &&
            "Workshop · "}
          {section.title}
        </h3>
      )}
      <div className={section.kind === "machines" ? "choices" : undefined}>
        {section.kind === "activities" &&
          section.items.map(
            (item) => !shortcuts.includes(item) && activity(item),
          )}
        {section.kind === "questions" &&
          section.items.map((item) => (
            <a
              key={item.id}
              data-result={item.name}
              data-bench={item.id}
              aria-current={item.id === current ? "page" : undefined}
              {...link(item)}
            >
              <b>{item.name}</b>
              <span>{item.question}</span>
            </a>
          ))}
        {section.kind === "machines" &&
          section.items.map((entry) => (
            <MachineCard
              key={entry.item.id}
              entry={entry}
              searching={searching}
              active={entry.item.id === current}
              select={() => choose(entry.item)}
            />
          ))}
      </div>
      {shortcuts.length > 0 && (
        <div className="toolShortcuts">
          {shortcuts.map((item) => activity(item, true))}
        </div>
      )}
    </section>
  );
}
