// CS-32's build-time route, as the engine's build would run it for its
// WebGL 2 entry points: Slang → WGSL (slangc) → naga (our pinned crate,
// built natively) → GLSL ES 3.00, written to generated/ with naga's
// reflection. Throwaway: nothing in packages/ reads it.
//
//   node spikes/shader-route/build.mjs            regenerate generated/
//   node spikes/shader-route/build.mjs --check    fail if generated/ is out of date
//   node spikes/shader-route/build.mjs --naga     build the native translator (cargo, --locked)
//   node spikes/shader-route/build.mjs --wasm     build it for wasm32 (the size record)
//
// slangc: SLANGC or the pinned one `npm run setup` fetched. The translator:
// NAGA, else the store's build (store.mjs). Each route is written twice:
// for a renderer with EXT_clip_control set to upper left and zero to one
// (no change to the coordinates), and with naga's ADJUST_COORDINATE_SPACE
// (Y flipped, Z from [0, 1] to [-1, 1]) for a renderer without it.
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { SLANG_VERSION, slangcPath } from "../../scripts/slangTools.mjs";
import { nagaPath, spikeStore, wasmPath } from "./store.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const GENERATED = join(here, "generated");
const ENGINE = join(root, "packages", "core", "src");
/** Where `import name;` looks, as scripts/slangBuild.mjs has it. */
const INCLUDES = [
  join(ENGINE, "shaders"),
  join(ENGINE, "shaders", "stages"),
  join(ENGINE, "atmosphere"),
  ENGINE,
];

/**
 * The routes: the three entry points the plan names (a minimal surface, the
 * engine's own present pass, and the engine's sky-view table as a fragment
 * pass), then the probes. `expect` says what a probe is for; a probe naga
 * refuses is recorded, not an error.
 */
export const ROUTES = [
  {
    name: "surface",
    source: "spikes/shader-route/slang/surface.slang",
    entries: [
      ["vertex", "surfaceVertex"],
      ["fragment", "surfaceFragment"],
    ],
  },
  {
    name: "present",
    source: "packages/core/src/shaders/present.slang",
    entries: [
      ["vertex", "vs"],
      ["fragment", "fs"],
    ],
  },
  {
    name: "skyView",
    source: "packages/core/src/atmosphere/sky.slang",
    entries: [
      ["vertex", "skyVertex"],
      ["fragment", "skyViewFragment"],
    ],
  },
  ...["selectInt", "pack"].map((name) => ({
    name,
    probe: true,
    source: `spikes/shader-route/slang/probes/${name}.slang`,
    entries: [
      ["vertex", "vs"],
      ["fragment", "fs"],
    ],
  })),
  ...["invariant", "matCx2"].map((name) => ({
    name,
    probe: true,
    source: `spikes/shader-route/slang/probes/${name}.wgsl`,
    entries: [
      ["vertex", "vs"],
      ["fragment", "fs"],
    ],
  })),
];

const EXT = { vertex: "vert", fragment: "frag" };

function cargo(args) {
  execFileSync("cargo", args, {
    cwd: join(here, "naga-route"),
    stdio: "inherit",
    env: { ...process.env, CARGO_TARGET_DIR: join(spikeStore(), "target") },
  });
}

/**
 * slangc's WGSL for one entry point of a route (a .wgsl source as it is).
 * One call per entry point: compiled together, each stage's WGSL carries
 * the other's functions, and naga writes every function that reads no
 * global the entry point leaves out, so a fullscreen vertex shader carried
 * the whole fragment shader's code (present: 5,340 bytes against 423).
 */
function wgslOf(route, [stage, entry], slangc) {
  const source = join(root, route.source);
  if (source.endsWith(".wgsl")) {
    return readFileSync(source, "utf8");
  }
  const temp = mkdtempSync(join(tmpdir(), "shader-route-"));
  try {
    const out = join(temp, `${route.name}.wgsl`);
    execFileSync(
      slangc,
      [
        source,
        "-target",
        "wgsl",
        ...INCLUDES.flatMap((i) => ["-I", i]),
        "-entry",
        entry,
        "-stage",
        stage,
        "-o",
        out,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    const text = readFileSync(out, "utf8").replace(/\r\n/g, "\n");
    return `// Generated from ${route.source} (${entry}) by slangc ${SLANG_VERSION} (CS-32's spike). Do not edit.\n${text}`;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

/** naga-route's document for one entry point of a WGSL file, or its refusal. */
function translate(naga, wgslFile, [stage, entry], flags) {
  const r = spawnSync(naga, [wgslFile, ...flags, `${stage}:${entry}`], {
    encoding: "utf8",
  });
  if (r.status === 0) {
    return { ok: true, entry: JSON.parse(r.stdout).entries[0] };
  }
  if (r.status === 1) {
    return { ok: false, error: r.stderr.trim() };
  }
  throw new Error(`${naga}: ${r.stderr || r.error}`);
}

/** Writes every route into `outDir`. */
export function generate(outDir) {
  const slangc = slangcPath();
  if (!slangc) {
    throw new Error("No slangc: run `npm run setup` (or set SLANGC).");
  }
  const naga = nagaPath();
  if (!existsSync(naga)) {
    throw new Error(
      `No translator at ${naga}: run \`node spikes/shader-route/build.mjs --naga\` (or set NAGA).`,
    );
  }
  mkdirSync(outDir, { recursive: true });
  const index = [];
  for (const route of ROUTES) {
    const manifest = {
      name: route.name,
      source: route.source,
      probe: Boolean(route.probe),
      slangc: route.source.endsWith(".slang") ? SLANG_VERSION : null,
      naga: "30.0.2",
      entries: [],
    };
    for (const [stage, entry] of route.entries) {
      const wgslName = `${route.name}.${entry}.wgsl`;
      const wgslFile = join(outDir, wgslName);
      writeFileSync(wgslFile, wgslOf(route, [stage, entry], slangc));
      const record = { entry, stage, wgsl: wgslName };
      let plain;
      for (const [variant, flags] of [
        ["clipControl", []],
        ["adjusted", ["--adjust"]],
      ]) {
        const t = translate(naga, wgslFile, [stage, entry], flags);
        if (!t.ok) {
          record[variant] = { error: t.error };
          continue;
        }
        // The adjusted text differs only where naga writes gl_Position;
        // a fragment shader's is the same file.
        let file = `${route.name}.${entry}.${EXT[stage]}`;
        if (variant === "adjusted") {
          if (t.entry.glsl === plain) {
            record[variant] = { ...record.clipControl };
            continue;
          }
          file = `${route.name}.${entry}.adjusted.${EXT[stage]}`;
        } else {
          plain = t.entry.glsl;
        }
        writeFileSync(join(outDir, file), t.entry.glsl);
        record[variant] = {
          file,
          textures: t.entry.textures,
          uniforms: t.entry.uniforms,
        };
      }
      manifest.entries.push(record);
    }
    writeFileSync(
      join(outDir, `${route.name}.json`),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
    index.push(route.name);
  }
  writeFileSync(
    join(outDir, "index.json"),
    `${JSON.stringify({ routes: index }, null, 2)}\n`,
  );
}

const args = process.argv.slice(2);
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (args.includes("--naga")) {
    cargo(["build", "--release", "--locked", "--offline", "--bin", "naga-route"]);
    console.log(`built ${nagaPath()}`);
  } else if (args.includes("--wasm")) {
    cargo([
      "build",
      "--release",
      "--locked",
      "--offline",
      "--lib",
      "--target",
      "wasm32-unknown-unknown",
    ]);
    mkdirSync(dirname(wasmPath()), { recursive: true });
    copyFileSync(
      join(
        spikeStore(),
        "target",
        "wasm32-unknown-unknown",
        "release",
        "cs32_naga_route.wasm",
      ),
      wasmPath(),
    );
    console.log(`built ${wasmPath()}`);
  } else if (args.includes("--check")) {
    const temp = mkdtempSync(join(tmpdir(), "shader-route-check-"));
    try {
      generate(temp);
      const stale = [];
      const names = new Set([
        ...readdirSync(temp),
        ...readdirSync(GENERATED).filter((f) => f !== "README.md"),
      ]);
      for (const name of names) {
        const a = join(temp, name);
        const b = join(GENERATED, name);
        if (
          !existsSync(a) ||
          !existsSync(b) ||
          readFileSync(a, "utf8") !== readFileSync(b, "utf8")
        ) {
          stale.push(name);
        }
      }
      if (stale.length) {
        console.error(
          `out of date in ${relative(root, GENERATED)}: ${stale.join(", ")}`,
        );
        process.exitCode = 1;
      } else {
        console.log(`${relative(root, GENERATED)} is up to date`);
      }
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  } else {
    rmSync(GENERATED, { recursive: true, force: true });
    generate(GENERATED);
    console.log(
      `wrote ${readdirSync(GENERATED).length} files to ${relative(root, GENERATED)} (${basename(nagaPath())})`,
    );
  }
}
