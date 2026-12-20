import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { actionTimeout, withChrome } from "../scripts/chrome";
import { benchById, decodeLab, encodeLab } from "../src/sim/workshop";
import { workshopModels } from "../src/sim/workshop/link";
import { benchDefaults } from "../src/sim/workshop/types";

const option = (name: string) =>
  process.argv
    .find((s) => s.startsWith("--" + name + "="))
    ?.slice(name.length + 3);
const ids = option("only")?.split(",") ?? [...workshopModels];
const shots = option("shots");
const detailed = process.argv.includes("--detailed");
if (shots) await mkdir(shots, { recursive: true });
await withChrome(async (browser, base) => {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 870 },
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(actionTimeout);
  const errors: string[] = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = new Proxy(
      HTMLCanvasElement.prototype.getContext,
      {
        apply(fn, canvas, args) {
          if (args[0] === "webgl2")
            args[1] = { ...args[1], preserveDrawingBuffer: true };
          return Reflect.apply(fn, canvas, args);
        },
      },
    );
  });
  const model = page.locator(".vesselView"),
    canvas = model.locator("canvas");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const slider = page.getByLabel("Cycle phase");
  const hash = () => decodeLab(new URL(page.url()).hash);
  async function capture() {
    return canvas.evaluate(async (node) => {
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      const el = node as HTMLCanvasElement,
        temp = document.createElement("canvas");
      const w = (temp.width = 320),
        h = (temp.height = Math.round((w * el.height) / el.width));
      const c = temp.getContext("2d")!;
      c.drawImage(el, 0, 0, w, h);
      const pixels = c.getImageData(0, 0, w, h).data;
      let visible = 0,
        margin = w,
        digest = 0;
      for (let i = 0; i < w * h; i++) {
        if (pixels[i * 4 + 3] < 80) continue;
        const x = i % w,
          y = Math.floor(i / w);
        margin = Math.min(margin, x, y, w - x - 1, h - y - 1);
        visible++;
        digest =
          (Math.imul(digest, 31) +
            pixels[i * 4] +
            3 * pixels[i * 4 + 1] +
            7 * pixels[i * 4 + 2]) |
          0;
      }
      return { visible, margin, digest };
    });
  }
  for (const id of ids) {
    const b = benchById(id)!;
    assert.ok(b && workshopModels.has(id), id);
    const p = benchDefaults(b);
    await page.goto(base + encodeLab(b, p, false, true));
    await page.locator('[data-bench="' + id + '"] .vesselTools').waitFor();
    await canvas.scrollIntoViewIfNeeded();
    assert.equal(await page.getByTitle("Play animation").count(), 1, id);
    const start = await capture();
    if (shots)
      await model.screenshot({ path: shots + "/" + id + ".jpg", quality: 93 });
    assert.ok(start.visible > 350, id + " empty " + JSON.stringify(start));
    assert.ok(start.margin > 0, id + " clipped " + JSON.stringify(start));
    await slider.fill("0.237");
    const changed = await capture();
    assert.notEqual(
      changed.digest,
      start.digest,
      id + " responds to scrubbing",
    );
    assert.ok(changed.margin > 0, id + " clipped after scrubbing");
    if (detailed || id === ids[0]) {
      await button("Part labels").click();
      const labels = model.locator(".labels.visible button");
      assert.ok((await labels.count()) >= 2, id + " labels");
      if (shots)
        await model.screenshot({
          path: shots + "/" + id + "-labels.jpg",
          quality: 93,
        });
      await labels.first().click();
      await button("Part labels").click();
      await button("Reset camera").click();
      const toggle = model.locator(".vesselTools button").first();
      if ((await toggle.innerText()).trim()) {
        await toggle.click();
        if (shots)
          await model.screenshot({
            path: shots + "/" + id + "-alternate.jpg",
            quality: 93,
          });
        const alternate = await capture();
        assert.ok(alternate.margin > 0, id + " clipped in its alternate view");
        assert.notEqual(alternate.digest, changed.digest, id + " alternate");
      }
      await button("Inspect machinery").click();
      const close = await capture();
      assert.notEqual(close.digest, changed.digest, id + " zoom");
      const c = b.controls
        .filter((group) => group.visible?.(p) ?? true)
        .flatMap((group) => group.items)
        .find((c) => !c.options)!;
      const next = c.value < c.max ? c.value + c.step : c.value - c.step;
      await page.getByLabel(c.label, { exact: true }).fill(String(next));
      assert.equal(hash().view, "3d");
      assert.ok(Math.abs(hash().p[c.key] - next) < 1e-7);
      assert.ok((await capture()).visible > 100, id + " after edit");
      await button("Reset camera").click();
      await page.setViewportSize({ width: 390, height: 844 });
      await canvas.scrollIntoViewIfNeeded();
      const phone = await capture();
      assert.ok(
        phone.margin > 0 && phone.visible > 200,
        id + " phone " + JSON.stringify(phone),
      );
      if (shots)
        await model.screenshot({
          path: shots + "/" + id + "-phone.jpg",
          quality: 93,
        });
      assert.ok(
        await model.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        id + " overflow",
      );
      assert.ok(
        await model.evaluate((el) => {
          const viewport = el.querySelector("canvas")!.getBoundingClientRect();
          const toolbar = el
            .querySelector(".vesselTools")!
            .getBoundingClientRect();
          const caption = el
            .querySelector(".modelCaption")!
            .getBoundingClientRect();
          const trace = el
            .querySelector(".modelTrace")
            ?.getBoundingClientRect();
          return (
            toolbar.bottom <= viewport.top &&
            caption.top >= viewport.bottom &&
            (!trace || trace.right <= toolbar.left)
          );
        }),
        id + " overlays the mobile model",
      );
      if (detailed) {
        await page.setViewportSize({ width: 320, height: 667 });
        await button("Part labels").click();
        const collisions = await labels.evaluateAll((buttons) => {
          const bounds = buttons[0].parentElement!.getBoundingClientRect();
          const visible = buttons
            .filter((b) => getComputedStyle(b).visibility !== "hidden")
            .map((b) => b.getBoundingClientRect());
          return (
            visible.length < 2 ||
            visible.some(
              (a, i) =>
                a.left < bounds.left ||
                a.right > bounds.right ||
                a.top < bounds.top ||
                a.bottom > bounds.bottom ||
                visible
                  .slice(i + 1)
                  .some(
                    (b) =>
                      a.right > b.left &&
                      a.left < b.right &&
                      a.bottom > b.top &&
                      a.top < b.bottom,
                  ),
            )
          );
        });
        assert.equal(collisions, false, id + " narrow phone labels");
        await button("Part labels").click();
      }
      await page.setViewportSize({ width: 1366, height: 870 });
      await button("Diagram").click();
      await page.locator(".schematic > svg").waitFor();
      assert.equal(hash().view, undefined);
      assert.equal(await slider.inputValue(), "0.237");
      await button("3D model").click();
      await canvas.waitFor();
      assert.equal(hash().view, "3d");
      assert.equal(await slider.inputValue(), "0.237");
    }
    assert.deepEqual(errors, [], id);
    assert.doesNotMatch(await model.innerText(), /NaN|undefined|Infinity/);
    console.log(id, start.visible, "pixels, margin", start.margin, "px");
  }
  console.log("Verified " + ids.length + " Workshop models");
  // Simulate a browser without WebGL2. Diagram controls and settings
  // must remain accessible even when the initial URL requests 3D.
  const fallback = await browser.newPage({ serviceWorkers: "block" });
  fallback.setDefaultTimeout(actionTimeout);
  fallback.on("pageerror", (e) => errors.push(e.message));
  await fallback.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = new Proxy(
      HTMLCanvasElement.prototype.getContext,
      {
        apply(fn, canvas, args) {
          return args[0] === "webgl2" ? null : Reflect.apply(fn, canvas, args);
        },
      },
    );
  });
  await fallback.goto(base + "#lab/swashplate-pump?v=1&angle=-12&view=3d");
  await fallback
    .getByText("WebGL 2 is unavailable.", { exact: false })
    .waitFor();
  await fallback.getByRole("button", { name: "Diagram", exact: true }).click();
  await fallback.locator(".schematic > svg").waitFor();
  const link = decodeLab(new URL(fallback.url()).hash);
  assert.equal(link.p.angle, -12);
  assert.equal(link.view, undefined);
  assert.deepEqual(errors, []);
  await fallback.close();
});
