import assert from "node:assert/strict";
import type { Page } from "playwright";
import { machines } from "../src/sim/catalog";
import { preset, encodeExperiment } from "../src/sim/experiment";
import { benches, encodeLab } from "../src/sim/workshop";
import { benchDefaults } from "../src/sim/workshop/types";

// Keep the main navigation suite short. The optional --sweep run adds every
// simulation plus both sides of the header and library breakpoints.
export async function measureLayout(page: Page, label: string) {
  const { issues, positions } = await page.evaluate(async () => {
    await document.fonts.ready;
    // Allow ResizeObserver-backed plots to respond to the new viewport.
    await new Promise<void>((done) =>
      requestAnimationFrame(() => requestAnimationFrame(() => done())),
    );
    const issues: string[] = [];
    const regions = document.querySelectorAll(
      "html,body,header,header nav,header>div,main,.app,.benchPage,.benchMain,.benchSide," +
        ".panelTitle,.scroll,.schematic,.shipStudy,.tracePlot,.viewport,.machine,.machine span,.page," +
        "dialog,.catalogHeading,.library,.libraryTools,.libraryBody,.libraryResults,.libraryViews,.libraryFamilies,[data-result],.vesselTabs",
    );
    for (const el of regions)
      if (el.clientWidth && el.scrollWidth > el.clientWidth + 1)
        issues.push(
          (el.className || el.nodeName) +
            " overflows by " +
            (el.scrollWidth - el.clientWidth),
        );
    for (const el of document.querySelectorAll(".tracePlot input"))
      if (el.getClientRects().length && el.clientWidth < 60)
        issues.push("Plot slider width " + el.clientWidth);
    const root = document.querySelector("dialog[open]") ?? document;
    const buttons = [
      ...root.querySelectorAll(
        "header button,.repoLink,.libraryButtons button,.libraryTools button,aside .panelTitle button",
      ),
    ].filter((el) => el.clientWidth);
    const rects = buttons.map((el) => el.getBoundingClientRect());
    const names = buttons.map(
      (el) => el.textContent || el.getAttribute("title"),
    );
    rects.forEach((r, i) => {
      if (r.left < -1 || r.right > innerWidth + 1)
        issues.push(names[i] + " outside viewport");
      for (let j = 0; j < i; j++) {
        const s = rects[j];
        if (
          s.left < r.right - 1 &&
          s.right > r.left + 1 &&
          s.top < r.bottom - 1 &&
          s.bottom > r.top + 1
        )
          issues.push(names[i] + " overlaps " + names[j]);
      }
    });
    const positions = [...document.querySelectorAll("header nav button")].map(
      (el) => Math.round(el.getBoundingClientRect().left),
    );
    return { issues, positions };
  });
  assert.deepEqual(issues, [], label + ": " + issues.join(", "));
  return positions;
}

export async function sweepLayouts(page: Page, base: string) {
  const widths = [
    320, 360, 374, 375, 390, 405, 406, 430, 431, 540, 541, 568, 615, 616, 767,
    768, 780, 781, 790, 791, 820, 900, 960, 961, 1024, 1140, 1141, 1280, 1290,
    1291, 1440,
  ];
  const positions = new Map<number, number[]>();
  const entries = [...machines, ...benches];
  let count = 0;
  for (const item of entries) {
    const bench = "family" in item;
    const link = bench
      ? encodeLab(item, benchDefaults(item))
      : encodeExperiment(preset(item));
    await page.goto(base + link);
    if (bench)
      await page
        .locator('.benchPage[data-bench="' + item.id + '"] .schematic>svg')
        .waitFor();
    else
      await page.locator(".machine").filter({ hasText: item.name }).waitFor();
    const detailed = item.id === "i4" || item.id === "centrifugal-pump";
    const check = async (width: number, mode: string) => {
      const height = width === 568 ? 320 : width === 320 ? 640 : 844;
      await page.setViewportSize({ width, height });
      const label = [item.id, mode, width].join(" ");
      const current = await measureLayout(page, label);
      if (positions.has(width))
        assert.deepEqual(
          current,
          positions.get(width),
          label + " view alignment",
        );
      positions.set(width, current);
      count++;
    };
    for (const width of detailed ? widths : [320, 390, 820])
      await check(width, "Simulator");
    if (!detailed) continue;
    for (const mode of ["Analysis", "Learn", "Machines", "Experiments"]) {
      const library = mode === "Experiments" || mode === "Machines";
      await page
        .locator("header")
        .getByRole("button", { name: mode, exact: true })
        .click();
      if (library) await page.locator("dialog .library").waitFor();
      for (const width of library
        ? widths
        : [320, 390, 568, 780, 781, 820, 1140, 1440])
        await check(width, mode);
      if (library) {
        await page.keyboard.press("Escape");
        await page.locator("dialog").waitFor({ state: "detached" });
      }
    }
  }
  console.log(
    "Verified " +
      count +
      " layouts across " +
      entries.length +
      " simulations and " +
      widths.length +
      " viewport widths",
  );
}
