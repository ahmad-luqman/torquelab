import { numeric } from "../setup";
import { has3DModel, isLabLink, labPrefix } from "./link";
import { validateBench } from "./report";
import { benchDefaults, type Bench, type Params } from "./types";

export type LabLink = {
  bench?: Bench;
  p: Params;
  embed: boolean;
  view?: "3d";
  fleet?: Params;
};

// The vessels deliberately use identical control keys and ranges for shared
// conditions. Keep one value for each physical input across the whole tour.
export function vesselSettings(bench: Bench, all: Params) {
  const p = benchDefaults(bench);
  for (const key of Object.keys(p))
    if (Object.hasOwn(all, key)) p[key] = all[key];
  return validateBench(bench, p);
}
function fleetSettings(vessels: Bench[], overrides: Params) {
  const fleet: Params = {};
  for (const b of vessels) Object.assign(fleet, vesselSettings(b, overrides));
  for (const key of Object.keys(overrides)) {
    if (!Object.hasOwn(fleet, key))
      throw Error("Unknown fleet parameter " + key);
  }
  return fleet;
}

export function parseLab(fragment: string) {
  if (fragment.length > 4096) throw Error("Workshop link is too long.");
  if (!isLabLink(fragment)) throw Error("Not a workshop link.");
  const rest = fragment.slice(labPrefix.length + 1);
  const at = rest.indexOf("?");
  const id = at < 0 ? rest : rest.slice(0, at);
  if (rest && !id) throw Error("Unknown workshop bench.");
  return { id, search: at < 0 ? undefined : rest.slice(at + 1) };
}

export function resolveLab(
  { id, search }: ReturnType<typeof parseLab>,
  bench?: Bench,
  vessels: Bench[] = [],
): LabLink {
  if (!id) return { p: {}, embed: false };
  if (!bench || bench.id !== id) throw Error("Unknown workshop bench: " + id);
  const p = benchDefaults(bench);
  let embed = false;
  const extra: Params = Object.create(null);
  let model = false;
  if (search !== undefined) {
    const query = new URLSearchParams(search);
    const keys = new Set<string>();
    if (query.get("v") !== "1")
      throw Error("Unsupported or missing workshop link version.");
    for (const [key, value] of query) {
      if (keys.has(key)) throw Error("Duplicate key " + key);
      keys.add(key);
      if (key === "v") continue;
      if (key === "embed") {
        if (value !== "1") throw Error("Use embed=1.");
        embed = true;
      } else if (has3DModel(bench) && key === "view") {
        if (value !== "3d") throw Error("Use view=3d.");
        model = true;
      } else if (bench.family === "Marine" && key.startsWith("fleet.")) {
        const name = key.slice(6);
        if (Object.hasOwn(p, name))
          throw Error("Duplicate vessel control " + name);
        extra[name] = numeric(name, value);
      } else if (Object.hasOwn(p, key)) p[key] = numeric(key, value);
      else throw Error("Unknown parameter " + key);
    }
  }
  const link: LabLink = { bench, p: validateBench(bench, p), embed };
  if (model) link.view = "3d";
  if (Object.keys(extra).length)
    link.fleet = fleetSettings(vessels, { ...extra, ...p });
  return link;
}

export function encodeLab(b: Bench, p: Params, embed = false, model = false) {
  const query = new URLSearchParams({ v: "1" });
  for (const [key, value] of Object.entries(validateBench(b, p)))
    query.set(key, String(value));
  if (embed) query.set("embed", "1");
  if (model) {
    if (!has3DModel(b)) throw Error("No 3D model for " + b.id);
    query.set("view", "3d");
  }
  return `${labPrefix}/${b.id}?${query}`;
}

// A copied marine comparison includes every input once. The selected
// vessel uses normal bench keys. The remaining inputs have a fleet. prefix.
export function encodeVessel(
  vessels: Bench[],
  id: string,
  settings: Params,
  model: boolean,
  embed = false,
) {
  const b = vessels.find((v) => v.id === id);
  if (b?.family !== "Marine") throw Error("Unknown vessel " + id);
  const fleet = fleetSettings(vessels, settings);
  const p = vesselSettings(b, fleet);
  const extra = new URLSearchParams();
  if (!embed)
    for (const [key, value] of Object.entries(fleet))
      if (!Object.hasOwn(p, key)) extra.set("fleet." + key, String(value));
  return encodeLab(b, p, embed, model) + (extra.size ? "&" + extra : "");
}
