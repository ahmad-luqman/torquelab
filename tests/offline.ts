import { strict as assert } from "node:assert";
import { readFileSync, writeFileSync } from "node:fs";
import { actionTimeout, withChrome } from "../scripts/chrome";
import { firingExample } from "../src/sim/experiment";

// Only the built app registers a service worker.
if (!process.argv.includes("--dist"))
  throw Error("Run the offline test against the build: add --dist.");

const worker = "dist/sw.js";
const built = readFileSync(worker, "utf8");
const pump = "#lab/centrifugal-pump?v=1&speed=1080";

try {
  await withChrome(async (browser, base) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 820 },
    });
    let page = await context.newPage();
    const errors: string[] = [];
    const watch = () => {
      page.setDefaultTimeout(actionTimeout);
      page.on("pageerror", (err) => errors.push(err.message));
      page.on("requestfailed", (r) => errors.push("failed " + r.url()));
    };
    watch();
    // This installation's caches, and every TorqueLab cache on the origin.
    const caching = () =>
      page.evaluate(async () => {
        const registration = await navigator.serviceWorker.ready;
        const all = (await caches.keys()).filter((k) =>
          k.startsWith("torquelab|"),
        );
        const own = all.filter((k) =>
          k.startsWith("torquelab|" + registration.scope + "|"),
        );
        const keys = await (await caches.open(own[0])).keys();
        return { all, own, urls: keys.map((r) => r.url) };
      });

    // One online visit installs the worker and precaches every build file.
    await page.goto(base + "#i4");
    await page.locator("canvas").waitFor();
    const first = await caching();
    assert.equal(first.own.length, 1);
    for (const part of ["index.html", "mark.svg", "workshop-", "three-core-"])
      assert.ok(
        first.urls.some((u) => u.includes(part)),
        "precached " + part,
      );
    assert.ok(first.urls.every((u) => u.startsWith(base)));

    // A second copy hosted under another path of this origin has a cache
    // of its own.
    const foreign = await page.evaluate(async () => {
      const name = "torquelab|" + location.origin + "/another-copy/|build";
      await (await caches.open(name)).put("kept", new Response("kept"));
      return name;
    });

    // Deploy a new build while this tab stays open. The new worker caches
    // its files and then waits.
    const version = /prefix \+ "([0-9a-f]{12})"/.exec(built)?.[1];
    assert.ok(version, "found the build version in sw.js");
    writeFileSync(worker, built.replace(version, "next-build00"));
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      await registration.update();
      const next = registration.installing;
      if (next && next.state !== "installed")
        await new Promise<void>((done) =>
          next.addEventListener("statechange", () => {
            if (next.state === "installed") done();
          }),
        );
      if (!registration.waiting) throw Error("The new worker did not wait.");
    });
    const during = await caching();
    assert.equal(during.own.length, 2, "both builds are cached");
    assert.ok(during.own.includes(first.own[0]), "the open tab kept its cache");

    // The open tab has not loaded the Workshop yet. Its lazy chunk must
    // still come from the cache it started with.
    await context.setOffline(true);
    await page.goto(base + pump);
    await page.locator(".benchReadings").waitFor();
    assert.match(
      await page.locator(".benchReadings").innerText(),
      /Delivery\s+6\.45 L\/s/,
    );
    // The model chunk is separate from the pump solver. Open two scenes
    // never visited online, including an embedded view in another family.
    await page.getByRole("button", { name: "3D model" }).click();
    await page.locator(".vesselTools").waitFor();
    assert.equal(await page.locator("#speed").inputValue(), "1080");
    await page.goto(base + "#lab/radial-engine?v=1&view=3d&embed=1");
    await page.locator('[data-bench="radial-engine"] .vesselTools').waitFor();
    await page.getByRole("button", { name: "Diagram", exact: true }).click();
    await page.locator(".schematic > svg").waitFor();
    await context.setOffline(false);

    // Once the last tab of the old build closes, the new worker takes over
    // and removes only its own predecessor.
    let after = during;
    for (let tries = 0; tries < 20 && after.own.length > 1; tries++) {
      await page.close();
      await new Promise((done) => setTimeout(done, 250));
      page = await context.newPage();
      watch();
      await page.goto(base + "#i4");
      await page.locator("canvas").waitFor();
      after = await caching();
    }
    assert.deepEqual(after.own, [
      first.own[0].replace(version, "next-build00"),
    ]);
    assert.ok(after.all.includes(foreign), "another copy kept its cache");

    // With the network gone, a cold reload still opens a 3D preset, the
    // lazily loaded workshop and a shared experiment.
    await context.setOffline(true);
    await page.reload();
    await page.locator("canvas").waitFor();
    assert.match(await page.locator(".status").innerText(), /Running|Paused/);
    await page.goto(base + pump);
    await page.locator(".benchReadings").waitFor();
    assert.match(
      await page.locator(".benchReadings").innerText(),
      /Delivery\s+6\.45 L\/s/,
    );
    // Neither the real-gas tables nor the marine group and its optional
    // 3D model have been requested by either tab while online.
    await page.goto(base + "#lab/supercritical-co2?v=1");
    await page
      .getByRole("heading", { name: "Supercritical CO₂ cycle" })
      .waitFor();
    assert.match(await page.locator(".benchReadings").innerText(), /32\.73 %/);
    await page.getByTitle("Select machine").click();
    const search = page.getByLabel("Search machines");
    await search.fill("submarine");
    await search.press("Enter");
    await page.locator(".vesselView canvas").waitFor();
    await page.goto(base + "#lab/research-submersible?v=1");
    await page.getByRole("button", { name: "3D model" }).click();
    await page.locator(".vesselView canvas").waitFor();
    await page.goto(base + firingExample);
    await page.locator(".means").waitFor();
    assert.match(await page.locator(".means").innerText(), /40\.81 N·m/);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(
      `Verified offline reload from ${after.urls.length} cached files, an update with a tab open and a second copy's cache`,
    );
  });
} finally {
  writeFileSync(worker, built);
}
