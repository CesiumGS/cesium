// rustfmt and clippy over cesium-runtime's crates, on the pinned toolchain
// (CS-1957). Both come with rust-toolchain.toml's `components`.
//
//   node cesium-runtime/scripts/lint.mjs           # check both, and fail on drift
//   node cesium-runtime/scripts/lint.mjs --fix     # run `cargo fmt --all`, then check
//
// The workspace is checked with every target (tests, examples, benches), and
// the header generator (tools/cbindgen, outside the workspace) with the same
// two commands. Clippy denies every warning; a lint that is wrong for a piece
// of code is allowed on that item with a comment, and listed in the README.
// Nothing here reads a file outside this folder, Cargo's home or the
// toolchain.
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const runtime = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Runs `cargo` with `args` in `cwd`, output shown; true when it exits 0. */
function cargo(args, cwd) {
  console.log(`cesium-runtime lint: cargo ${args.join(" ")}  (${cwd === runtime ? "workspace" : "tools/cbindgen"})`);
  const run = spawnSync("cargo", args, { cwd, stdio: "inherit" });
  if (run.error) {
    console.error(`cesium-runtime lint: couldn't run cargo: ${run.error.message}`);
    return false;
  }
  return run.status === 0;
}

const flag = process.argv[2];
if (flag !== undefined && flag !== "--fix") {
  console.error("usage: lint.mjs [--fix]");
  process.exit(2);
}
if (flag === "--fix") {
  cargo(["fmt", "--all"], runtime);
  cargo(["fmt"], join(runtime, "tools", "cbindgen"));
}
const steps = [
  [["fmt", "--all", "--check"], runtime],
  [["clippy", "--workspace", "--all-targets", "--offline", "--locked", "--", "-D", "warnings"], runtime],
  [["fmt", "--check"], join(runtime, "tools", "cbindgen")],
  [["clippy", "--offline", "--locked", "--", "-D", "warnings"], join(runtime, "tools", "cbindgen")],
];
let failed = false;
for (const [args, cwd] of steps) {
  failed = !cargo(args, cwd) || failed;
}
if (failed) {
  console.error("cesium-runtime lint: failed; `node scripts/lint.mjs --fix` formats, and clippy's findings are fixed by hand (in cesium-runtime/)");
  process.exit(1);
}
console.log("cesium-runtime lint: rustfmt and clippy pass");
