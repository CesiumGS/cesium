// CS-576's deterministic facts, in Node (no timing; times come from the Lab
// page, `dyno lab brepStorage`): bytes per tile for both storages with gzip
// and Brotli, usd-brep's own BrepArray samples read without OpenUSD, and how
// much code each path adds to a download. Run by report.mjs, which bundles
// this with esbuild (the engine's TypeScript needs more than Node's type
// stripping). Reads setup's store; writes report.json next to the samples,
// outside the repository. Spike code; not part of any package.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import {
  OcctKernel,
  type OcctModule,
} from "../../packages/core/src/brep/occt.ts";
import { SmlibKernel } from "../../packages/core/src/brep/smlib.ts";
import { validateBrep } from "../../packages/core/src/brep/validate.ts";
import {
  SMLIB_SHAPES,
  STEP_MODELS,
  readUsdBytes,
  smlibModel,
  stepModel,
  type Model,
} from "./models.ts";
import {
  decodeNurbs,
  encodeBezier,
  encodeNurbs,
  formDifference,
  storageCounts,
  tileBuffer,
  type Tile,
} from "./tile.ts";

interface Paths {
  occt?: string;
  smlib?: string;
  step?: string;
  usdBrep: string;
  out: string;
}

const sizes = (bytes: Uint8Array) => ({
  raw: bytes.length,
  gzip: gzipSync(bytes, { level: 9 }).length,
  brotli: brotliCompressSync(bytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
  }).length,
});

function tileRow(m: Model) {
  const bz: Tile = encodeBezier(m.forms);
  const nb: Tile = encodeNurbs(m.forms, m.sources);
  const decoded = decodeNurbs(nb, "engine");
  const same = m.forms.every((f, i) => !formDifference(f, decoded[i]!));
  const counts = m.forms.map((f, i) => storageCounts(f, m.sources[i]!));
  const total = (k: keyof (typeof counts)[number]) =>
    counts.reduce((n, c) => n + c[k], 0);
  return {
    set: m.set,
    model: m.name,
    faces: total("faces"),
    nurbsSurfaces: total("nurbsSurfaces"),
    patches: total("patches"),
    nurbsCurves: total("nurbsCurves"),
    segments: total("segments"),
    bezier: sizes(tileBuffer(bz)),
    nurbs: sizes(tileBuffer(nb)),
    decodesIdentically: same,
  };
}

export async function report(paths: Paths, code: Record<string, unknown>) {
  const tiles: ReturnType<typeof tileRow>[] = [];
  const notes: string[] = [];
  if (paths.occt && paths.step) {
    const imported = (await import(
      pathToFileURL(join(paths.occt, "replicad_single.js")).href
    )) as { default: () => Promise<OcctModule> };
    const occt = new OcctKernel(await imported.default());
    for (const m of STEP_MODELS) {
      const bytes = new Uint8Array(readFileSync(join(paths.step, m.file)));
      tiles.push(tileRow(stepModel(occt, m.name, m.what, bytes)));
    }
  } else {
    notes.push("no OCCT build or NIST samples in the store: npm run setup");
  }
  if (paths.smlib) {
    const smlib = await SmlibKernel.load(
      pathToFileURL(join(paths.smlib, "smlib.mjs")).href,
    );
    for (const shape of SMLIB_SHAPES) {
      tiles.push(tileRow(smlibModel(smlib, shape)));
    }
  } else {
    notes.push("no SMLib build in the store: npm run setup");
  }

  // usd-brep's own samples: every file of TestFiles/brep_validator, its
  // deliberately broken ones (Test_BA_*) counted apart.
  const samples: unknown[] = [];
  const dir = join(paths.usdBrep, "TestFiles", "brep_validator");
  if (existsSync(dir)) {
    const files = [
      ...readdirSync(dir).filter((f) => f.endsWith(".usda")),
      ...readdirSync(join(dir, "coverage_limits")).map(
        (f) => `coverage_limits/${f}`,
      ),
    ].sort();
    for (const file of files) {
      const bytes = new Uint8Array(readFileSync(join(dir, file)));
      let row: Record<string, unknown> = { file, bytes: bytes.length };
      try {
        const { results, sources } = await readUsdBytes(
          bytes,
          file.split("/").pop()!,
        );
        row = {
          ...row,
          prims: results.length,
          breps: results.reduce((n, r) => n + r.forms.length, 0),
          refused: results.flatMap((r) => r.refused.map((x) => x.reason)),
          validationProblems: results.flatMap((r) =>
            r.forms.map((f) => validateBrep(f).length),
          ),
          projectionError: Math.max(
            0,
            ...results.map((r) => r.projectionError),
          ),
          offSurface: Math.max(0, ...results.map((r) => r.offSurface)),
          poles: results.reduce((n, r) => n + r.poles, 0),
          tiles: results
            .filter((r) => r.forms.length > 0)
            .map((r, i) =>
              tileRow({
                set: "USD BrepArray",
                name: file,
                what: "usd-brep's sample",
                forms: r.forms,
                sources: sources[i]!,
              }),
            ),
        };
      } catch (error) {
        row = { ...row, threw: String(error) };
      }
      samples.push(row);
    }
  } else {
    notes.push(
      `no usd-brep samples at ${dir}: see spikes/brep-storage/README.md`,
    );
  }
  const out = { tiles, samples, code, notes };
  writeFileSync(paths.out, JSON.stringify(out, null, 2));
  return out;
}

export const defaultUsdBrep = join(
  homedir(),
  ".cesium-bench",
  "brep-storage-spike",
  "usd-brep-3fd5b954",
);
