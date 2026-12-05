// CS-32's A/B and size record, in Node (no GPU, no timing):
//
//   node spikes/shader-route/compare.mjs [--json]
//
// 1. The published naga-wasm (30.2.0, naga 30.0.1) against our native
//    translator (naga 30.0.2, `--unchecked`, since naga-wasm exposes no
//    bounds-check policies) on every entry point in generated/: is the GLSL
//    the same text?
// 2. Our translator built for wasm32 (`build.mjs --wasm`), run here, against
//    the native one's checked-in GLSL: does the WebAssembly build write the
//    same?
// 3. Sizes: naga-wasm's module and ours, raw and brotli (quality 11), the
//    native command, and the route's WGSL and GLSL per route.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants } from "node:zlib";
import { nagaPath, wasmPath } from "./store.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const GENERATED = join(here, "generated");
const require = createRequire(import.meta.url);

const brotli = (bytes) =>
  brotliCompressSync(bytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
  }).length;

const routes = JSON.parse(
  readFileSync(join(GENERATED, "index.json"), "utf8"),
).routes.map((name) =>
  JSON.parse(readFileSync(join(GENERATED, `${name}.json`), "utf8")),
);

// --- 1. naga-wasm against the native translator, both unchecked ------------
const nagaWasm = await import("naga-wasm");
const nagaWasmFile = require.resolve("naga-wasm/naga_bg.wasm");
const ab = [];
for (const route of routes) {
  for (const e of route.entries) {
    const wgsl = readFileSync(join(GENERATED, e.wgsl), "utf8");
    let theirs;
    try {
      theirs = nagaWasm.translate({
        from: "wgsl",
        source: wgsl,
        to: "glsl",
        options: {
          version: "300 es",
          stage: e.stage,
          entryPoint: e.entry,
          flags: { adjustCoordinateSpace: false },
        },
      });
    } catch (error) {
      theirs = { error: String(error.message ?? error).split("\n")[0] };
    }
    const r = spawnSync(
      nagaPath(),
      [join(GENERATED, e.wgsl), "--unchecked", `${e.stage}:${e.entry}`],
      { encoding: "utf8" },
    );
    const ours =
      r.status === 0
        ? JSON.parse(r.stdout).entries[0].glsl
        : { error: r.stderr.trim().split("\n")[0] };
    let verdict;
    if (typeof theirs === "string" && typeof ours === "string") {
      if (theirs === ours) {
        verdict = "same text";
      } else {
        const a = theirs.split("\n");
        const b = ours.split("\n");
        const differing = a.filter((line, i) => line !== b[i]).length;
        verdict = `differs: ${differing} of ${a.length} lines`;
      }
    } else if (typeof theirs !== "string" && typeof ours !== "string") {
      verdict = "both refuse";
    } else {
      verdict = `only ${typeof theirs === "string" ? "naga-wasm" : "ours"} writes it`;
    }
    ab.push({ route: route.name, entry: e.entry, verdict });
  }
}

// --- 2. our WebAssembly build against the native output ---------------------
const wasmRuns = [];
if (existsSync(wasmPath())) {
  const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath()));
  const x = instance.exports;
  const run = (flags, stage, entry, wgsl) => {
    const bytes = new TextEncoder().encode(`${flags}\n${stage} ${entry}\n\n${wgsl}`);
    const ptr = x.alloc(bytes.length);
    new Uint8Array(x.memory.buffer, ptr, bytes.length).set(bytes);
    const code = x.run(ptr, bytes.length);
    const text = new TextDecoder().decode(
      new Uint8Array(x.memory.buffer, x.result_ptr(), x.result_len()),
    );
    return code === 0 ? JSON.parse(text).entries[0].glsl : { error: text };
  };
  for (const route of routes) {
    for (const e of route.entries) {
      const wgsl = readFileSync(join(GENERATED, e.wgsl), "utf8");
      for (const [variant, flags] of [
        ["clipControl", ""],
        ["adjusted", "adjust"],
      ]) {
        const expected = e[variant];
        const got = run(flags, e.stage, e.entry, wgsl);
        const same =
          typeof got === "string"
            ? expected.file !== undefined &&
              got === readFileSync(join(GENERATED, expected.file), "utf8")
            : expected.error !== undefined;
        wasmRuns.push({ route: route.name, entry: e.entry, variant, same });
      }
    }
  }
}

// --- 3. sizes -----------------------------------------------------------------
const fileSize = (path) => {
  const bytes = readFileSync(path);
  return { bytes: bytes.length, brotli: brotli(bytes) };
};
const sizes = {
  nagaWasm: { version: "30.2.0 (naga 30.0.1)", ...fileSize(nagaWasmFile) },
  ours: existsSync(wasmPath())
    ? { version: "naga 30.0.2, wgsl-in + glsl-out", ...fileSize(wasmPath()) }
    : null,
  native: existsSync(nagaPath()) ? { bytes: statSync(nagaPath()).size } : null,
  routes: routes.map((route) => {
    const wgsl = route.entries.map((e) =>
      readFileSync(join(GENERATED, e.wgsl)),
    );
    const glsl = route.entries
      .filter((e) => e.clipControl.file)
      .map((e) => readFileSync(join(GENERATED, e.clipControl.file)));
    const sum = (list) => ({
      bytes: list.reduce((n, b) => n + b.length, 0),
      brotli: brotli(Buffer.concat(list)),
    });
    return { route: route.name, wgsl: sum(wgsl), glsl: sum(glsl) };
  }),
};

const report = { ab, wasmRuns, sizes };
if (process.argv.includes("--json")) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log("naga-wasm 30.2.0 against ours (both unchecked):");
  for (const r of ab) {
    console.log(`  ${r.route}.${r.entry}: ${r.verdict}`);
  }
  console.log(
    wasmRuns.length
      ? `our WebAssembly build: ${wasmRuns.filter((r) => r.same).length} of ${wasmRuns.length} outputs match the native build's`
      : "our WebAssembly build: not built (build.mjs --wasm)",
  );
  for (const r of wasmRuns.filter((r) => !r.same)) {
    console.log(`  differs: ${r.route}.${r.entry} (${r.variant})`);
  }
  const fmt = (s) => `${s.bytes} bytes, ${s.brotli} brotli`;
  console.log(`naga-wasm module: ${fmt(sizes.nagaWasm)}`);
  if (sizes.ours) {
    console.log(`our module: ${fmt(sizes.ours)}`);
  }
  if (sizes.native) {
    console.log(`native command: ${sizes.native.bytes} bytes`);
  }
  for (const r of sizes.routes) {
    console.log(`  ${r.route}: WGSL ${fmt(r.wgsl)}; GLSL ${fmt(r.glsl)}`);
  }
}
