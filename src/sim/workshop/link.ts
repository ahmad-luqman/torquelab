import type { Bench } from "./types";

// Workshop links live beside preset links: #lab opens the index and
// #lab/<id>?v=1&key=value a bench. This module stays free of bench code
// so the main bundle can route without loading the solvers.
export const labPrefix = "#lab";
export const isLabLink = (hash: string) =>
  hash === labPrefix || hash.startsWith(labPrefix + "/");

// One on-demand scene module per ID in scene/workshop/models. This small
// index lets the picker and the headless link codec work without WebGL.
export const workshopModels = new Set([
  "propeller-stand",
  "swashplate-pump",
  "radial-engine",
  "cycloidal-propeller",
  "axial-flux-motor",
  "scroll-compressor",
  "wind-turbine",
  "spool-response",
  "gear-pump",
  "centrifugal-pump",
  "opposed-piston",
  "variable-compression",
  "waterjet",
  "pelton-wheel",
  "peristaltic-pump",
  "archimedes-screw",
  "hydraulic-ram",
  "crossflow-turbine",
  "francis-turbine",
  "kaplan-turbine",
  "wells-turbine",
  "exlink",
  "two-stroke",
  "stirling-linkages",
  "free-piston",
  "universal-motor",
  "capacitor-start-motor",
  "wound-field-synchronous",
  "ultrasonic-motor",
  "hydraulic-motor",
  "vane-air-motor",
  "switched-reluctance",
  "stepper-motor",
  "linear-motor",
  "flettner-rotor",
  "flapping-wing",
  "electrodynamic-tether",
  "satellite-eclipse",
  "engine-mounts",
  "boost-response",
  "valve-timing",
  "recuperated-microturbine",
  "salient-pm-drive",
  "airgap-shear",
  "governor-mill-load",
  "marine-propeller-load",
  "clearance-volume",
  "boiler-storage",
  "turbine-generator",
  "hybrid-assist-regen",
  "standing-start",
  "wheelspin",
]);
export const has3DModel = (bench: Pick<Bench, "id" | "family">) =>
  bench.family === "Marine" || workshopModels.has(bench.id);
