import { strict as assert } from "node:assert";
import { actionTimeout, withChrome } from "../scripts/chrome";
import { benchGroups, benches } from "../src/sim/workshop";

// Observe the page's imports separately from the service worker's offline
// prefetch. Run in both development and the packaged subpath build.
const dist = process.argv.includes("--dist");
const slice = (name: string) =>
  new RegExp(
    dist
      ? "/assets/(" + name + ")-[^/]+\\.js$"
      : "/slices/(" + name + ")\\.ts(?:\\?.*)?$",
  );
const groups = slice(Object.keys(benchGroups).join("|"));
const viewer = dist
  ? /\/assets\/benchModel-[^/]+\.js$/
  : /\/src\/benchModel\.tsx(?:\?.*)?$/;

await withChrome(async (browser, base) => {
  const page = await browser.newPage({ serviceWorkers: "block" });
  page.setDefaultTimeout(actionTimeout);
  const loaded: string[] = [],
    errors: string[] = [];
  let viewers = 0;
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (viewer.test(request.url())) viewers++;
    const name = groups.exec(request.url())?.[1];
    if (name) loaded.push(name);
  });
  const visit = (id: string) =>
    page.evaluate((id) => {
      location.hash = "#lab/" + id;
    }, id);
  const active = (id: string) =>
    page.locator('.benchPage[data-bench="' + id + '"] .schematic').waitFor();
  await page.goto(base + "#i4?v=1&d=1");
  await page.getByTitle("Select machine").click();
  await page.getByLabel("Search machines").fill("centrifugal pump");
  await page.locator('[data-machine="centrifugal-pump"]').waitFor();
  assert.deepEqual(
    loaded,
    [],
    "searching the simulator picker needs no bench solver",
  );
  await page.keyboard.press("Escape");
  await page.goto(base + "#lab");
  await page.locator(".benchIndex a").first().waitFor();
  const index = await page
    .locator(".benchIndex a")
    .evaluateAll((nodes) =>
      nodes.map((a) => [
        a.getAttribute("href"),
        a.querySelector("b")?.textContent,
        a.querySelector("span")?.textContent,
      ]),
    );
  assert.deepEqual(
    index.sort(),
    benches.map((b) => ["#lab/" + b.id, b.name, b.question]).sort(),
  );
  assert.deepEqual(loaded, [], "search index needs no solver");
  await page.getByLabel("Search experiments").fill("submersible");
  await page.locator('a[href="#lab/research-submersible"]').waitFor();
  assert.deepEqual(loaded, []);
  await visit("centrifugal-pump");
  await active("centrifugal-pump");
  assert.deepEqual(loaded, ["pumps"]);
  assert.equal(viewers, 0, "Diagrams do not need the 3D viewer");
  await page.getByRole("button", { name: "3D model" }).click();
  await page.locator(".vesselTools").waitFor();
  assert.equal(viewers, 1);
  await page.getByRole("button", { name: "Diagram", exact: true }).click();
  await page.locator(".schematic > svg").waitFor();
  await visit("pump-calibration");
  await active("pump-calibration");
  assert.deepEqual(loaded, ["pumps"], "other pumps reuse the same group");
  await visit("ship-diesel");
  await active("ship-diesel");
  await page.locator(".vesselTabs").waitFor();
  assert.deepEqual(loaded, ["pumps", "marine"]);
  await page.getByRole("button", { name: "3D model" }).click();
  await page.locator(".vesselTools").waitFor();
  assert.equal(viewers, 1, "Marine and Workshop reuse the same viewer");
  await page.goBack();
  await active("pump-calibration");
  await page.goForward();
  await active("ship-diesel");

  // Delay a first visit to the cycle group while another selection loads.
  let resume!: () => void;
  const wait = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const cycles = slice("cycles");
  await page.route(cycles, async (route) => {
    await wait;
    await route.continue();
  });
  const pending = page.waitForRequest(cycles);
  await visit("supercritical-co2");
  await pending;
  await visit("pelton-wheel");
  await active("pelton-wheel");
  const done = page.waitForResponse(cycles);
  resume();
  await (await done).finished();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await active("pelton-wheel");
  await page.goBack();
  await active("supercritical-co2");
  assert.deepEqual(loaded, ["pumps", "marine", "cycles", "turbines"]);
  await visit("unknown-bench");
  await page
    .getByRole("alert")
    .filter({ hasText: "Unknown workshop bench" })
    .waitFor();
  assert.equal(await page.locator(".benchIndex a").count(), benches.length);
  assert.deepEqual(errors, []);
  console.log(
    "Verified search without solvers, on-demand imports, group reuse, Back/Forward and a late response",
  );
});
