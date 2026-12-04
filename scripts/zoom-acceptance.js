/**
 * Camera zoom acceptance checks for ScreenSpaceZoomCameraController.
 *
 * Drives the "Camera Zoom Controller Acceptance — Development" Sandcastle
 * (packages/sandcastle/gallery/camera-zoom-acceptance-dev) with Playwright, runs 12 zoom
 * scenarios, and prints the example's overshoot / underground tripwire totals for each.
 * Criteria are adapted from swissgeol-viewer-app PR #2069 (docs/camera-zoom.md).
 *
 * Running:
 *   1. Build Sandcastle so the example is included:
 *        npm run build-sandcastle
 *   2. Start the dev server in its own terminal and leave it running:
 *        npm start
 *   3. In a second terminal, run the checks. --headed opens a visible Chromium window so
 *      you can watch each scenario live; omit it to run headless:
 *        node scripts/zoom-acceptance.js --headed
 *
 *   If Playwright's browser is missing, install it with: npx playwright install chromium
 *   To target another server, set SANDCASTLE_URL to the example's standalone.html URL.
 *   A full run takes several minutes, because each scenario reloads the page and waits for terrain.
 *
 * Scenarios: steady zoom, hard flick, off-center pointer, zoom in then out, slow frames
 * (+250 ms, +1000 ms), minimumZoomDistance 500 m, 50 m with slow frames, inertia on,
 * damping off, translucent globe, default (non-terrain) pick, zoom during initial terrain load.
 *
 * Output: one line per scenario, "Overshoots: N, underground frames: M", followed by up to
 * three warnings. A screenshot of the end state is saved to /tmp/zoom-<scenario>.png.
 *   - Overshoot: the controller moved the camera past the target it picked that frame.
 *     Any nonzero count is a controller bug.
 *   - Underground: the camera ended a frame below globe.getHeight(). A few warnings while
 *     terrain tiles refine can be false positives; persistent ones are real. Compare the
 *     logged "picked target" height with the terrain height to tell a bad pick (target far
 *     below the terrain) from the controller passing the target.
 */
import { chromium } from "@playwright/test";

const url =
  process.env.SANDCASTLE_URL ??
  "http://localhost:8080/Apps/Sandcastle2/standalone.html?id=camera-zoom-acceptance-dev";
const headed = process.argv.includes("--headed");

const browser = await chromium.launch({
  headless: !headed,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

const log = [];
page.on("console", (msg) => log.push(msg.text()));
page.on("pageerror", (err) => log.push(`PAGE ERROR: ${err.message}`));

await page.goto(url);

// The example may render directly or inside the bucket iframe.
async function getFrame() {
  for (let i = 0; i < 60; i++) {
    for (const frame of page.frames()) {
      if (await frame.$("#cesiumContainer canvas").catch(() => null)) {
        return frame;
      }
    }
    await page.waitForTimeout(500);
  }
  throw new Error("Cesium canvas not found");
}
let frame = await getFrame();
// Let terrain stream in.
await page.waitForTimeout(8000);

const canvasBox = await (
  await frame.$("#cesiumContainer canvas")
).boundingBox();
const center = {
  x: canvasBox.x + canvasBox.width / 2,
  y: canvasBox.y + canvasBox.height / 2,
};

async function setToggle(label, checked) {
  // Sandcastle toggles are a div.stratakit-mimic-field wrapping an input and a label; the div handles clicks.
  const field = frame.locator(
    `#toolbar .stratakit-mimic-field:has(label:text-is("${label}"))`,
  );
  if ((await field.locator("input").isChecked()) !== checked) {
    await field.click();
  }
}
async function selectMenu(optionText) {
  const select = frame.locator(
    `#toolbar select:has(option:text-is("${optionText}"))`,
  );
  await select.selectOption({ label: optionText });
}
async function click(text) {
  await frame.locator(`#toolbar button:text-is("${text}")`).click();
}
async function report() {
  const before = log.length;
  await click("Report");
  await page.waitForTimeout(100);
  return log.slice(before).find((l) => l.startsWith("Overshoots"));
}
async function scroll({
  deltaY = -300,
  count = 40,
  interval = 30,
  at = center,
}) {
  await page.mouse.move(at.x, at.y);
  for (let i = 0; i < count; i++) {
    await page.mouse.wheel(0, deltaY);
    await page.waitForTimeout(interval);
  }
  await page.waitForTimeout(3000);
}

const results = [];
async function scenario(name, setup, action) {
  await page.reload();
  frame = await getFrame();
  await page.waitForTimeout(6000);
  await setup?.();
  await click("Reset counters");
  const warningsBefore = log.length;
  await action();
  const result = await report();
  const warnings = log
    .slice(warningsBefore)
    .filter(
      (l) => l.startsWith("Overshoot #") || l.startsWith("Underground #"),
    );
  results.push({ name, result, warnings: warnings.slice(0, 3) });
  await page.screenshot({
    path: `/tmp/zoom-${name.replace(/\W+/g, "-")}.png`,
  });
  console.log(`${name}: ${result}`);
  for (const w of warnings.slice(0, 3)) {
    console.log(`    ${w}`);
  }
}

const steady = () => scroll({ deltaY: -150, count: 60, interval: 50 });
const flick = () => scroll({ deltaY: -2000, count: 20, interval: 5 });

await scenario("1 steady zoom", null, steady);
await scenario("2 hard flick", null, flick);
await scenario("3 pointer off-center", null, () =>
  scroll({
    deltaY: -1000,
    count: 30,
    interval: 10,
    at: { x: center.x - 300, y: center.y + 150 },
  }),
);
await scenario("4 zoom in then out", null, async () => {
  await flick();
  await scroll({ deltaY: 1000, count: 20, interval: 10 });
});
await scenario(
  "5a slow frames +250ms",
  () => selectMenu("Frame time: +250 ms"),
  flick,
);
await scenario(
  "5b slow frames +1000ms",
  () => selectMenu("Frame time: +1000 ms"),
  () => scroll({ deltaY: -2000, count: 8, interval: 5 }),
);
await scenario(
  "6 min distance 500m",
  () => selectMenu("Minimum zoom distance: 500 m"),
  flick,
);
await scenario(
  "7 min distance 50m + slow",
  async () => {
    await selectMenu("Minimum zoom distance: 50 m");
    await selectMenu("Frame time: +250 ms");
  },
  flick,
);
await scenario("8 inertia on", () => setToggle("Inertia", true), flick);
await scenario("9 damping off", () => setToggle("Damping", false), flick);
await scenario(
  "10 translucent globe",
  () => setToggle("Translucent globe", true),
  flick,
);
await scenario(
  "11 pick terrain off",
  () => setToggle("Pick terrain", false),
  flick,
);
await scenario("12 fresh load", null, flick);

const errors = log.filter((l) => l.startsWith("PAGE ERROR"));
if (errors.length > 0) {
  console.log("\nPage errors:");
  for (const e of [...new Set(errors)]) {
    console.log(`  ${e}`);
  }
}

await browser.close();
