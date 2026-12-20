// A picker selection can have a view query even when it has no saved
// settings. Start that visit playing without adding state to shared URLs.
// Back, reload and links opened in another tab remain reproducible.
let selection: string | undefined;
export function selectBench(hash: string) {
  if (hash === location.hash) return;
  selection = hash;
  location.hash = hash;
}
export function startPaused(hash: string) {
  const chosen = hash === selection;
  selection = undefined;
  return !chosen && hash.includes("?");
}
