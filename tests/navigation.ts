import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { actionTimeout, withChrome } from "../scripts/chrome";
import { decodeExperiment } from "../src/sim/experiment";
import { measureLayout, sweepLayouts } from "./navigationLayouts";
import { decodeLab } from "../src/sim/workshop";

// Exercise the transitions between the stage, guided activities, saved
// experiments and the Workshop. Individual solver tests stay in their suites.
await withChrome(async (browser, base) => {
  const sweep = process.argv.includes("--sweep");
  const page = await browser.newPage({
    hasTouch: sweep,
    viewport: { width: 1440, height: 900 },
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(actionTimeout);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  if (sweep) {
    await sweepLayouts(page, base);
    assert.deepEqual(errors, []);
    return;
  }
  const hash = () => new URL(page.url()).hash;
  const dialog = page.getByRole("dialog");
  const search = dialog.getByRole("searchbox");
  const header = page.locator("header");
  const checkRepositoryLink = async () => {
    const link = page.getByRole("link", { name: /TorqueLab on GitHub/ });
    await link.waitFor();
    assert.equal(
      await link.getAttribute("href"),
      "https://github.com/ahmad-luqman/torquelab",
    );
    assert.equal(await link.getAttribute("target"), "_blank");
    assert.match((await link.getAttribute("rel")) ?? "", /\bnoopener\b/);
  };
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const nav = (name: string) =>
    header.getByRole("button", { name, exact: true }).click();
  const view = async (name: string) => {
    await header
      .locator('[aria-current="page"]')
      .filter({ hasText: name })
      .waitFor();
    assert.deepEqual(
      await header.locator("nav button:not(.jumpControls)").allTextContents(),
      ["Simulator", "Analysis", "Learn"],
    );
  };
  const result = (name: string) =>
    dialog.locator('[data-result="' + name + '"]');
  const pump = page.locator('[data-bench="centrifugal-pump"].benchPage');
  const pumpUrl = "#lab/centrifugal-pump?v=1&speed=1080";
  const open = async (name: string) => {
    await nav("Experiments");
    await search.fill(name);
    await search.press("Enter");
  };
  const close = async () => {
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
  };
  const save = async (name: string) => {
    await button("Save setup").click();
    await dialog.getByLabel("Setup name").fill(name);
    await button("Save locally").click();
    await dialog.getByText(name).waitFor();
    await close();
  };

  // A first visit to the bare address offers the guided experiments once.
  // Arriving by a link does not, and the chip stays away once used.
  const welcome = page.getByRole("button", {
    name: "New here? Try a guided experiment",
  });
  await page.goto(base + "#i4");
  await view("Simulator");
  assert.equal(await welcome.count(), 0);
  await page.goto(base);
  await page.reload();
  await welcome.click();
  await dialog
    .getByRole("button", { name: "Guided", exact: true })
    .and(page.locator('[aria-pressed="true"]'))
    .waitFor();
  // Picking a guide launches it, and the next openings use the usual tab.
  await dialog.getByText("Field weakening").first().click();
  await page.locator(".predict").waitFor();
  for (const name of ["Experiments", "Machines"]) {
    await nav(name);
    await dialog
      .getByRole("button", { name: "All", exact: true })
      .and(page.locator('[aria-pressed="true"]'))
      .waitFor();
    assert.ok((await dialog.locator("[data-result]").count()) > 0, name);
    await close();
  }
  await page.goto(base);
  await page.reload();
  await view("Simulator");
  assert.equal(await welcome.count(), 0);

  await page.goto(base + "#i4?v=1&d=1&rpm=3600");
  await view("Simulator");
  assert.equal(await page.title(), "Inline-4 · TorqueLab");
  await page.locator("#throttle").fill("80");
  await save("Inline trial");
  await nav("Analysis");
  await view("Analysis");
  await page.keyboard.press("/");
  await search.fill("neutral buoyancy");
  await dialog
    .getByRole("button", { name: "Experiments", exact: true })
    .click();
  assert.equal(await search.inputValue(), "neutral buoyancy");
  assert.equal(await dialog.locator("[data-result]").count(), 1);
  await result("Research submersible").waitFor();
  await button("Guided").click();
  await button("Search all").click();
  assert.equal(await search.inputValue(), "neutral buoyancy");
  await result("Research submersible").waitFor();
  await search.fill("");
  await close();
  await nav("Machines");
  await close();
  assert.equal(await page.locator(":focus").textContent(), "Machines");

  // Preset-to-preset navigation should also preserve edits and the last view.
  await nav("Machines");
  await search.fill("hall");
  await result("Hall thruster").click();
  await view("Simulator");
  await page.locator(".machine").filter({ hasText: "Hall thruster" }).waitFor();
  await page.goBack();
  await view("Analysis");
  assert.equal(await page.locator("#throttle").inputValue(), "80");
  assert.equal(decodeExperiment(hash()).rpm, 3600);
  await page.goForward();
  await view("Simulator");
  await nav("Experiments");
  assert.doesNotMatch(await result("Solar lab").innerText(), /Opens/);
  assert.match(
    await result("Field weakening").innerText(),
    /Opens PM synchronous/,
  );
  await result("Field weakening").click();
  await view("Experiments");
  assert.equal(decodeExperiment(hash()).a.id, "pmsm");
  await page.getByLabel("Drive speed").fill("53");
  await button("Voltage").click();
  await nav("Learn");
  await view("Learn");
  await button("Return to Field weakening").click();
  assert.equal(await button("Voltage").getAttribute("aria-pressed"), "true");
  await view("Experiments");
  assert.equal(await page.getByLabel("Drive speed").inputValue(), "53");
  await nav("Simulator");
  await view("Simulator");
  assert.equal(decodeExperiment(hash()).lab, undefined);
  await page.goBack();
  await view("Experiments");
  assert.equal(await page.getByLabel("Drive speed").inputValue(), "53");
  console.log(
    "Verified cross-library search, keyboard focus, preset edits and guided view return",
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await open("Road load");
  await nav("Controls");
  await button("Timed edits (0)").click();
  await page.locator("#stepThrottle").fill("63");
  await nav("Analysis");
  await nav("Controls");
  await button("Physics").click();
  await button("Return to Road load").click();
  assert.equal(await page.locator("#stepThrottle").inputValue(), "63");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(base + pumpUrl);
  await pump.waitFor();
  await view("Simulator");
  assert.equal(await page.title(), "Centrifugal pump · TorqueLab");
  const phase = page.getByLabel("Cycle phase");
  await phase.fill("0.437");
  await nav("Analysis");
  await view("Analysis");
  assert.ok(!(await pump.locator(".schematic").isVisible()));
  await pump.locator(".tracePlot").first().waitFor();
  await button("Physics").click();
  await pump.locator("aside .benchChecks").waitFor();
  await pump.locator("aside .benchReadings").waitFor();
  await button("Parameters").click();
  await nav("Learn");
  await view("Learn");
  assert.equal(await pump.locator(".tracePlot").count(), 0);
  await pump.locator(".benchChecks").waitFor();
  await nav("Simulator");
  await view("Simulator");
  assert.equal(await phase.inputValue(), "0.437");
  assert.equal(await page.locator("#speed").inputValue(), "1080");
  await save("Pump trial");
  await nav("Experiments");
  assert.equal(
    await dialog.locator("[data-result]").first().getAttribute("data-result"),
    "Pump calibration",
  );
  await result("Pump calibration").click();
  await page.locator('.benchPage[data-bench="pump-calibration"]').waitFor();
  await page.goBack();
  await pump.waitFor();
  await nav("Learn");
  await open("Steam cycle");
  await page.locator(".steamLab").waitFor();
  assert.equal(decodeExperiment(hash()).a.id, "steam");
  await close();
  await page.goBack();
  await pump.waitFor();
  await view("Learn");
  await open("Solar lab");
  await view("Analysis");
  assert.equal(await page.locator(".page h1").innerText(), "Solar lab");
  assert.equal(decodeExperiment(hash()).a.id, "hall");
  await open("dyno");
  await view("Analysis");
  assert.equal(await page.locator(".page h1").innerText(), "Dynamometer");
  await open("Engine balance");
  await view("Experiments");
  await open("centrifugal pump");
  await pump.waitFor();
  await view("Simulator");
  console.log(
    "Verified Workshop phase, Physics, related questions and cross-machine tools",
  );

  await nav("My setups");
  await dialog.getByText("Inline trial").click();
  await page.locator(".machine").waitFor();
  assert.equal(await page.locator("#throttle").inputValue(), "80");
  await nav("My setups");
  const row = dialog
    .locator(".savedList > div")
    .filter({ hasText: "Pump trial" });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    row.getByTitle("Export setup JSON").click(),
  ]);
  const file = JSON.parse(await readFile(await download.path(), "utf8"));
  assert.equal(decodeLab(file.link).p.speed, 1080);
  await row.getByTitle("Delete setup").click();
  assert.equal(await row.count(), 0);
  const upload = (link: string) =>
    dialog.locator("input[type=file]").setInputFiles({
      name: "pump.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ ...file, link })),
    });
  for (const invalid of [
    file.link.replace("1080", "1085"),
    file.link + "&embed=1",
  ]) {
    await upload(invalid);
    await dialog.getByRole("alert").waitFor();
    assert.equal(await row.count(), 0);
  }
  await upload(file.link);
  await row.getByText("Pump trial").click();
  await pump.waitFor();
  assert.equal(await page.locator("#speed").inputValue(), "1080");
  await page.reload();
  await pump.waitFor();
  await nav("My setups");
  assert.equal(await dialog.locator(".savedList > div").count(), 2);
  await close();
  console.log(
    "Verified saved setups, JSON round trip, invalid imports and reload",
  );

  // Keep controls reachable even when an unusually short phone cannot show
  // the model and the inputs together. The same views stay in the same order.
  const positions = new Map<number, number[]>();
  for (const link of [pumpUrl, "#i4?v=1&d=1"]) {
    await page.goto(base + link);
    await (link === pumpUrl ? pump : page.locator(".machine")).waitFor();
    await checkRepositoryLink();
    for (const [width, height] of [
      [320, 640],
      [390, 844],
      [568, 320],
      [768, 910],
      [781, 660],
      [820, 660],
      [961, 720],
      [1141, 780],
      [1280, 800],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      await view("Simulator");
      const current = await measureLayout(page, link + " at " + width);
      if (positions.has(width))
        assert.deepEqual(
          current,
          positions.get(width),
          "view alignment at " + width,
        );
      positions.set(width, current);
      if (width > 780) continue;
      await nav("Controls");
      const panel = page.locator("aside:focus");
      await panel.waitFor();
      const top = await panel.evaluate((el) => el.getBoundingClientRect().top);
      assert.ok(
        top >= 95 && top < height - 50,
        link + " controls at " + width + " y=" + top,
      );
      await nav("Simulator");
      assert.equal(await page.evaluate(() => window.scrollY), 0);
      await nav("Experiments");
      await result("Engine balance").waitFor({ state: "attached" });
      await measureLayout(page, link + " experiments at " + width);
      await close();
    }
  }
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(base + "#lab");
  await page.locator(".catalogHeading").waitFor();
  await checkRepositoryLink();
  await measureLayout(page, "standalone library at 320");
  for (const id of ["real-helium", "supercritical-co2"]) {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(base + "#lab/" + id + "?v=1");
    await page
      .locator('.benchPage[data-bench="' + id + '"] .tracePlot')
      .first()
      .waitFor();
    const sizes = await page
      .locator(".tracePlot input")
      .evaluateAll((els) => els.map((el) => el.clientWidth));
    assert.ok(Math.min(...sizes) > 100, id + " plot scrubbers " + sizes);
  }
  console.log(
    "Verified aligned tabs, mobile jump, narrow searches and usable chart sliders",
  );
  assert.deepEqual(errors, []);
});
