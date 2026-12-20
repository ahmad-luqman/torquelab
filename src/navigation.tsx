import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  BookOpen,
  Box,
  ChartSpline,
  FlaskConical,
  FolderOpen,
  Github,
  LayoutGrid,
  Link2,
  SlidersHorizontal,
} from "lucide-react";
import type { LibraryMode } from "./sim/discovery";
import "./navigation.css";

const views = [
  ["Simulator", Box],
  ["Analysis", ChartSpline],
  ["Learn", BookOpen],
] as const;
export type WorkspaceView = (typeof views)[number][0];

// Keep the view with its history entry. Shared solver links stay portable and
// opening a new machine always starts on its simulator.
export function historyView(): WorkspaceView {
  return (
    views.find(([name]) => name === history.state?.torqueView)?.[0] ??
    "Simulator"
  );
}
export function useWorkspaceView(machine: string, activity?: string) {
  const [view, set] = useState(historyView);
  useEffect(() => {
    const heading = view === "Simulator" ? activity : view;
    document.title = [heading, machine, "TorqueLab"]
      .filter(Boolean)
      .join(" · ");
  }, [activity, machine, view]);
  function change(next: WorkspaceView) {
    history.replaceState({ ...history.state, torqueView: next }, "");
    set(next);
  }
  return [view, change] as const;
}

export function LibraryButtons({
  open,
  selected,
  experiment,
}: {
  open: (mode: LibraryMode) => void;
  selected?: LibraryMode;
  experiment?: boolean;
}) {
  return (
    <div className="libraryButtons" role="group" aria-label="Library">
      {(["Machines", "Experiments"] as const).map((name) => (
        <button
          key={name}
          aria-pressed={selected ? selected === name : undefined}
          aria-haspopup={selected ? undefined : "dialog"}
          title={
            selected
              ? undefined
              : name === "Machines"
                ? "Select machine"
                : "Browse experiments and Workshop questions"
          }
          aria-keyshortcuts={!selected && name === "Machines" ? "/" : undefined}
          aria-current={
            experiment && name === "Experiments" ? "page" : undefined
          }
          onClick={() => open(name)}
        >
          {name === "Machines" ? <LayoutGrid /> : <FlaskConical />}
          {name}
        </button>
      ))}
    </div>
  );
}

type Props = {
  page: WorkspaceView;
  change: (page: WorkspaceView) => void;
  open: (mode: LibraryMode) => void;
  share: () => void;
  setups: () => void;
  children?: ReactNode;
  activity?: string;
  resume?: () => void;
};

export function Brand() {
  return (
    <div className="logo">
      <img src={import.meta.env.BASE_URL + "mark.svg"} alt="TorqueLab" />
      <span aria-hidden="true">TorqueLab</span>
    </div>
  );
}

export function GitHubLink() {
  return (
    <a
      className="repoLink"
      href="https://github.com/ahmad-luqman/torquelab"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="TorqueLab on GitHub (opens in a new tab)"
      title="View TorqueLab on GitHub"
    >
      <Github aria-hidden="true" />
      <span>GitHub</span>
    </a>
  );
}

export function WorkspaceHeader({
  page,
  change,
  open,
  share,
  setups,
  children,
  activity,
  resume,
}: Props) {
  const header = useRef<HTMLElement>(null);
  const running = !!activity && page === "Simulator";
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (
        event.key !== "/" ||
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        document.querySelector("dialog[open]") ||
        (event.target instanceof HTMLElement &&
          (event.target.isContentEditable ||
            event.target.closest("input, textarea, select"))) ||
        !header.current?.offsetWidth
      )
        return;
      event.preventDefault();
      open("Machines");
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [open]);
  return (
    <>
      <header className="workspaceHeader" ref={header}>
        <div className="destinations">
          <Brand />
          <LibraryButtons open={open} experiment={running} />
        </div>
        <nav aria-label="Machine views">
          {views.map(([name, Icon]) => (
            <button
              key={name}
              aria-current={!running && name === page ? "page" : undefined}
              onClick={() => {
                window.scrollTo(0, 0);
                change(name);
              }}
            >
              <Icon />
              {name}
            </button>
          ))}
          <button
            className="jumpControls"
            onClick={() => {
              const target = Array.from(
                header.current?.parentElement?.querySelectorAll("aside") ?? [],
              ).find((panel) => panel.getClientRects().length);
              if (!target) return;
              target.tabIndex = -1;
              target.focus({ preventScroll: true });
              target.scrollIntoView({ block: "start" });
            }}
          >
            <SlidersHorizontal />
            Controls
          </button>
        </nav>
        <div className="actions">
          {children}
          <button
            className="share"
            title="Share experiment"
            aria-label="Share experiment"
            onClick={share}
          >
            <Link2 />
            <span>Share</span>
          </button>
          <button
            title="My setups"
            aria-label="My setups"
            className="saved"
            onClick={setups}
          >
            <FolderOpen />
            <span>My setups</span>
          </button>
          <GitHubLink />
        </div>
      </header>
      {activity && !running && (
        <button className="returnActivity" onClick={resume}>
          <ArrowLeft /> Return to {activity}
        </button>
      )}
    </>
  );
}
