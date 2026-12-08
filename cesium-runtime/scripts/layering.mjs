// The layering of cesium-runtime's crates (CS-1435; docs/design/wgsl-input.md
// in Cesium 2.0's repository, sections 4.3 and 6): no crate depends upward,
// and no front end depends on the runtime. The rule reads each crate's
// Cargo.toml, so a crate that isn't in the table, or a dependency that points
// the wrong way, fails with its name. It lives here, with the crates, so the
// check moves with them (CS-2008); 2.0's test/runtimeLayering.test.ts runs it
// until the move.
//
//   node scripts/layering.mjs   (in cesium-runtime/)
//
// It checks the workspace, then, when that passes, checks itself: each planted
// violation must be found. Either failing exits 1, naming the crate.
//
//   layer 0  math            the one math crate (CS-1825): pxfm, ellipsoids, local frames
//   layer 1  style-tree      the private tree
//            decoded-tile    the decoded tile, every viewer's one tile output (CS-1795)
//            frames          time scales and leap seconds, where the reference-frame graph goes (CS-1927)
//   layer 2  front-*         one language each, over the tree, and nothing else
//            time-channel    the time side channel and its evaluator (CS-1804), over frames from CS-1828
//            shader          the shader module, standalone (naga and no crate here)
//            tiles           the 3D Tiles decoder, over the decoded tile
//            source          the source framework and its readers, over the decoded tile
//            tiler           the client tiler (CS-1796), over the decoded tile's budget
//            text            text shaping and glyph outlines (CS-1326): harfrust, and no crate here
//   layer 3  styling         the runtime: plans and evaluates over the tree
//   layer 4  wasm            the WebAssembly module over the runtime
//            c               the C interface over the runtime, for native hosts
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** This workspace's root, the folder above scripts/. */
export const WORKSPACE = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The crate's folder under `crates/` → its layer. A new crate goes here. */
export const LAYERS = Object.freeze({
  math: 0,
  "style-tree": 1,
  "decoded-tile": 1,
  frames: 1,
  // Layer 2, above frames, which CS-1828 adds for inertial positions: the
  // rule refuses a dependency sideways within a layer.
  "time-channel": 2,
  "front-3d-tiles-style": 2,
  "front-maplibre": 2,
  "front-shapefile": 2,
  "front-mvt": 2,
  shader: 2,
  tiles: 2,
  source: 2,
  tiler: 2,
  text: 2,
  styling: 3,
  wasm: 4,
  c: 4,
});

/** What a crate may depend on among this workspace's crates, by folder. */
export const ALLOWED = Object.freeze({
  // The math crate depends on no crate here; any crate may use it (the
  // owner's answer to CS-1821: one math crate, used inside the jobs).
  math: [],
  "style-tree": ["math"],
  // The decoded tile takes its origin's ellipsoid math from the math crate.
  "decoded-tile": ["math"],
  // The frames crate (CS-1927, the owner's answer to CS-1924: the
  // reference-frame graph moves into the runtime) takes its transcendentals
  // from the math crate and nothing else here.
  frames: ["math"],
  // The time side channel (CS-1804, the owner's answer to CS-1788: every
  // time-bound value in one side channel) takes the unit quaternion's
  // transcendentals from the math crate. CS-1828 adds the frames crate for
  // inertial positions, which its layer (2, above frames) already allows.
  "time-channel": ["math"],
  "front-3d-tiles-style": ["style-tree"],
  "front-maplibre": ["style-tree"],
  "front-shapefile": ["style-tree"],
  "front-mvt": ["style-tree"],
  // The shader module is for trusted engine and host shaders and stands apart.
  shader: [],
  // The 3D Tiles decoder and every source reader write decoded tiles, and
  // depend on nothing else here but the math crate.
  tiles: ["math", "decoded-tile"],
  source: ["math", "decoded-tile"],
  // The client tiler charges the job's budget and refuses as the decoded
  // tile does, and takes its arctangents from the math crate.
  tiler: ["math", "decoded-tile"],
  // The text jobs stand apart: harfrust, and no crate of this workspace.
  text: [],
  styling: [
    "math",
    "style-tree",
    "front-3d-tiles-style",
    "front-maplibre",
    "front-shapefile",
    "front-mvt",
    "shader",
    "tiles",
    "text",
  ],
  wasm: [
    "math",
    "styling",
    "style-tree",
    "tiles",
    "decoded-tile",
    "source",
    "time-channel",
  ],
  c: ["styling", "style-tree", "tiles", "decoded-tile", "source"],
});

/**
 * Reads each crate's path dependencies from the manifests under
 * `root/crates/`: a crate's folder → the folders it depends on, sorted.
 */
export function readCrates(root = WORKSPACE) {
  const out = {};
  for (const folder of readdirSync(join(root, "crates"))) {
    const text = readFileSync(
      join(root, "crates", folder, "Cargo.toml"),
      "utf8",
    );
    const deps = [];
    for (const match of text.matchAll(
      /^[\w-]+\s*=\s*\{[^}]*path\s*=\s*"\.\.\/([^"/]+)"/gm,
    )) {
      deps.push(match[1]);
    }
    out[folder] = deps.sort();
  }
  return out;
}

/** Why the crates break the layering, one line each; empty when they don't. */
export function layeringProblems(crates) {
  const problems = [];
  for (const [crate, deps] of Object.entries(crates)) {
    const layer = LAYERS[crate];
    if (layer === undefined) {
      problems.push(
        `${crate}: not in the layering table; add it to LAYERS and ALLOWED`,
      );
      continue;
    }
    for (const dep of deps) {
      const depLayer = LAYERS[dep];
      if (depLayer === undefined) {
        problems.push(
          `${crate} depends on ${dep}, which is not in the layering table`,
        );
      } else if (
        crate.startsWith("front-") &&
        ["styling", "wasm", "c"].includes(dep)
      ) {
        problems.push(
          `${crate} is a front end and depends on the runtime (${dep})`,
        );
      } else if (depLayer >= layer && crate !== dep) {
        problems.push(
          `${crate} (layer ${layer}) depends upward or sideways on ${dep} (layer ${depLayer})`,
        );
      } else if (!(ALLOWED[crate] ?? []).includes(dep)) {
        problems.push(
          `${crate} depends on ${dep}, which its row in ALLOWED doesn't list`,
        );
      }
    }
  }
  for (const crate of Object.keys(LAYERS)) {
    if (!(crate in crates)) {
      problems.push(`${crate} is in the layering table but not in crates/`);
    }
  }
  return problems;
}

/** A workspace root with these crates' manifests, to plant a violation in. */
export function plant(crates) {
  const root = mkdtempSync(join(tmpdir(), "layering-"));
  for (const [crate, deps] of Object.entries(crates)) {
    mkdirSync(join(root, "crates", crate), { recursive: true });
    const lines = [
      "[package]",
      `name = "cesium-${crate}"`,
      "",
      "[dependencies]",
    ];
    for (const dep of deps) {
      lines.push(`cesium-${dep} = { path = "../${dep}" }`);
    }
    writeFileSync(
      join(root, "crates", crate, "Cargo.toml"),
      `${lines.join("\n")}\n`,
    );
  }
  return root;
}

/**
 * Planted violations over the real crates, and a problem each must produce.
 * A test of the check itself: `selfCheck` fails when one isn't found.
 */
export const PLANTED = Object.freeze([
  {
    name: "a front end that depends on the runtime",
    change: { "front-maplibre": ["style-tree", "styling"] },
    expect: ["front-maplibre is a front end and depends on the runtime (styling)"],
  },
  {
    name: "upward dependencies, and a crate missing from the table",
    change: { "style-tree": ["styling"], shader: ["wasm"], extra: [] },
    expect: [
      "style-tree (layer 1) depends upward or sideways on styling (layer 3)",
      "shader (layer 2) depends upward or sideways on wasm (layer 4)",
      "extra: not in the layering table; add it to LAYERS and ALLOWED",
    ],
  },
  {
    name: "a dependency between two front ends",
    change: { "front-mvt": ["style-tree", "front-shapefile"] },
    expect: [
      "front-mvt (layer 2) depends upward or sideways on front-shapefile (layer 2)",
    ],
  },
]);

/** Why the check misses a planted violation, one line each; empty when it doesn't. */
export function selfCheck(real = readCrates()) {
  const misses = [];
  for (const { name, change, expect } of PLANTED) {
    const root = plant({ ...real, ...change });
    try {
      const problems = layeringProblems(readCrates(root));
      for (const line of expect) {
        if (!problems.includes(line)) {
          misses.push(`planted ${name}: the check didn't report "${line}"`);
        }
      }
      if (problems.length !== expect.length) {
        misses.push(
          `planted ${name}: the check reported ${problems.length} problems, not ${expect.length}: ${problems.join("; ")}`,
        );
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
  return misses;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const crates = readCrates();
  // The planted cases build on the real crates, so they run only when the
  // real crates pass: otherwise every case would also report the real problem.
  const real = layeringProblems(crates);
  const problems = real.length > 0 ? real : selfCheck(crates);
  if (problems.length > 0) {
    for (const problem of problems) {
      console.error(`cesium-runtime layering: ${problem}`);
    }
    process.exit(1);
  }
  console.log(
    `cesium-runtime: ${Object.keys(crates).length} crates keep their layers, and the check finds each of ${PLANTED.length} planted violations`,
  );
}
