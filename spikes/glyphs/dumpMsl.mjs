// Prints the Metal Shading Language Chrome's WebGPU makes from CS-1333's
// glyph kernels, for AGENTS.md's GPU safety rule (read the Metal output
// before a changed kernel's first browser run). scripts/dumpMsl.mjs does
// this for compute entry points; these are render pipelines, so this builds
// each one with the spike's own targets.
//
//   node spikes/glyphs/dumpMsl.mjs coverage|field
//
// macOS (Metal) only; take the gpu lock around it.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const method = process.argv[2];
if (method !== "coverage" && method !== "field") {
  console.error("Usage: node spikes/glyphs/dumpMsl.mjs coverage|field");
  process.exit(2);
}
const code =
  readFileSync(join(here, "common.wgsl"), "utf8") +
  readFileSync(join(here, `${method}.wgsl`), "utf8");
const browser = await chromium.launch({
  headless: false,
  args: [
    "--enable-unsafe-webgpu",
    "--enable-dawn-features=dump_shaders,disable_symbol_renaming",
  ],
});
try {
  const page = await browser.newPage();
  const dumped = [];
  page.on("console", (m) => {
    if (m.text().startsWith("/* Dumped generated MSL */")) {
      dumped.push(m.text());
    }
  });
  const origin = "https://msl.dump.invalid/";
  await page.route(`${origin}**`, (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto(origin);
  const errors = await page.evaluate(async (code) => {
    const adapter = await navigator.gpu.requestAdapter();
    const device = await adapter.requestDevice();
    const module = device.createShaderModule({ code });
    const failed = [];
    const info = await module.getCompilationInfo();
    for (const m of info.messages) {
      if (m.type === "error") {
        failed.push(`${m.lineNum}:${m.linePos} ${m.message}`);
      }
    }
    const over = {
      color: { srcFactor: "one", dstFactor: "one-minus-src" },
      alpha: { srcFactor: "one", dstFactor: "one-minus-src" },
    };
    const min = {
      color: { srcFactor: "one", dstFactor: "one", operation: "min" },
      alpha: { srcFactor: "one", dstFactor: "one", operation: "min" },
    };
    const builds = [
      [
        "fsQuality",
        [
          { format: "rgba16float", blend: over },
          { format: "r16float", blend: min },
        ],
      ],
      ["fsDraw", [{ format: "rgba8unorm" }]],
    ];
    for (const [entryPoint, targets] of builds) {
      device.pushErrorScope("validation");
      await device
        .createRenderPipelineAsync({
          layout: "auto",
          vertex: { module, entryPoint: "vs" },
          fragment: { module, entryPoint, targets },
        })
        .catch((e) => failed.push(`${entryPoint}: ${e.message}`));
      const error = await device.popErrorScope();
      if (error) {
        failed.push(`${entryPoint}: ${error.message}`);
      }
    }
    device.destroy();
    return failed;
  }, code);
  // Dawn logs asynchronously.
  await new Promise((r) => setTimeout(r, 1000));
  for (const e of errors) {
    console.error(e);
  }
  console.log(dumped.join("\n\n"));
  if (dumped.length === 0 || errors.length > 0) {
    console.error("No MSL dumped, or the pipelines failed.");
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
