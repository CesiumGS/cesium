// The layering of cesium-runtime's crates (CS-1435; docs/design/wgsl-input.md,
// sections 4.3 and 6): no crate depends upward, and no front end depends on
// the runtime. The rule reads each crate's Cargo.toml, so a crate that isn't
// in the table, or a dependency that points the wrong way, fails with its name.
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
//   layer 3  styling         the runtime: plans and evaluates over the tree
//   layer 4  wasm            the WebAssembly module over the runtime
//            c               the C interface over the runtime, for native hosts
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const RUNTIME = resolve(import.meta.dirname, "..", "cesium-runtime");

/** The crate's folder under `crates/` → its layer. A new crate goes here. */
const LAYERS: Readonly<Record<string, number>> = {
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
  styling: 3,
  wasm: 4,
  c: 4,
};

/** What a crate may depend on among this workspace's crates, by folder. */
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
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
  styling: [
    "math",
    "style-tree",
    "front-3d-tiles-style",
    "front-maplibre",
    "front-shapefile",
    "front-mvt",
    "shader",
    "tiles",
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
};

/** A crate's folder, and the folders of the workspace crates it depends on. */
type Crates = Readonly<Record<string, readonly string[]>>;

/** Reads each crate's path dependencies from the manifests under `root/crates/`. */
function readCrates(root: string): Crates {
  const out: Record<string, string[]> = {};
  for (const folder of readdirSync(join(root, "crates"))) {
    const text = readFileSync(
      join(root, "crates", folder, "Cargo.toml"),
      "utf8",
    );
    const deps: string[] = [];
    for (const match of text.matchAll(
      /^[\w-]+\s*=\s*\{[^}]*path\s*=\s*"\.\.\/([^"/]+)"/gm,
    )) {
      deps.push(match[1]!);
    }
    out[folder] = deps.sort();
  }
  return out;
}

/** Why the crates break the layering, one line each; empty when they don't. */
function layeringProblems(crates: Crates): string[] {
  const problems: string[] = [];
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
  return problems;
}

/** A workspace root with these crates' manifests, to plant a violation in. */
function plant(crates: Crates): string {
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

describe("cesium-runtime's crates keep their layers", () => {
  it("the workspace's crates are in the table, and none depends upward", () => {
    const crates = readCrates(RUNTIME);
    expect(Object.keys(crates).sort()).toEqual(Object.keys(LAYERS).sort());
    expect(layeringProblems(crates)).toEqual([]);
  });

  it("each front end depends on the tree and on no other crate here", () => {
    const crates = readCrates(RUNTIME);
    const fronts = Object.keys(crates).filter((c) => c.startsWith("front-"));
    expect(fronts).toHaveLength(4);
    for (const front of fronts) {
      expect(crates[front]).toEqual(["style-tree"]);
    }
  });

  it("fails on a planted front end that depends on the runtime", () => {
    const real = readCrates(RUNTIME);
    const planted = plant({
      ...real,
      "front-maplibre": ["style-tree", "styling"],
    });
    const problems = layeringProblems(readCrates(planted));
    expect(problems).toContain(
      "front-maplibre is a front end and depends on the runtime (styling)",
    );
    expect(problems).toHaveLength(1);
  });

  it("fails on planted upward dependencies, and on a crate missing from the table", () => {
    const real = readCrates(RUNTIME);
    const problems = layeringProblems(
      readCrates(
        plant({
          ...real,
          "style-tree": ["styling"],
          shader: ["wasm"],
          extra: [],
        }),
      ),
    );
    expect(problems).toContain(
      "style-tree (layer 1) depends upward or sideways on styling (layer 3)",
    );
    expect(problems).toContain(
      "shader (layer 2) depends upward or sideways on wasm (layer 4)",
    );
    expect(problems).toContain(
      "extra: not in the layering table; add it to LAYERS and ALLOWED",
    );
  });

  it("fails on a planted dependency between two front ends", () => {
    const real = readCrates(RUNTIME);
    const problems = layeringProblems(
      readCrates(
        plant({ ...real, "front-mvt": ["style-tree", "front-shapefile"] }),
      ),
    );
    expect(
      problems.some(
        (p) => p.startsWith("front-mvt") && p.includes("front-shapefile"),
      ),
    ).toBe(true);
  });
});
