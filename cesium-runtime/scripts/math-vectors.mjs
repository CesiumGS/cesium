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
// - crates/frames/vectors/time.txt (CS-1927), the frames crate's time
//   scales and its built-in leap-second table: the native build's outputs,
//   as `cargo test -p cesium-frames --test time_vectors` writes and checks
//   them, through the `frames_wasm` example.
//
// - crates/frames/vectors/ephemeris.txt (CS-1928), the frames crate's
//   DAF, SPK and PCK readers and ephemeris on two hand-built kernels: the
//   WebAssembly build writes the whole record (the kernels, what the
//   readers make of them and of hostile variants, and the evaluations) and
//   it must be the native build's, line for line, as `cargo test -p
//   cesium-frames --test ephemeris_vectors` writes and checks it.
//
// - crates/math/vectors/seeded.txt (CS-1812), a digest for each block of a
//   much larger seeded run (src/seeded.rs): the same inputs through every
//   function, 2,048 per group. The native half is `cargo test -p cesium-math
//   --test seeded_record`, on each architecture; scripts/math-cross-build.mjs
//   compares the builds line by line when a digest differs.
//
// So the native build that wrote those records (arm64) and wasm32 agree at
// these vectors, and only there: pxfm's arithmetic differs between targets
// (crates/math/src/elementary.rs).
//
//   npm run runtime:math     (from the repository's root; the same as
//                             node cesium-runtime/scripts/math-vectors.mjs)
//
// Both examples are built as the module is (build.mjs): with the same
// wasm32 flags (simd128) and, like the module, with no wasm-opt
// (CS-2004), so what is checked is what ships.
//
// A NaN matches any NaN: WebAssembly doesn't fix a NaN's bits.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WASM_RUSTFLAGS } from "./wasmFlags.mjs";

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TARGET = "wasm32-unknown-unknown";

for (const [crate, example] of [
  ["cesium-math", "math_wasm"],
  ["cesium-frames", "frames_wasm"],
]) {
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
        crate,
        "--example",
        example,
      ],
      {
        cwd: workspace,
        stdio: ["ignore", "inherit", "inherit"],
        env: {
          ...process.env,
          CARGO_ENCODED_RUSTFLAGS: WASM_RUSTFLAGS.join("\u001f"),
        },
      },
    );
  } catch {
    console.error(`math-vectors: cargo build of ${crate} failed`);
    process.exit(1);
  }
}

/** An example's module, as cargo links it. */
const example = (name) =>
  readFileSync(
    join(workspace, "target", TARGET, "release", "examples", `${name}.wasm`),
  );

const bytes = example("math_wasm");
const { instance } = await WebAssembly.instantiate(bytes);
const {
  math_eval: evaluate,
  math_count: count,
  geo_eval: geoEvaluate,
  geo_status: geoStatus,
  geo_count: geoCount,
  seeded_run: seededRun,
  seeded_ptr: seededPointer,
  memory,
} = instance.exports;

/** A `NAMES` list in one of a crate's sources, checked against the module's count. */
function namesIn(file, moduleCount, crate = "math") {
  const source = readFileSync(
    join(workspace, "crates", crate, "src", file),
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

// The seeded record: this module's digests against the committed ones.
const seededRecord = readFileSync(
  join(workspace, "crates", "math", "vectors", "seeded.txt"),
  "utf8",
);
const seededHeader = /^# seed ([0-9a-f]+) count (\d+) block \d+$/m.exec(seededRecord);
if (!seededHeader) {
  console.error("math-vectors: no seed line in vectors/seeded.txt");
  process.exit(1);
}
const seededLength = seededRun(
  BigInt(`0x${seededHeader[1]}`),
  Number(seededHeader[2]),
  1,
);
const seededOurs = new TextDecoder()
  .decode(new Uint8Array(memory.buffer, seededPointer(), seededLength))
  .split("\n");
const seededTheirs = seededRecord.split("\n");
let seededBlocks = 0;
if (seededOurs.length !== seededTheirs.length) {
  problems.push(
    `vectors/seeded.txt has ${seededTheirs.length} lines, WebAssembly writes ${seededOurs.length}`,
  );
} else {
  seededTheirs.forEach((line, i) => {
    if (line.startsWith("#") || line === "") {
      return;
    }
    seededBlocks++;
    if (line !== seededOurs[i]) {
      const [group, from] = line.split(" ");
      problems.push(
        `${group} from input ${from}: record ${line.split(" ")[2]}, WebAssembly ${seededOurs[i].split(" ")[2]}`,
      );
    }
  });
}

// The frames crate's time record: the leap-second table, then each
// function's inputs and outputs.
const frames = (
  await WebAssembly.instantiate(await example("frames_wasm"))
).instance.exports;
const timeNames = namesIn("record.rs", frames.time_count(), "frames");
const time = readFileSync(
  join(workspace, "crates", "frames", "vectors", "time.txt"),
  "utf8",
);
let timeChecked = 0;
let leapStep = 0;
for (const line of time.split("\n")) {
  if (line === "" || line.startsWith("#")) {
    continue;
  }
  const [name, ...rest] = line.split(" ");
  timeChecked++;
  if (name === "leap_step" || name === "leap_expires") {
    // leap_step(i, 0) and (i, 1) are step i's start and value; past the
    // last step, leap_step gives the expiry.
    const got =
      name === "leap_step"
        ? [frames.leap_step(leapStep, 0), frames.leap_step(leapStep++, 1)]
        : [frames.leap_step(frames.leap_count(), 0)];
    if (got.map(toHex).join(" ") !== rest.join(" ")) {
      problems.push(`${line}: WebAssembly gives ${got.map(toHex).join(" ")}`);
    }
    continue;
  }
  const id = timeNames.indexOf(name);
  if (id < 0) {
    problems.push(`${line}: no function '${name}'`);
    continue;
  }
  const inputs = frames.time_inputs(id);
  const args = rest.slice(0, inputs).map(fromHex);
  rest.slice(inputs).forEach((hex, k) => {
    const got = frames.time_eval(id, args[0], args[1] ?? 0, k);
    const want = fromHex(hex);
    if (!(Number.isNaN(got) && Number.isNaN(want)) && toHex(got) !== hex) {
      problems.push(`${line}: WebAssembly gives ${toHex(got)} for output ${k}`);
    }
  });
}
if (leapStep !== frames.leap_count()) {
  problems.push(
    `vectors/time.txt has ${leapStep} leap steps, WebAssembly ${frames.leap_count()}`,
  );
}
checked += timeChecked;

// The frames crate's ephemeris record, written whole by the module. Writing
// it grows the module's memory, so the buffer is taken after.
const ephemerisAt = frames.ephemeris_record_ptr();
const ephemerisLength = frames.ephemeris_record_len();
const ephemerisOurs = new TextDecoder()
  .decode(new Uint8Array(frames.memory.buffer, ephemerisAt, ephemerisLength))
  .split("\n");
const ephemerisRecord = readFileSync(
  join(workspace, "crates", "frames", "vectors", "ephemeris.txt"),
  "utf8",
).split("\n");
let ephemerisChecked = 0;
for (let i = 0; i < Math.max(ephemerisRecord.length, ephemerisOurs.length); i++) {
  const want = ephemerisRecord[i];
  if (want !== undefined && (want === "" || want.startsWith("#"))) {
    continue;
  }
  ephemerisChecked++;
  if (want !== ephemerisOurs[i]) {
    problems.push(
      `vectors/ephemeris.txt line ${i + 1}: the record has ${want ?? "nothing"}, WebAssembly writes ${ephemerisOurs[i] ?? "nothing"}`,
    );
  }
}
checked += ephemerisChecked;

if (problems.length > 0) {
  console.error(problems.join("\n"));
  console.error(
    `math-vectors: ${problems.length} of ${checked} differ from the record`,
  );
  process.exit(1);
}
console.log(
  `math-vectors: ${elementaryChecked} elementary, ${checked - elementaryChecked - timeChecked - ephemerisChecked} geodetic, ${timeChecked} time and ${ephemerisChecked} ephemeris vectors and ${seededBlocks} seeded blocks, WebAssembly agrees with the records bit for bit`,
);
