// CS-1782: 2.0's engine in Deno on wgpu, from denoBuild.mjs's bundle.
//
//   deno run -A spikes/native-webgpu/denoRun.mjs box     --bundle <dir>
//   deno run -A spikes/native-webgpu/denoRun.mjs parity2 --bundle <dir> --out <dir>
//
// `box` is nodeEngineProbe.mjs's steps: `Engine.create()`, one unlit box to
// an `OffscreenTarget`, read back. `parity2` renders the parity scene's eight
// 2.0 images (parity2.ts) and writes them as parity2Run.mjs does, so
// `parity2Run.mjs compare` sets them beside the browser's. Deno has
// `navigator.gpu` and module workers of its own: nothing is stubbed.

/* global Deno */

import { parseArgs } from "node:util";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const { values, positionals } = parseArgs({
  args: Deno.args,
  allowPositionals: true,
  options: { bundle: { type: "string" }, out: { type: "string" } },
});
const [mode] = positionals;
if (!values.bundle || !["box", "parity2"].includes(mode)) {
  console.error("usage: denoRun.mjs box|parity2 --bundle <dir> [--out <dir>]");
  Deno.exit(2);
}

const steps = [];
const step = (name, ok, detail) => {
  steps.push({ name, ok, ...(detail ? { detail } : {}) });
};
const errors = [];
// A rejection nobody awaits: record it rather than lose it.
globalThis.addEventListener("unhandledrejection", (event) => {
  event.preventDefault();
  errors.push(`unhandled rejection: ${String(event.reason).split("\n")[0]}`);
});

const adapter = await navigator.gpu.requestAdapter();
const adapterInfo = {
  vendor: adapter?.info.vendor,
  architecture: adapter?.info.architecture,
  description: adapter?.info.description,
};
let bundle;
try {
  bundle = await import(pathToFileURL(join(values.bundle, "denoEntry.js")).href);
  step("load the bundle", true);
} catch (error) {
  step("load the bundle", false, String(error).split("\n")[0]);
}

if (bundle && mode === "box") {
  const { core } = bundle;
  let engine;
  try {
    engine = await core.Engine.create();
    step("Engine.create()", true);
  } catch (error) {
    step("Engine.create()", false, String(error).split("\n")[0]);
  }
  if (engine) {
    try {
      const world = engine.createWorld();
      world.addDraw({
        mesh: world.addMesh(core.createBox()),
        origin: core.vec3.vec3(0, 0, 0),
        model: core.mat4.mat4(),
        radius: Math.sqrt(3) / 2,
        color: [0.8, 0.3, 0.1, 1],
        unlit: true,
      });
      const target = new core.OffscreenTarget(64, 64);
      const view = engine.addView({
        target,
        world,
        clearColor: [0, 0, 0],
        background: "color",
      });
      core.vec3.set(view.camera.position, 0, -4, 0);
      core.vec3.set(view.camera.direction, 0, 1, 0);
      core.vec3.set(view.camera.up, 0, 0, 1);
      core.vec3.cross(view.camera.right, view.camera.direction, view.camera.up);
      engine.renderFrame();
      const pixels = await target.read();
      let lit = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] + pixels[i + 1] + pixels[i + 2] > 0) {
          lit++;
        }
      }
      step("render a box and read it back", lit > 0, `${lit} of 4096 pixels lit`);
    } catch (error) {
      step("render a box and read it back", false, String(error).split("\n")[0]);
    }
    // Let submitted work finish before destroy (README.md, "A destroy race").
    await engine.gpu.device.queue.onSubmittedWorkDone();
    await new Promise((resolve) => setTimeout(resolve, 0));
    engine.destroy();
  }
  console.log(
    JSON.stringify(
      { runtime: `Deno ${Deno.version.deno}`, adapter: adapterInfo, steps, errors },
      null,
      2,
    ),
  );
} else if (bundle && mode === "parity2") {
  if (!values.out) {
    console.error("parity2 needs --out <dir>");
    Deno.exit(2);
  }
  const images = (await bundle.renderParity2(bundle.core)).map((image) => ({
    camera: image.camera,
    variant: image.variant,
    rgba: bundle.toBase64(image.rgba),
  }));
  Deno.mkdirSync(values.out, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = join(values.out, `parity2-deno-${stamp}.json`);
  Deno.writeTextFileSync(
    file,
    `${JSON.stringify({
      date: new Date().toISOString(),
      host: "deno",
      runtime: `Deno ${Deno.version.deno}`,
      adapter: adapterInfo,
      errors,
      images,
    })}\n`,
  );
  console.log(`${images.length} images; ${errors.length} errors; wrote ${file}`);
} else {
  console.log(JSON.stringify({ steps, errors }, null, 2));
}
// The engine's workers and timers would keep Deno alive.
Deno.exit(steps.every((s) => s.ok) && errors.length === 0 ? 0 : 1);
