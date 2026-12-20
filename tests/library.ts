import assert from "node:assert/strict";
import { actionTimeout, withChrome } from "../scripts/chrome";
import { machines } from "../src/sim/catalog";
import { decodeExperiment } from "../src/sim/experiment";
import { benches, benchGroups, decodeLab } from "../src/sim/workshop";
import { has3DModel } from "../src/sim/workshop/link";

await withChrome(async (browser, base) => {
  const page = await browser.newPage({
    viewport: { width: 1340, height: 800 },
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(actionTimeout);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const hash = () => new URL(page.url()).hash;
  const dialog = page.getByRole("dialog", { name: "Select machine" });
  const search = dialog.getByRole("searchbox", { name: "Search machines" });
  const option = (name: string) =>
    dialog.getByRole("button", { name, exact: true }).click();
  const card = (id: string) => dialog.locator('[data-machine="' + id + '"]');
  const ids = () =>
    dialog
      .locator("[data-machine]")
      .evaluateAll((buttons) =>
        buttons.map((button) => button.getAttribute("data-machine")),
      );
  const all = [...machines, ...benches].map((m) => m.id);
  async function open(current?: string) {
    await page.getByTitle("Select machine", { exact: true }).click();
    await search.waitFor();
    assert.deepEqual(await ids(), all);
    if (current) {
      const selected = dialog.locator('[aria-current="true"]');
      assert.equal(await selected.getAttribute("data-machine"), current);
      await page.waitForFunction(() => {
        const area = document
          .querySelector(".libraryResults")!
          .getBoundingClientRect();
        const item = document
          .querySelector(".choices [aria-current]")!
          .getBoundingClientRect();
        return item.top >= area.top - 1 && item.bottom <= area.bottom + 1;
      });
    }
  }
  const loadBench = async (id: string, model = false) => {
    await page
      .locator(".benchTitle h1")
      .filter({ hasText: benches.find((b) => b.id === id)!.name })
      .waitFor();
    await page
      .locator(model ? ".vesselView canvas" : ".schematic > svg")
      .waitFor();
    assert.equal(decodeLab(hash()).bench?.id, id);
    assert.equal(await page.locator(".benchChecks .fail").count(), 0);
  };
  await page.goto(base + "#i4?v=1&d=1&rpm=3600");
  await page.locator("#throttle").fill("80");
  await open("i4");
  await option("3D");
  assert.deepEqual(
    await ids(),
    [...machines, ...benches.filter(has3DModel)].map((m) => m.id),
  );
  await option("Marine");
  assert.deepEqual(
    await ids(),
    benchGroups.marine.map((m) => m.id),
  );
  await option("Diagram");
  assert.deepEqual(
    await ids(),
    benchGroups.marine.map((m) => m.id),
  );
  await option("All families");
  assert.deepEqual(
    await ids(),
    benches.map((m) => m.id),
  );
  await option("Pumps");
  await search.fill("centrifugal");
  await search.press("Enter");
  await loadBench("centrifugal-pump");
  await page.locator("#speed").fill("1080");
  await page.goBack();
  await page.locator(".machine").waitFor();
  assert.equal(await page.locator("#throttle").inputValue(), "80");
  assert.equal(decodeExperiment(hash()).rpm, 3600);
  await page.goForward();
  await loadBench("centrifugal-pump");
  assert.equal(decodeLab(hash()).p.speed, 1080);

  // Switching via the same picker retains edited vessel and water settings.
  await open("centrifugal-pump");
  await search.fill("diesel ship");
  await search.press("ArrowDown");
  assert.equal(
    await page.locator(":focus").getAttribute("data-machine"),
    "ship-diesel",
  );
  await page.keyboard.press("Enter");
  await loadBench("ship-diesel", true);
  await page.locator("#rpm").fill("115");
  await page.locator("#density").fill("1000");
  await open("ship-diesel");
  await option("Diagram");
  await card("research-submersible").click();
  await loadBench("research-submersible");
  assert.equal(decodeLab(hash()).p.density, 1000);
  await page.locator("#ballast").fill("600");
  await open("research-submersible");
  await option("3D");
  await card("research-submersible").click();
  await loadBench("research-submersible", true);
  assert.equal(decodeLab(hash()).p.ballast, 600);
  await open("research-submersible");
  await card("nuclear-electric-ship").click();
  await loadBench("nuclear-electric-ship", true);
  assert.equal(decodeLab(hash()).p.rpm, 115);
  assert.equal(decodeLab(hash()).fleet?.ballast, 600);
  await open("nuclear-electric-ship");
  await search.fill("train");
  await search.press("Enter");
  await page.locator(".machine").filter({ hasText: "Locomotive" }).waitFor();
  assert.equal(hash(), "#steam");
  await page.goBack();
  await loadBench("nuclear-electric-ship", true);
  assert.equal(decodeLab(hash()).fleet?.ballast, 600);

  // Keep both controls and card labels usable at narrow widths.
  for (const [width, height] of [
    [320, 640],
    [430, 850],
    [568, 320],
    [768, 900],
    [820, 620],
  ]) {
    await page.setViewportSize({ width, height });
    await open("nuclear-electric-ship");
    const overflow = await page.evaluate(() =>
      [
        document.documentElement,
        ...document.querySelectorAll(
          "dialog,.library,.libraryTools,.choices,.choices > button",
        ),
      ].some((el) => el.scrollWidth > el.clientWidth + 1),
    );
    assert.ok(!overflow, "picker overflow at " + width);
    if (width <= 430) {
      assert.equal(
        await dialog
          .locator(".choices")
          .evaluate(
            (el) => getComputedStyle(el).gridTemplateColumns.split(" ").length,
          ),
        1,
        "phone cards use one column",
      );
    }
    if (width <= 790) {
      await dialog
        .getByRole("combobox", { name: "Machine family" })
        .selectOption("Pumps");
      await option("3D");
      assert.deepEqual(
        await ids(),
        benchGroups.pumps.filter(has3DModel).map((b) => b.id),
      );
      await search.fill("no-such-machine");
      assert.deepEqual(await ids(), []);
      await option("Reset search");
      assert.deepEqual(await ids(), all);
    }
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
  }

  // The Workshop index offers the same chooser and custom engine builder.
  await page.goto(base + "#lab");
  await page.getByRole("button", { name: "Machines", exact: true }).click();
  assert.equal(await page.locator("[data-machine]").count(), all.length);
  await page.getByRole("button", { name: "Build engine" }).click();
  await page.locator(".builder select").first().selectOption("V");
  await page.locator(".builder select").nth(2).selectOption("10");
  await page.getByLabel("Bore (mm)").fill("95");
  await page.locator(".builder .primary").click();
  await page.locator(".machine").filter({ hasText: "V10" }).waitFor();
  assert.equal(decodeExperiment(hash()).a.p.bore, 95);

  // The first animation timestamp can precede performance.now() at mount.
  // Reproduce that offset without changing the spacing between frames.
  await page.evaluate(() => {
    const frame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (draw) => frame((time) => draw(time - 250));
  });
  await open();
  await search.fill("boiler storage");
  await search.press("Enter");
  await loadBench("boiler-storage", true);
  await page.waitForFunction(
    () =>
      Number(document.querySelector<HTMLInputElement>(".cycle input")?.value) >
      0,
  );
  // Reopening the exact same link is a restore, not a fresh picker visit.
  assert.equal(decodeLab(hash()).view, "3d");
  await page.reload();
  await loadBench("boiler-storage", true);
  await page.getByTitle("Play animation").waitFor();
  assert.equal(await page.getByLabel("Cycle phase").inputValue(), "0");
  assert.deepEqual(errors, []);
  console.log(
    "Verified all " +
      all.length +
      " picker entries, filters, keyboard, Back, shared marine settings, narrow layouts and custom engines",
  );
});
