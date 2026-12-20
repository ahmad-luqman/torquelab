import { readFile } from "node:fs/promises";
import { actionTimeout, withChrome } from "../scripts/chrome";
import { strict as assert } from "node:assert";
import { machines, space, steamEngine } from "../src/sim/catalog";
import { benches } from "../src/sim/workshop";
import { has3DModel } from "../src/sim/workshop/link";
await withChrome(async (browser, base) => {
  const page = await browser.newPage({
    serviceWorkers: "block",
    viewport: { width: 1366, height: 820 },
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (e) => {
    if (e.type() === "error") errors.push(e.text());
  });
  page.setDefaultTimeout(actionTimeout);
  await page.goto(base);
  const click = async (s: string) => page.locator(s).first().click();
  const title = async (s: string) => click('[title="' + s + '"]');
  // A keyboard activation can stop live WebGL rendering without waiting
  // for the scroll and mouse hit tests of a pointer click.
  const pause = async () => {
    await page.getByTitle("Pause", { exact: true }).press("Enter");
    await page.getByTitle("Play", { exact: true }).waitFor();
  };
  const nav = async (name: string) =>
    page.getByRole("navigation").getByText(name).click();
  const text = async (s: string) => page.locator(s).first().innerText();
  const exact = (label: string) =>
    page.getByText(label, { exact: true }).first().click();
  // The stage reports the uncalibrated knock indicator for spark ignition
  // only, capped once the end gas would autoignite.
  const probe = page.locator(".liveProbe");
  await page.goto(base + "#i4?v=1&d=1&throttle=100&boost=1&rpm=1500");
  await probe.getByText("Knock").waitFor();
  assert.match(await probe.innerText(), /Knock\s+100%\+/);
  await page.goto(base + "#d4");
  await probe.getByText("Exhaust").waitFor();
  assert.doesNotMatch(await probe.innerText(), /Knock/);
  await page.goto(base);
  await page.reload();
  await probe.getByText("Knock").waitFor();
  assert.match(await probe.innerText(), /Knock\s+\d+%/);
  const capturePNG = async () => {
    const [dl] = await Promise.all([
      page.waitForEvent("download"),
      title("Save transparent PNG"),
    ]);
    const bytes = await readFile(await dl.path());
    assert.equal(bytes.toString("ascii", 1, 4), "PNG");
    assert.ok(bytes.length > 10000);
    return bytes;
  };
  const check = async () => {
    assert(!(await page.locator(".no3d").count()));
    assert(!/(NaN|undefined|Infinity)/.test(await text("body")));
    assert.deepEqual(errors, []);
  };
  await page.locator("canvas").waitFor();
  await pause();
  await check();
  const slider = page.locator('[aria-label="Shaft angle"]');
  await slider.focus();
  await slider.press("Home");
  await title("Step 5°");
  assert.equal(await slider.inputValue(), "5");
  await title("Part labels (L)");
  await click(".labels button");
  assert.ok((await text(".part p")).length > 10);
  await title("Dismiss");
  await title("Part labels (L)");
  await title("Studio");
  const raw = await capturePNG();
  await title("Airflow");
  const flowView = await capturePNG();
  assert.ok(!raw.equals(flowView));
  await title("Thermal");
  const temperatureView = await capturePNG();
  assert.ok(!temperatureView.equals(flowView) && !temperatureView.equals(raw));
  await page.locator(".colorScale").waitFor();
  await title("Lighting and quality");
  await exact("Rim light");
  await exact("Fast");
  await title("Close lighting");
  const economical = await capturePNG();
  await title("Lighting and quality");
  await exact("Ultra");
  await title("Close lighting");
  const oversampled = await capturePNG();
  assert.ok(oversampled.readUInt32BE(16) > economical.readUInt32BE(16));
  // A section plane hides part of the machine. Reset shows it whole again.
  await title("Lighting and quality");
  await title("Cut across the X axis");
  await page.getByLabel("Section position").fill("-40");
  await title("Close lighting");
  const sectioned = await capturePNG();
  assert.ok(!sectioned.equals(oversampled));
  await title("Lighting and quality");
  await title("Reset lighting");
  assert.equal(await page.getByLabel("Section position").count(), 0);
  await title("Close lighting");
  const whole = await capturePNG();
  assert.ok(!whole.equals(sectioned));
  await title("Studio");
  await title("Axial view");
  await title("Reset camera");
  await exact("Physics");
  assert.match(await text(".ports"), /°C/);
  await exact("Cylinder temperatures");
  const cylinder = page.locator(".cylinderTable > div").nth(1);
  const intact = await cylinder.innerText();
  await title("Cut fuel to cylinder 1");
  await cylinder.getByText("37°", { exact: true }).waitFor();
  assert.notEqual(await cylinder.innerText(), intact);
  await title("Part labels (L)");
  await page.locator(".labels").getByText("Exhaust header").click();
  const cold = await text(".partProbe");
  assert.match(cold, /Port 1/);
  await exact("Explore cylinder 1");
  assert.equal(
    await page.locator('[aria-label="Flow chamber"]').inputValue(),
    "0",
  );
  await title("Close");
  await title("Enable cylinder 1");
  await page.locator(".partProbe").filter({ hasNotText: "37.0°C" }).waitFor();
  assert.notEqual(await text(".partProbe"), cold);
  await title("Dismiss");
  await page.locator(".labels").getByText("Intake runner").click();
  await exact("Explore cylinder 4");
  assert.equal(
    await page.locator('[aria-label="Flow chamber"]').inputValue(),
    "3",
  );
  await title("Close");
  await title("Dismiss");
  await title("Part labels (L)");
  await exact("Cylinder temperatures");
  await exact("Explore flow");
  await page.locator('[aria-label="Flow chamber"]').selectOption("2");
  await page.locator('[aria-label="Flow angle"]').press("Home");
  await page.locator(".flowLab .pills").getByText("Temperature").click();
  assert.match(await text(".flowLab"), /Mixed exhaust/);
  await exact("View angle in 3D");
  assert.equal(await slider.inputValue(), "0");
  assert.equal(
    await page.locator('[title="Airflow"]').getAttribute("aria-pressed"),
    "true",
  );
  await title("Studio");
  await exact("Compare materials");
  assert.equal(await page.locator(".samples>div").count(), 3);
  await page.locator('[aria-label="Test duration"]').selectOption("600");
  await page.locator('[aria-label="Comparison time"]').press("End");
  await page
    .locator("dialog")
    .getByRole("button", { name: "Clearance", exact: true })
    .click();
  assert.match(await text(".labSeek"), /600/);
  const [metalFile] = await Promise.all([
    page.waitForEvent("download"),
    click(".testLab .text"),
  ]);
  assert.equal(metalFile.suggestedFilename(), "i4-materials.csv");
  const labData = (await readFile(await metalFile.path(), "utf8"))
    .trim()
    .split("\n");
  assert.equal(labData.length, 544);
  assert.match(labData[0], /cell16_C/);
  await page.locator(".samples button").nth(2).click();
  assert.match(await text(".liveProbe"), /Grey iron/);
  await check();
  await exact("Parameters");
  await page.locator("aside .panelTitle .text").click();
  await title("Enable sound");
  await title("Mute sound");
  await click(".save button");
  await page.locator("form input").fill("Reference");
  await click("form button");
  await title("Close");
  await page.reload();
  await pause();
  await click(".saved");
  assert.match(await text("dialog"), /Reference/);
  await click(".savedList div button");
  await click('[title="Edit Throttle"]');
  await page.locator("input[type=number]").fill("90");
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("#throttle").inputValue(), "90");
  await nav("Analysis");
  await page.locator('[aria-label="Compare saved setup"]').selectOption("0");
  assert.match(await text(".legend"), /Reference/);
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    click(".pageTop button"),
  ]);
  assert.equal(file.suggestedFilename(), "i4-dyno.csv");
  await nav("Learn");
  await page.getByText("Temperature", { exact: true }).first().click();
  assert.match(await text(".cycle"), /Temperature/);
  await nav("Simulator");
  await title("Focus mode");
  await page.keyboard.press("Escape");
  await page.getByText("Firing order", { exact: true }).click();
  await title("Cut fuel to cylinder 1");
  await page
    .locator(".status")
    .getByText("3 / 4 enabled", { exact: true })
    .waitFor();
  assert.match(await text(".status"), /3 . 4/);
  await title("Enable cylinder 1");
  await page.getByText("Details", { exact: true }).click();
  await page.locator(".cycle .plot").waitFor();
  await title("Close");
  await page.getByText("History", { exact: true }).click();
  const [history] = await Promise.all([
    page.waitForEvent("download"),
    click("dialog .primary"),
  ]);
  assert.equal(history.suggestedFilename(), "i4-history.csv");
  const header = (await readFile(await history.path(), "utf8")).split("\n")[0];
  for (const column of [
    "intake_C",
    "exhaust_C",
    "growth_um",
    "clearance_um",
    "heatOut_W",
  ])
    assert.ok(header.includes(column), column);
  await title("Close");
  await title("Play");
  await pause();
  await click(".machine");
  await page.getByText("Build engine", { exact: true }).click();
  await page.locator(".builder select").first().selectOption("V");
  await page.locator(".builder select").nth(2).selectOption("10");
  await click(".builder .primary");
  assert.match(await text(".machine"), /V10/);
  await click(".save button");
  await click("form .primary");
  const [setup] = await Promise.all([
    page.waitForEvent("download"),
    page.locator('[title="Export setup JSON"]').last().click(),
  ]);
  assert.ok(setup.suggestedFilename().startsWith("custom-V-"));
  await page.locator(".import input").setInputFiles(await setup.path());
  await page.locator(".savedList>div").nth(2).waitFor();
  await page.locator(".savedList>div").nth(2).locator("button").first().click();
  assert.match(await text(".machine"), /V10/);
  await click(".machine");
  const search = page.getByRole("searchbox", { name: "Search machines" });
  await search.fill("steam engine");
  // The governor lesson mentions a steam engine in its question.
  assert.equal(await page.locator(".choices button").count(), 6);
  await page.locator('[data-machine="governor-mill-load"]').waitFor();
  await search.fill("rocket");
  assert.equal(await page.locator(".choices button").count(), 3);
  await search.fill("no such machine");
  await exact("Reset search");
  assert.equal(
    await page.locator(".choices button").count(),
    machines.length + benches.length,
  );
  await search.fill("train");
  await search.press("Enter");
  assert.match(await text(".machine"), /Locomotive/);
  assert.equal(
    await page.locator("dialog[open]").count(),
    0,
    "Enter closes the picker",
  );
  await title("Enable sound");
  await exact("Steam cycle");
  await check();
  await title("Close");
  await title("Mute sound");
  await page.evaluate(() => {
    window.location.hash = "beam";
  });
  await page.locator(".machine").filter({ hasText: "Watt" }).waitFor();
  await check();
  for (const m of machines) {
    await click(".machine");
    await click('[data-machine="' + m.id + '"]');
    assert.match(await text(".machine"), new RegExp(m.name));
    for (const v of ["Exploded", "Assembled", "Cutaway"]) await title(v);
    await title("Thermal");
    await title(
      steamEngine(m)
        ? "Steam flow"
        : space(m)
          ? "Particles"
          : m.group === "Electric"
            ? "Field"
            : m.kind === "stirling"
              ? "Gas flow"
              : "Airflow",
    );
    await exact("Physics");
    if (steamEngine(m)) {
      await check();
      await exact("Explore steam");
      await check();
      if (m.kind === "newcomen") {
        await page
          .getByRole("button", { name: "Water injection", exact: true })
          .click();
        await page.getByRole("button", { name: "Travel", exact: true }).click();
        assert.match(await text(".pumpStroke"), /Rod · 0.00 m/);
        await exact("Indicator");
        await page
          .getByRole("button", { name: "Pump lift", exact: true })
          .click();
        await exact("Delivery");
      } else {
        assert.equal(
          await page.locator(".steamStates button").count(),
          m.kind === "marine" ? 6 : 4,
        );
        await page.locator(".steamStates button").last().click();
      }
      const [file] = await Promise.all([
        page.waitForEvent("download"),
        exact("Stations CSV"),
      ]);
      assert.match(
        await readFile(await file.path(), "utf8"),
        m.kind === "newcomen" ? /Mixed drain/ : /Exhaust/,
      );
      await exact("Boiling");
      const pressure = page.getByRole("dialog").getByRole("slider", {
        name:
          m.kind === "newcomen" ? "Atmospheric pressure" : "Boiler pressure",
      });
      const initialTemperature = await text(".heating p");
      await pressure.press("ArrowRight");
      assert.notEqual(await text(".heating p"), initialTemperature);
      await pressure.press("ArrowLeft");
      assert.equal(await text(".heating p"), initialTemperature);
      await page.getByRole("slider", { name: "Heat added" }).press("Home");
      assert.match(await text(".vaporRatio"), /0.00%/);
      await page.getByRole("slider", { name: "Heat added" }).press("End");
      assert.match(await text(".vaporRatio"), /100.00%/);
      await exact("Energy");
      await check();
      if (m.kind === "newcomen") {
        await exact("Pump stroke");
        await page
          .getByRole("button", { name: "Water injection", exact: true })
          .click();
        await exact("Saturation");
        assert.match(await text(".pumpStroke .legend"), /°C.*kPa/s);
        await exact("View phase in 3D");
        await page.locator('[title="Thermal"][aria-pressed="true"]').waitFor();
        assert.equal(await page.getByLabel("Cycle phase").inputValue(), "162");
        assert.match(await text(".steamPanel"), /Water injection/);
        await title("Step 5°");
        assert.equal(await page.getByLabel("Cycle phase").inputValue(), "167");
        await exact("History");
        await check();
        await title("Close");
      } else if (m.kind !== "steamTurbine") {
        await page
          .getByRole("dialog")
          .getByRole("button", { name: "Flywheel", exact: true })
          .click();
        await page.getByLabel("Trial inertia").press("End");
        assert.match(await text(".rotating"), /300%/);
        await exact("Driving torque");
        await exact("Net work");
        await page.getByLabel("Flywheel angle").press("Home");
        const [wheel] = await Promise.all([
          page.waitForEvent("download"),
          exact("Flywheel CSV"),
        ]);
        assert.match(
          await readFile(await wheel.path(), "utf8"),
          /trial_kg_m2,trial_rpm/,
        );
        await check();
        await exact("Cylinder ends");
        if (m.kind === "marine")
          await page.getByLabel("Expansion stage").selectOption("2");
        await exact("Indicator");
        await page.getByLabel("Inspect steam angle").press("End");
        assert.match(await text(".steamLab .legend"), /Head · .* bar/);
        await page
          .getByRole("dialog")
          .getByRole("button", {
            name: "Temperature",
            exact: true,
          })
          .click();
        assert.match(
          await text(".steamLab .legend"),
          /Head · .*°C.*Rod · .*°C/s,
        );
        await exact("View angle in 3D");
        await page.locator('[title="Thermal"][aria-pressed="true"]').waitFor();
        assert.equal(await page.getByLabel("Shaft angle").inputValue(), "359");
        await title("Step 5°");
        assert.equal(await page.getByLabel("Shaft angle").inputValue(), "4");
      } else await title("Close");
      await nav("Learn");
      await check();
      await nav("Analysis");
      await check();
      await nav("Simulator");
    }
    if (space(m)) {
      await check();
      if (m.id === "liquid") {
        await exact("Compare gases");
        assert.match(await text(".distributionDisplay"), /34.77%/);
        assert.equal(await page.locator(".chartBox .plot polygon").count(), 3);
        await exact("Cumulative");
        await page.getByLabel("Inspect molecular speed").press("Home");
        assert.match(await text(".distributionDisplay"), /0.00%/);
        await page.getByLabel("Inspect molecular speed").press("End");
        await exact("Density");
        await page.locator(".moleculeTiles button").nth(1).click();
        await page.locator("#sampleTemp").press("End");
        await check();
        await page.locator(".chartControls .pills button").nth(1).click();
        await page.getByLabel("Probe sweep").press("Home");
        await page.locator(".pageBody > button.text").click();
        assert.equal(await page.locator("#sampleTemp").inputValue(), "500");
        await nav("Learn");
        await page.locator(".rockets .pills button").nth(1).click();
        assert.equal(await page.locator(".rocketCards h3").count(), 3);
        await check();
        await nav("Simulator");
        assert.match(await text(".liveProbe"), /CO₂/);
        await title("Step particles");
        await exact("Compare materials");
        await page.locator(".samples button").nth(1).click();
        assert.match(await text(".liveProbe"), /Stainless/);
      } else {
        await nav("Analysis");
        await check();
        await nav("Learn");
        await check();
        await nav("Simulator");
      }
    }
    if (["r2", "alpha", "fan", "ram"].includes(m.id)) {
      await exact("Explore flow");
      if (m.id === "fan") {
        await page.locator(".flowLab .pills").getByText("Bypass").click();
        await page.locator(".stationSelect").getByText("Bypass exit").click();
        assert.match(await text(".flowLab h4"), /Bypass exit · static/);
      } else if (m.id === "alpha") {
        await exact("Helium mass");
        assert.match(await text(".flowLab .legend"), /Matrix/);
      } else if (m.id === "r2") {
        await page.locator('[aria-label="Flow chamber"]').selectOption("5");
      }
      const [gasFile] = await Promise.all([
        page.waitForEvent("download"),
        click(".flowLab .labHeader button"),
      ]);
      assert.equal(gasFile.suggestedFilename(), m.id + "-flow.csv");
      const records = (await readFile(await gasFile.path(), "utf8"))
        .trim()
        .split("\n");
      if (m.id === "fan") {
        assert.equal(records.length, 12);
        assert.match(records.at(-1)!, /Bypass exit,Static/);
      }
      if (m.id === "r2") assert.equal(records.length, 1082);
      if (m.id === "alpha") assert.equal(records.length, 362);
      await check();
      await title("Close");
    }
    if (m.id === "pmsm" || m.id === "induction") {
      await exact("Explore field");
      await exact("Hold sample");
      const vector = await text(".probeControls");
      await page.locator('[aria-label="Probe angle"]').press("Home");
      await page.locator('[aria-label="Distance from rotor"]').press("End");
      assert.notEqual(await text(".probeControls"), vector);
      const [magnetFile] = await Promise.all([
        page.waitForEvent("download"),
        click(".fieldLab .labHeader button:last-child"),
      ]);
      assert.equal(magnetFile.suggestedFilename(), m.id + "-gap.csv");
      const lines = (await readFile(await magnetFile.path(), "utf8"))
        .trim()
        .split("\n");
      assert.equal(lines.length, 361);
      assert.ok(lines[0].includes("tangential_T"));
      await check();
      await title("Close");
      await page.getByText("Compare materials", { exact: true }).click();
      await page.locator(".samples button").nth(1).click();
      assert.match(await text(".liveProbe"), /Aluminium/);
    }
    await title("Studio");
    await check();
    await page.getByText("Details", { exact: true }).click();
    if (m.group === "Electric")
      assert.ok(await page.locator(".powerbar").count());
    if (m.group === "Aviation" && m.id !== "prop")
      assert.ok(await page.locator(".station").count());
    await title("Close");
    console.log("OK", m.name);
  }
  await page.setViewportSize({ width: 390, height: 845 });
  await click(".machine");
  await page.locator(".choices button").first().click();
  await title("Part labels (L)");
  await page.locator(".labels").getByText("Exhaust header").click();
  await page.locator(".partProbe").waitFor();
  assert.ok(
    await page.evaluate(() => {
      const scene = document.querySelector("canvas")!.getBoundingClientRect();
      const card = document.querySelector(".part")!.getBoundingClientRect();
      const labels = document.querySelector(".labels")!.getBoundingClientRect();
      return (
        card.top >= scene.bottom &&
        Math.abs(scene.top - labels.top) < 1 &&
        Math.abs(scene.height - labels.height) < 1
      );
    }),
  );
  await title("Dismiss");
  await title("Part labels (L)");
  for (const width of [360, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 840 });
    for (const name of ["Simulator", "Analysis", "Learn"]) {
      await nav(name);
      await check();
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        width + " " + name,
      );
    }
  }
  await page.setViewportSize({ width: 360, height: 812 });
  for (const id of [
    "liquid",
    "ion",
    "sail",
    "steam",
    "newcomen",
    "marine",
    "steam-turbine",
    "beam",
  ]) {
    const selected = machines.find((m) => m.id === id)!;
    await page.evaluate((id) => {
      window.location.hash = id;
    }, id);
    await page.locator(".machine").filter({ hasText: selected.name }).waitFor();
    const overflow = async () => {
      await check();
      const extra = await page.evaluate(() => {
        const els = [
          document.documentElement,
          ...document.querySelectorAll("dialog,.page"),
        ];
        return Math.max(...els.map((e) => e.scrollWidth - e.clientWidth));
      });
      assert.ok(extra <= 1, id + " overflows on mobile by " + extra);
    };
    await overflow();
    if (space(selected)) {
      await page
        .locator(".orbitIntro")
        .getByRole("button", {
          name: id === "liquid" ? "Gas lab" : "Solar lab",
        })
        .click();
      await page.locator(".pageBody h1").waitFor();
      assert.equal(
        await page.evaluate(() => scrollY),
        0,
        "lab should open at top",
      );
      await overflow();
      await nav("Learn");
      await overflow();
      await nav("Simulator");
    } else {
      await exact("Steam cycle");
      await overflow();
      if (id === "newcomen") {
        await exact("Saturation");
        await overflow();
      }
      await exact("Boiling");
      await overflow();
      if (id === "beam" || id === "marine") {
        await page
          .getByRole("dialog")
          .getByRole("button", { name: "Flywheel", exact: true })
          .click();
        await overflow();
        await exact("Cylinder ends");
        await overflow();
      }
      await title("Close");
    }
  }
  // Keep using this tab for the rest of the library. A fresh page per
  // link misses transitions from a running preset or another animation.
  await page.setViewportSize({ width: 1366, height: 820 });
  for (const bench of benches) {
    await title("Select machine");
    await click('[data-machine="' + bench.id + '"]');
    await page
      .locator(".benchTitle h1")
      .filter({ hasText: bench.name })
      .waitFor();
    await page
      .locator(has3DModel(bench) ? ".vesselView canvas" : ".schematic > svg")
      .waitFor();
    assert.equal(await text(".benchTitle h1"), bench.name);
    assert.equal(await page.locator(".benchChecks .fail").count(), 0, bench.id);
    await check();
  }
  console.log(
    "Verified all " +
      (machines.length + benches.length) +
      " simulations in one tab",
  );
  console.log("Browser verification passed");
});
