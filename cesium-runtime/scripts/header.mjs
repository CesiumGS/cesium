// Writes the C interface's header (CS-1781): cbindgen, pinned in
// tools/cbindgen (its own Cargo.lock), reads crates/c/src/lib.rs and
// crates/c/cbindgen.toml, and the header goes to c/cesium_runtime.h.
//
//   node cesium-runtime/scripts/header.mjs           # generate and write
//   node cesium-runtime/scripts/header.mjs --check   # fail unless the committed header is what the sources generate
//
// The header is committed, so a change to the exports is a visible diff and
// a host needs no Rust to read it; `npm run runtime:check` runs `--check`.
// The generator builds offline (`--offline --locked`) with the pinned
// toolchain (rust-toolchain.toml); its crates are fetched once with
// `cargo fetch --locked --manifest-path tools/cbindgen/Cargo.toml`.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");

const CRATE = join(workspace, "crates", "c");
const HEADER = join(workspace, "c", "cesium_runtime.h");

function fail(message) {
  console.error(`cesium-runtime header: ${message}`);
  process.exit(1);
}

let generated;
try {
  generated = execFileSync(
    "cargo",
    [
      "run",
      "--quiet",
      "--release",
      "--offline",
      "--locked",
      "--manifest-path",
      join(workspace, "tools", "cbindgen", "Cargo.toml"),
      // Under the workspace's ignored target folder.
      "--target-dir",
      join(workspace, "target", "cbindgen"),
      "--",
      CRATE,
    ],
    {
      cwd: workspace,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
} catch {
  fail(
    "the generator failed (its crates: `cargo fetch --locked --manifest-path tools/cbindgen/Cargo.toml` in cesium-runtime/, once)",
  );
}

if (check) {
  let committed;
  try {
    committed = readFileSync(HEADER, "utf8");
  } catch {
    fail(
      "c/cesium_runtime.h is missing; run `node cesium-runtime/scripts/header.mjs`",
    );
  }
  if (committed !== generated) {
    fail(
      "c/cesium_runtime.h isn't what crates/c generates; run `node cesium-runtime/scripts/header.mjs` and commit it",
    );
  }
  console.log(
    "cesium-runtime: c/cesium_runtime.h matches crates/c's exports",
  );
} else {
  writeFileSync(HEADER, generated);
  console.log("cesium-runtime: wrote c/cesium_runtime.h");
}
