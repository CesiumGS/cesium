// CS-1782: how far 2.0's engine gets in Node with no browser. Vite's module
// runner loads `packages/core/src/index.ts` (it resolves the engine's `?raw`,
// `?url` and `?worker&url` imports, as a native host's build would), then the
// probe tries `Engine.create()` with an `OffscreenTarget` and one box: with no
// `navigator.gpu` it stops at the device, and says so.
//
// With Dawn's `webgpu` package (this folder's package.json: `pnpm install
// --ignore-workspace` here), `--dawn` puts its `navigator.gpu` and WebGPU
// globals in place first, and the probe renders the box and reads it back.
// Before `engine.destroy()` it lets submitted work finish, as a host should;
// `--race` destroys at once instead, which shows the GPU timer's destroy race
// (README.md).
//
//   node spikes/native-webgpu/nodeEngineProbe.mjs [--dawn | --fake] [--race]

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
// Vite is the repository root's, not this folder's (package.json here holds
// only the spike's native hosts).
// eslint-disable-next-line n/no-extraneous-import
import { createServer, createServerModuleRunner } from "vite";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const steps = [];
const step = (name, ok, detail) => {
  steps.push({ name, ok, ...(detail ? { detail } : {}) });
};
// Node ends the process on an unhandled rejection, where a page only logs
// it: record it as a failed step instead, and print the steps again.
process.on("unhandledRejection", (reason) => {
  step("no unhandled rejection", false, String(reason).split("\n")[0]);
  console.log(JSON.stringify({ steps }, null, 2));
  process.exitCode = 1;
});

if (process.argv.includes("--dawn")) {
  try {
    // Dawn's Node binding: `create(flags)` returns a GPU, `globals` the
    // WebGPU constants (GPUBufferUsage and the rest).
    const { create, globals } = await import("webgpu");
    Object.assign(globalThis, globals);
    Object.defineProperty(globalThis.navigator, "gpu", {
      value: create([]),
      configurable: true,
    });
    step("Dawn's navigator.gpu", true);
  } catch (error) {
    step("Dawn's navigator.gpu", false, String(error).split("\n")[0]);
  }
}

const server = await createServer({
  root,
  configFile: join(root, "vite.config.ts"),
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  appType: "custom",
  logLevel: "error",
});
const runner = createServerModuleRunner(server.environments.ssr);
try {
  if (process.argv.includes("--fake")) {
    // The test suite's stand-in device: it draws nothing (every read back is
    // zeros), but checks that the probe's engine calls run end to end.
    const fake = await runner.import("/test/fakeGpu.ts");
    fake.installGpuGlobals();
    fake.installFakeNavigator(undefined);
    step("the test suite's stand-in device", true);
  } else if (typeof Worker === "undefined") {
    // Node has no Web Worker, and the content workers start with the engine:
    // an idle stub (the test suite's) lets the engine start with no content.
    // A real host adapts worker_threads (README.md).
    const fake = await runner.import("/test/fakeGpu.ts");
    fake.installGpuGlobals();
    step("an idle stub Worker (Node has no Web Worker)", true);
  }
  let core;
  try {
    core = await runner.import("/packages/core/src/index.ts");
    step("load @cesium/core's module graph", true);
  } catch (error) {
    step("load @cesium/core's module graph", false, String(error).split("\n")[0]);
  }
  if (core) {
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
        // One unlit box, 1 m on a side, at the origin, seen from 4 m away
        // (parity/main.ts adds its boxes the same way).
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
          if (pixels[i] + pixels[i + 1] + pixels[i + 2] > 0) {lit++;}
        }
        step("render a box and read it back", lit > 0, `${lit} of 4096 pixels lit`);
      } catch (error) {
        step("render a box and read it back", false, String(error).split("\n")[0]);
      }
      if (!process.argv.includes("--race")) {
        // The GPU timer's readbacks map after their tick's work is done.
        await engine.gpu.device.queue.onSubmittedWorkDone();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      engine.destroy?.();
    }
  }
} finally {
  await runner.close();
  await server.close();
}
console.log(JSON.stringify({ runtime: `Node ${process.versions.node}`, steps }, null, 2));
