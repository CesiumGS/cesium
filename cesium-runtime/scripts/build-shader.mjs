// Builds the shader module's WebAssembly (CS-57): the `cesium-shader` crate
// for `wasm32-unknown-unknown` with the pinned toolchain, as cargo links it
// (no wasm-opt, as the runtime's own module: CS-2004), and written to
// wasm/cesium_shader.wasm, with
// its size, brotli, recorded in wasm/cesium_shader.size.json.
//
//   node cesium-runtime/scripts/build-shader.mjs           # build and write
//   node cesium-runtime/scripts/build-shader.mjs --check   # build, and fail unless the committed files match
//
// It is naga at the one version the workspace pins, in a module of its own
// that a browser fetches lazily; the runtime's main module (build.mjs) links
// no naga. Like that module, this one is committed so 2.0's tests and builds
// need no Rust, and CI runs `--check`. The build is offline (`--offline
// --locked`) and leaves no machine's paths in the module.
import { execFileSync } from "node:child_process";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants } from "node:zlib";
import { WASM_RUSTFLAGS } from "./wasmFlags.mjs";

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");

const TARGET = "wasm32-unknown-unknown";
const BUILT = join(
  workspace,
  "target",
  TARGET,
  "release",
  "cesium_shader.wasm",
);
const SHIPPED = join(workspace, "wasm", "cesium_shader.wasm");
const SIZES = join(workspace, "wasm", "cesium_shader.size.json");

/** What wasm/cesium_shader.js calls. */
export const EXPORTS = [
  "memory",
  "cesium_shader_alloc",
  "cesium_shader_free",
  "cesium_shader_result_ptr",
  "cesium_shader_result_len",
  "cesium_shader_validate",
  "cesium_shader_names",
  "cesium_shader_glsl",
];

/** The module's size as a request would see it: bytes, and brotli at quality 11. */
export function sizes(bytes) {
  const brotli = brotliCompressSync(bytes, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
    },
  });
  return { bytes: bytes.length, brotliBytes: brotli.length };
}

function fail(message) {
  console.error(`cesium-runtime build-shader: ${message}`);
  process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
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
        "cesium-shader",
        "--lib",
      ],
      {
        cwd: workspace,
        stdio: ["ignore", "inherit", "inherit"],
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
    WebAssembly.Module.exports(new WebAssembly.Module(built)).map(
      (e) => e.name,
    ),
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
      fail("wasm/cesium_shader.wasm or its size record is missing; run `node scripts/build-shader.mjs` in cesium-runtime/");
    }
    if (!shipped.equals(built)) {
      fail(
        `wasm/cesium_shader.wasm (${shipped.length} bytes) isn't what the sources build to (${built.length} bytes); run \`node scripts/build-shader.mjs\` in cesium-runtime/ and commit it`,
      );
    }
    if (recorded !== record) {
      fail(
        "wasm/cesium_shader.size.json isn't the module's size; run `node scripts/build-shader.mjs` in cesium-runtime/ and commit it",
      );
    }
    console.log(
      `cesium-runtime: wasm/cesium_shader.wasm matches the sources (${record.replace(/\s+/g, " ").trim()})`,
    );
  } else {
    writeFileSync(SHIPPED, built);
    chmodSync(SHIPPED, 0o644);
    writeFileSync(SIZES, record);
    console.log(
      `cesium-runtime: wrote wasm/cesium_shader.wasm (${record.replace(/\s+/g, " ").trim()})`,
    );
  }
}
