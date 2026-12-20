import type { PerspectiveCamera } from "three";
import { type Rig, vec } from "./parts";
import { clamp } from "../sim/common";

// Read layout before writing any positions to avoid forced layout per label.
// Reserve space for the machine picker, overlay tabs and open part inspector.
export function placeLabels(
  rig: Pick<Rig, "labels">,
  camera: PerspectiveCamera,
  layer: HTMLDivElement,
) {
  const rect = layer.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const viewport = layer.parentElement!;
  const floatingTools =
    viewport.classList.contains("modelStage") && rect.width > 640;
  const bounds = (key: string) =>
    viewport.querySelector(key)?.getBoundingClientRect();
  const part = viewport.parentElement
    ?.querySelector(".part")
    ?.getBoundingClientRect();
  const bottom = Math.min(
    rect.height - (floatingTools ? 38 : 17),
    (bounds(".playback")?.top ?? rect.bottom) - rect.top - 19,
  );
  const top = Math.max(
    floatingTools ? 49 : 16,
    (bounds(".mapButtons")?.bottom ?? rect.top) - rect.top + 19,
  );
  const items = [...rig.labels.values()]
    .map((anchor, i) => {
      const pos = anchor.getWorldPosition(vec()).project(camera);
      const el = layer.children[i] as HTMLElement;
      return {
        el,
        x: ((1 + pos.x) * rect.width) / 2,
        y: ((1 - pos.y) * rect.height) / 2,
        width: el.offsetWidth,
        height: el.offsetHeight,
      };
    })
    .sort((a, b) => a.x - b.x);
  if (!items.length) return;
  const gap = items.reduce((max, s) => Math.max(max, s.height + 5), 0);
  const leftEnd = part ? Math.min(bottom, part.top - rect.top - 20) : bottom;
  const capacity = (end: number) =>
    Math.max(0, Math.floor((end - top) / gap) + 1);
  const rightStart =
    part && part.right > rect.left + rect.width * 0.52 ? leftEnd : bottom;
  const maxLeft = capacity(leftEnd),
    maxRight = capacity(rightStart);
  const split = clamp(
    items.filter((s) => s.x < rect.width / 2).length,
    Math.max(0, items.length - maxRight),
    maxLeft,
  );
  const mobile = window.matchMedia("(max-width:780px)").matches;
  for (const right of [false, true]) {
    const column = (right ? items.slice(split) : items.slice(0, split)).sort(
      (a, b) => a.y - b.y,
    );
    const end = right ? rightStart : leftEnd;
    const n = Math.min(capacity(end), column.length);
    let next = top;
    for (const [j, item] of column.entries()) {
      const { el, x, y, width, height } = item;
      // Very short views can temporarily lose space when a card opens.
      el.style.visibility = j >= n ? "hidden" : "";
      if (j >= n) continue;
      const centre = clamp(y, next, end - (n - 1 - j) * gap);
      next = centre + gap;
      const inset = right ? (mobile ? 12 : 74) : mobile ? 8 : 22;
      const length = (right ? rect.width - x : x) - width - inset;
      el.style.top = centre - height / 2 + "px";
      el.className = right ? "right" : "";
      el.classList.toggle("short", length < 4 || y < 0 || y > rect.height);
      el.style.setProperty("--dx", Math.max(0, length) + "px");
      el.style.setProperty("--dy", y - centre + "px");
    }
  }
}
