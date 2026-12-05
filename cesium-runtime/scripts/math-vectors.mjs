// The WebAssembly half of the math crate's checks (CS-1414's answer: bit for
// bit on the CPU; CS-1825). Builds the runtime's math crate for
// `wasm32-unknown-unknown` with the pinned toolchain (the `math_wasm`
// example) and runs two records through it, failing on any result that isn't
// the record's:
//
// - crates/math/vectors/math.txt, the elementary functions: CORE-MATH's
//   result, or the fifth column where the module is known to differ. The
//   native half is `cargo test -p cesium-math --test elementary_vectors`.
// - crates/math/vectors/geodetic.txt, the ellipsoid and local reference
//   frames: the native build's outputs, as `cargo test -p cesium-math --test
//   geodetic_vectors` writes and checks them.
//
// So the native build that ran those tests (arm64 so far) and wasm32 agree at
// these vectors, and only there: pxfm's arithmetic differs between targets
// (crates/math/src/elementary.rs).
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
      "cesium-math",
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
const {
  math_eval: evaluate,
  math_count: count,
  geo_eval: geoEvaluate,
  geo_status: geoStatus,
  geo_count: geoCount,
} = instance.exports;

/** A `NAMES` list in one of the crate's sources, checked against the module's count. */
function namesIn(file, moduleCount) {
  const source = readFileSync(
    join(workspace, "crates", "math", "src", file),
    "utf8",
  );
  const list = /pub const NAMES: \[&str; \d+\] = \[([^\]]*)\]/.exec(source);
  if (!list) {
    console.error(`math-vectors: no NAMES list in src/${file}`);
    process.exit(1);
  }
  const names = [...list[1].matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]);
  if (names.length !== moduleCount) {
    console.error(
      `math-vectors: src/${file} lists ${names.length} names, the module ${moduleCount}`,
    );
    process.exit(1);
  }
  return names;
}

// The ids math_eval and geo_eval take, in order.
const names = namesIn("elementary.rs", count());
const geoNames = namesIn("record.rs", geoCount());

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
  join(workspace, "crates", "math", "vectors", "math.txt"),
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
const elementaryChecked = checked;

// The geodetic record: radii, inputs, then outputs or a refusal's word.
const REFUSALS = { "at-center": 1, "no-convergence": 2 };
const geodetic = readFileSync(
  join(workspace, "crates", "math", "vectors", "geodetic.txt"),
  "utf8",
);
for (const line of geodetic.split("\n")) {
  if (line === "" || line.startsWith("#")) {
    continue;
  }
  const [name, ...rest] = line.split(" ");
  const id = geoNames.indexOf(name);
  if (id < 0) {
    problems.push(`${line}: no function '${name}'`);
    continue;
  }
  const args = rest.slice(0, 6).map(fromHex);
  const outputs = rest.slice(6);
  const status = geoStatus(id, ...args);
  checked++;
  if (outputs.length === 1 && outputs[0] in REFUSALS) {
    if (status !== REFUSALS[outputs[0]]) {
      problems.push(`${line}: WebAssembly gives status ${status}`);
    }
    continue;
  }
  if (status !== 0) {
    problems.push(`${line}: WebAssembly refuses, status ${status}`);
    continue;
  }
  outputs.forEach((hex, k) => {
    const got = geoEvaluate(id, ...args, k);
    const want = fromHex(hex);
    if (!(Number.isNaN(got) && Number.isNaN(want)) && toHex(got) !== hex) {
      problems.push(`${line}: WebAssembly gives ${toHex(got)} for output ${k}`);
    }
  });
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  console.error(
    `math-vectors: ${problems.length} of ${checked} differ from the record`,
  );
  process.exit(1);
}
console.log(
  `math-vectors: ${elementaryChecked} elementary and ${checked - elementaryChecked} geodetic vectors, WebAssembly agrees with the records bit for bit`,
);
