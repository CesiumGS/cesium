// The WebAssembly half of the math module's check (CS-1414's answer: bit for
// bit on the CPU). Builds the style tree's math
// module for `wasm32-unknown-unknown` with the pinned toolchain (the
// `math_wasm` example), runs every line of crates/style-tree/vectors/math.txt
// through it, and fails on any result that isn't the record's: CORE-MATH's,
// or the fifth column where the module is known to differ. The native half
// is `cargo test -p cesium-style-tree --test math_vectors`, against the same
// record, so the native build that ran it (arm64 so far) and wasm32 agree
// at these vectors, and only there: pxfm's arithmetic differs between
// targets (crates/style-tree/src/math.rs).
//
//   npm run runtime:math     (from the repository's root; the same as
//                             node cesium-runtime/scripts/math-vectors.mjs)
//
// A NaN matches any NaN: WebAssembly doesn't fix a NaN's bits.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TARGET = "wasm32-unknown-unknown";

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
      "cesium-style-tree",
      "--example",
      "math_wasm",
    ],
    { cwd: workspace, stdio: ["ignore", "inherit", "inherit"] },
  );
} catch {
  console.error("math-vectors: cargo build failed");
  process.exit(1);
}

const bytes = readFileSync(
  join(workspace, "target", TARGET, "release", "examples", "math_wasm.wasm"),
);
const { instance } = await WebAssembly.instantiate(bytes);
const { math_eval: evaluate, math_count: count } = instance.exports;

// math::NAMES, in order: the ids math_eval takes.
const source = readFileSync(
  join(workspace, "crates", "style-tree", "src", "math.rs"),
  "utf8",
);
const list = /pub const NAMES: \[&str; \d+\] = \[([^\]]*)\]/.exec(source);
if (!list) {
  console.error("math-vectors: no NAMES list in src/math.rs");
  process.exit(1);
}
const names = [...list[1].matchAll(/"([a-z0-9]+)"/g)].map((m) => m[1]);
if (names.length !== count()) {
  console.error(
    `math-vectors: src/math.rs lists ${names.length} names, the module ${count()}`,
  );
  process.exit(1);
}

const view = new DataView(new ArrayBuffer(8));
const fromHex = (hex) => {
  view.setBigUint64(0, BigInt(`0x${hex}`));
  return view.getFloat64(0);
};
const toHex = (x) => {
  view.setFloat64(0, x);
  return view.getBigUint64(0).toString(16).padStart(16, "0");
};

const text = readFileSync(
  join(workspace, "crates", "style-tree", "vectors", "math.txt"),
  "utf8",
);
let checked = 0;
const problems = [];
for (const line of text.split("\n")) {
  if (line === "" || line.startsWith("#")) {
    continue;
  }
  const [name, x, y, oracle, ours] = line.split(" ");
  const id = names.indexOf(name);
  if (id < 0) {
    problems.push(`${line}: no function '${name}'`);
    continue;
  }
  const got = evaluate(id, fromHex(x), y === "-" ? 0 : fromHex(y));
  const want = fromHex(ours ?? oracle);
  checked++;
  if (!(Number.isNaN(got) && Number.isNaN(want)) && toHex(got) !== toHex(want)) {
    problems.push(`${line}: WebAssembly gives ${toHex(got)}`);
  }
}
if (problems.length > 0) {
  console.error(problems.join("\n"));
  console.error(
    `math-vectors: ${problems.length} of ${checked} differ from the record`,
  );
  process.exit(1);
}
console.log(
  `math-vectors: ${checked} vectors, WebAssembly agrees with the record bit for bit`,
);
