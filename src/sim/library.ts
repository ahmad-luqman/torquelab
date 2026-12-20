import { electric, machines, space, type Machine } from "./catalog";
import { has3DModel, labPrefix } from "./workshop/link";
import type { BenchSummary } from "./workshop/types";

// Keep the picker independent of the Workshop solvers. The browser supplies
// just the generated catalog, while tests can use the full registry.
export type BenchEntry = Omit<BenchSummary, "slice">;
export type LibraryView = "All" | "3D" | "Diagram";

const searchTerms: Record<string, string> = {
  steam: "rail railway train engine historical",
  newcomen: "atmospheric early mine historical water pump",
  beam: "mill condenser historical",
  marine: "ship compound engine historical",
  "steam-turbine": "power plant engine historical",
  fan: "airliner jet bypass",
  jet: "jet",
  prop: "airplane aircraft",
  tp: "propeller aircraft",
  ts: "helicopter",
  ram: "jet",
  ion: "electric solar xenon",
  hall: "electric solar xenon",
  sail: "sunlight photon",
  resistojet: "water electric",
  pmsm: "permanent magnet",
  induction: "asynchronous",
  "ship-diesel": "cargo ship engine",
  "research-submersible": "submarine underwater battery ballast",
  "nuclear-electric-ship": "steam turbine generator",
  waterjet: "water jet",
};

// Compatibility normalization lets "CO2" and "CO₂" find the same cycle.
const words = (text: string) =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

// A motor and its drive diagrams belong together in the browser. Keep the
// solver groups unchanged since those also determine the operating model.
export function libraryFamily(item: Machine | BenchEntry) {
  if ("family" in item) return item.family;
  if (electric(item)) return "Motors and drives";
  if (item.kind === "stirling") return "Heat engines and cycles";
  return item.group;
}

function matches(keys: string[], tokens: string[]) {
  return keys.every((key) => tokens.some((token) => token.startsWith(key)));
}

export function matchesQuery(query: string, ...fields: string[]) {
  return matches(words(query), words(fields.join(" ")));
}

function indexEntry(item: Machine | BenchEntry) {
  const diagram = "family" in item;
  const family = libraryFamily(item);
  const model = !diagram || has3DModel(item);
  const terms = diagram
    ? "workshop"
    : [
        item.kind,
        item.group,
        electric(item) ? "motor" : space(item) ? "spacecraft" : "engine",
        item.kind === "petrol" ? "gasoline" : "",
      ].join(" ");
  const tokens = words(
    [
      item.name,
      item.id,
      family,
      terms,
      searchTerms[item.id],
      diagram && "diagram",
      model && "3D",
    ]
      .filter(Boolean)
      .join(" "),
  );
  tokens.push(words(item.name).join(""), words(item.id).join(""));
  const all = diagram ? [...tokens, ...words(item.question)] : tokens;
  return { item, family, model, diagram, tokens, all };
}

export function simulationLibrary(benches: readonly BenchEntry[]) {
  const entries = [...machines, ...benches].map(indexEntry);
  const families = Array.from(new Set(entries.map((e) => e.family))).sort();
  function search(query: string, view: LibraryView) {
    const keys = words(query);
    // Keep the catalog order when browsing. Name and ID matches come
    // before incidental mentions in an experiment question.
    const direct = [],
      questions = [];
    for (const entry of entries) {
      if (
        (view === "3D" && !entry.model) ||
        (view === "Diagram" && !entry.diagram)
      )
        continue;
      if (matches(keys, entry.tokens)) direct.push(entry);
      else if (matches(keys, entry.all)) questions.push(entry);
    }
    return [...direct, ...questions];
  }
  return { entries, families, search };
}

// All opens a model when available. An explicit Diagram choice always wins.
// Existing #lab links retain their original animated diagram defaults.
export function benchDestination(item: BenchEntry, view: LibraryView) {
  const model = has3DModel(item) && view !== "Diagram";
  return labPrefix + "/" + item.id + (model ? "?v=1&view=3d" : "");
}
