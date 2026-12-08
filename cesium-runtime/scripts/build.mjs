// Builds the runtime's WebAssembly package (CS-1324): the `cesium-runtime-wasm`
// crate for `wasm32-unknown-unknown` with the pinned toolchain
// (rust-toolchain.toml) and written to wasm/cesium_runtime.wasm as cargo
// links it: no wasm-opt (CS-2004, the owner's answer of 2026-12-07).
//
//   node cesium-runtime/scripts/build.mjs           # build and write
//   node cesium-runtime/scripts/build.mjs --check   # build, and fail unless the committed module matches
//
// The module is committed, as the engine's generated shaders are, so Cesium
// 2.0's tests and builds need no Rust; CI runs `--check` with the pinned
// toolchain, so the committed bytes are what the sources build to. The build
// is offline (`--offline --locked`) and leaves no machine's paths in the module
// (`--remap-path-prefix`). It builds only the runtime's own crates: the shader
// module's naga is no part of it.
//
// Its size, in bytes and brotli at quality 11, goes in
// wasm/cesium_runtime.size.json, as the shader module's does.
//
// It also checks that wasm/package.json's version is the workspace's
// (Cargo.toml), and that the module exports what the job types call.
import { execFileSync } from "node:child_process";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sizes } from "./build-shader.mjs";
import { WASM_RUSTFLAGS } from "./wasmFlags.mjs";

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");

const TARGET = "wasm32-unknown-unknown";
const BUILT = join(
  workspace,
  "target",
  TARGET,
  "release",
  "cesium_runtime_wasm.wasm",
);
const SHIPPED = join(workspace, "wasm", "cesium_runtime.wasm");
/** Its size record, as the shader module's: bytes, and brotli at quality 11. */
const SIZES = join(workspace, "wasm", "cesium_runtime.size.json");

/** What the job types (wasm/cesium_runtime_jobs.js) call. */
export const EXPORTS = [
  "memory",
  "cesium_runtime_version",
  "cesium_runtime_alloc",
  "cesium_runtime_free",
  "cesium_runtime_scale_f32",
  "cesium_runtime_job",
  "cesium_runtime_source_open",
  "cesium_runtime_source_feed",
  "cesium_runtime_source_tile",
  "cesium_runtime_source_decode",
  "cesium_runtime_tileset_decode",
  "cesium_runtime_result_status",
  "cesium_runtime_result_data",
  "cesium_runtime_result_bytes",
  "cesium_runtime_result_release",
  "cesium_runtime_time_evaluate",
];

/** The workspace's version, from Cargo.toml's `[workspace.package]`. */
export function workspaceVersion(text) {
  const section = text.split(/^\[workspace\.package\]\s*$/m)[1] ?? "";
  const match = /^version\s*=\s*"([^"]+)"/m.exec(section.split(/^\[/m)[0]);
  if (!match) {
    throw new Error("Cargo.toml has no [workspace.package] version");
  }
  return match[1];
}

function fail(message) {
  console.error(`cesium-runtime build: ${message}`);
  process.exit(1);
}

const version = workspaceVersion(
  readFileSync(join(workspace, "Cargo.toml"), "utf8"),
);
const pkg = JSON.parse(
  readFileSync(join(workspace, "wasm", "package.json"), "utf8"),
);
if (pkg.version !== version) {
  fail(
    `wasm/package.json is version ${pkg.version}, the workspace ${version}; change them together`,
  );
}

// Path prefixes the compiler would record (panic locations, debug names):
// this folder and Cargo's home, so the bytes don't depend on the checkout.
const cargoHome = process.env.CARGO_HOME ?? join(homedir(), ".cargo");
const rustflags = [
  `--remap-path-prefix=${workspace}=cesium-runtime`,
  `--remap-path-prefix=${cargoHome}=cargo`,
  ...WASM_RUSTFLAGS,
].join("\u001f");

try {
  execFileSync(
    "cargo",
    [
      "build",
      "--release",
      "--offline",
      "--locked",
      "--target",
      TARGET,
      "-p",
      "cesium-runtime-wasm",
    ],
    {
      cwd: workspace,
      stdio: ["ignore", "inherit", "inherit"],
      // CARGO_ENCODED_RUSTFLAGS takes precedence over RUSTFLAGS and keeps
      // a path with spaces whole.
      env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: rustflags },
    },
  );
} catch {
  fail(
    "cargo build failed (the toolchain is rust-toolchain.toml's; rustup installs it)",
  );
}

const built = readFileSync(BUILT);
const names = new Set(
  WebAssembly.Module.exports(new WebAssembly.Module(built)).map((e) => e.name),
);
const missing = EXPORTS.filter((name) => !names.has(name));
if (missing.length > 0) {
  fail(`the module doesn't export ${missing.join(", ")}`);
}

const record = `${JSON.stringify(sizes(built), null, 2)}\n`;

if (check) {
  let shipped;
  let recorded;
  try {
    shipped = readFileSync(SHIPPED);
    recorded = readFileSync(SIZES, "utf8");
  } catch {
    fail(
      "wasm/cesium_runtime.wasm or its size record is missing; run `node scripts/build.mjs` in cesium-runtime/",
    );
  }
  if (!shipped.equals(built)) {
    fail(
      `wasm/cesium_runtime.wasm (${shipped.length} bytes) isn't what the sources build to (${built.length} bytes); run \`node scripts/build.mjs\` in cesium-runtime/ and commit it`,
    );
  }
  if (recorded !== record) {
    fail(
      "wasm/cesium_runtime.size.json isn't the module's size; run `node scripts/build.mjs` in cesium-runtime/ and commit it",
    );
  }
  console.log(
    `cesium-runtime: wasm/cesium_runtime.wasm matches the sources (version ${version}, ${built.length} bytes)`,
  );
} else {
  writeFileSync(SHIPPED, built);
  writeFileSync(SIZES, record);
  // A data file, not a program: the linker marks its output executable.
  chmodSync(SHIPPED, 0o644);
  console.log(
    `cesium-runtime: wrote wasm/cesium_runtime.wasm (version ${version}, ${built.length} bytes)`,
  );
}
