// The seeded cross-build math check (CS-1812): the runtime's math crate built
// for this machine's architecture, for wasm32 and, on an Apple silicon Mac
// with Rosetta, for x86_64, run on the same seeded inputs (crates/math/src/
// seeded.rs) and compared line by line, bit for bit. Every group (22
// elementary functions; 6 geodetic functions on 3 ellipsoids) gets 2,048
// inputs by default, from integer-only arithmetic, so every build makes the
// same inputs. A difference prints the group, the input and each build's
// result; any difference exits 1.
//
//   node cesium-runtime/scripts/math-cross-build.mjs
//       [--seed <hex>] [--count <n>] [--no-x86_64] [--require-avx-fma]
//
// Builds with the pinned toolchain, offline and locked. The builds it can
// make here are listed first; one it can't make is named with the command
// that makes it, and is not counted as agreeing.
//
// On a machine whose own architecture is x86_64 (the Windows laptop, a Linux
// runner) this compares the native x86_64 build with wasm32, and the checks
// against the committed arm64 record are `cargo test -p cesium-math --test
// seeded_record` (the native half) and `node scripts/math-vectors.mjs` (wasm32).
//
// Rosetta 2 doesn't report AVX or FMA to a program, so a Rosetta x86_64 run
// takes pxfm's generic arithmetic everywhere. The run-time AVX and FMA paths
// (f_exp, f_expm1, f_atan, f_atan2, f_cbrt) run only on an x86_64 CPU that
// has them, so that half of the claim needs a real x86_64 machine (a Linux
// runner, the Windows laptop). It hasn't been run on one yet; CS-1813 will add
// it to CI. Each build's description line says which arithmetic it had, and
// the script ends by saying whether the AVX and FMA paths ran.
// `--require-avx-fma` exits 1 when they didn't, for CI.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at < 0 ? fallback : args[at + 1];
};
const SEED = option("--seed", "ce5100005eed1812");
const COUNT = Number(option("--count", "2048"));
const SKIP_X86 = args.includes("--no-x86_64");
const REQUIRE_AVX_FMA = args.includes("--require-avx-fma");
if (!/^[0-9a-f]{1,16}$/i.test(SEED) || !Number.isInteger(COUNT) || COUNT < 1) {
  console.error("math-cross-build: --seed takes hex digits, --count a positive integer");
  process.exit(2);
}

function cargo(extra, label, env = {}) {
  const result = spawnSync(
    "cargo",
    ["build", "--release", "--offline", "--locked", "-p", "cesium-math", ...extra],
    { cwd: workspace, stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, ...env } },
  );
  if (result.status !== 0) {
    console.error(`math-cross-build: cargo build failed for ${label}`);
    process.exit(1);
  }
}

/** A native build's lines: its executable, optionally through `arch -x86_64`. */
function runNative(label, executable, prefix = []) {
  const [command, ...front] = prefix.length > 0 ? prefix : [executable];
  const argv = prefix.length > 0 ? [...front, executable] : [];
  const result = spawnSync(command, [...argv, "full", SEED, String(COUNT)], {
    cwd: workspace,
    encoding: "utf8",
    maxBuffer: 1 << 30,
  });
  if (result.status !== 0) {
    console.error(`math-cross-build: ${label} failed:\n${result.stderr}`);
    process.exit(1);
  }
  return { label, text: result.stdout, note: result.stderr.trim() };
}

const exe = process.platform === "win32" ? ".exe" : "";
const hostRun = (target, targetDir = "target") =>
  join(workspace, targetDir, ...(target ? [target] : []), "release", "examples", `math_seeded${exe}`);

const builds = [];
const missing = [];

// The host's own architecture.
cargo(["--example", "math_seeded"], "the host build");
const hostArch = execFileSync("rustc", ["-vV"], { cwd: workspace, encoding: "utf8" })
  .split("\n")
  .find((line) => line.startsWith("host:"))
  .slice(5)
  .trim();
builds.push(runNative(`native ${hostArch}`, hostRun(null)));

// x86_64 on an Apple silicon Mac, through Rosetta.
if (process.platform === "darwin" && process.arch === "arm64" && !SKIP_X86) {
  const rosetta = spawnSync("arch", ["-x86_64", "true"]).status === 0;
  const installed = execFileSync("rustup", ["target", "list", "--installed"], {
    cwd: workspace,
    encoding: "utf8",
  }).includes("x86_64-apple-darwin");
  if (rosetta && installed) {
    cargo(["--target", "x86_64-apple-darwin", "--example", "math_seeded"], "x86_64 (Rosetta)");
    builds.push(
      runNative(
        "native x86_64-apple-darwin (Rosetta)",
        hostRun("x86_64-apple-darwin"),
        ["arch", "-x86_64"],
      ),
    );
    // Apple's x86_64 target has SSE4.1 as its baseline; the default Linux and
    // Windows x86_64 targets don't, and pxfm picks different code for it
    // (pow's odd-integer test). Rosetta runs SSE4.1-less code too, so the
    // other half is built here as well, in a target directory of its own.
    cargo(["--target", "x86_64-apple-darwin", "--example", "math_seeded"], "x86_64 without SSE4.1", {
      RUSTFLAGS: "-C target-feature=-sse4.1",
      CARGO_TARGET_DIR: join(workspace, "target", "no-sse41"),
    });
    builds.push(
      runNative(
        "native x86_64-apple-darwin without SSE4.1 (Rosetta; as the default Linux and Windows x86_64 builds)",
        hostRun("x86_64-apple-darwin", join("target", "no-sse41")),
        ["arch", "-x86_64"],
      ),
    );
  } else {
    missing.push(
      `x86_64 under Rosetta: ${rosetta ? "" : "Rosetta isn't installed (softwareupdate --install-rosetta); "}${
        installed ? "" : "the target isn't installed (rustup target add x86_64-apple-darwin); "
      }rerun this script after.`,
    );
  }
}

// wasm32, run by Node's WebAssembly.
cargo(["--target", "wasm32-unknown-unknown", "--example", "math_wasm"], "wasm32");
{
  const bytes = readFileSync(
    join(workspace, "target", "wasm32-unknown-unknown", "release", "examples", "math_wasm.wasm"),
  );
  const { instance } = await WebAssembly.instantiate(bytes);
  const { seeded_run: run, seeded_ptr: pointer, memory } = instance.exports;
  const length = run(BigInt(`0x${SEED}`), COUNT, 0);
  const text = new TextDecoder().decode(new Uint8Array(memory.buffer, pointer(), length));
  builds.push({ label: `wasm32-unknown-unknown (Node ${process.version})`, text, note: "" });
}

console.log(`math-cross-build: seed ${SEED}, ${COUNT} inputs per group`);
for (const build of builds) {
  const lines = build.text.split("\n").length - 1;
  console.log(`  ${build.label}: ${lines} lines${build.note ? `; ${build.note}` : ""}`);
}
for (const note of missing) {
  console.log(`  NOT RUN, ${note}`);
}

// Did pxfm's run-time AVX and FMA paths run? Only a native x86_64 build on a
// CPU that reports both (the example's note says so) takes them.
const avxFma = builds.some((build) => /run-time avx true, fma true/.test(build.note));
console.log(
  avxFma
    ? "  AVX/FMA paths exercised: a native x86_64 build ran on a CPU with AVX and FMA"
    : "  AVX/FMA paths NOT exercised: no x86_64 build ran on a CPU with AVX and FMA",
);

// Compare every build with the first line by line.
const [first, ...others] = builds;
const firstLines = first.text.split("\n");
let differences = 0;
for (const other of others) {
  const lines = other.text.split("\n");
  if (lines.length !== firstLines.length) {
    console.error(
      `${other.label} has ${lines.length - 1} lines, ${first.label} ${firstLines.length - 1}`,
    );
    differences++;
    continue;
  }
  const byGroup = new Map();
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] !== firstLines[i]) {
      const group = firstLines[i].split(" ", 1)[0];
      (byGroup.get(group) ?? byGroup.set(group, []).get(group)).push(i);
    }
  }
  for (const [group, at] of byGroup) {
    differences += at.length;
    console.error(`${group}: ${at.length} of ${COUNT} inputs differ (${first.label} vs ${other.label})`);
    for (const i of at.slice(0, 5)) {
      console.error(`  ${first.label}: ${firstLines[i]}\n  ${other.label}: ${lines[i]}`);
    }
  }
}
if (differences > 0) {
  console.error(`math-cross-build: ${differences} results differ`);
  process.exit(1);
}
if (REQUIRE_AVX_FMA && !avxFma) {
  console.error("math-cross-build: --require-avx-fma, and the AVX/FMA paths were not exercised");
  process.exit(1);
}
console.log(
  `math-cross-build: ${builds.length} builds agree bit for bit on ${firstLines.length - 1} results`,
);
