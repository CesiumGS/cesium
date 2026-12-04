// CS-576's deterministic report (report.ts), and the code each path adds to
// a download, minified with esbuild and compressed with gzip and Brotli:
//
//   node spikes/brep-storage/report.mjs [--out <file>]
//
// Reads setup's store (OCCT, SMLib, NIST's STEP files) and usd-brep's
// samples (README.md says how to fetch them); writes the report, by default
// next to the samples, outside the repository. No timing: times come from
// `dyno lab brepStorage`. esbuild comes from the repository root; spike
// tools only.
import { build } from "esbuild";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { occtDirectory } from "../../scripts/occtTools.mjs";
import { smlibDirectory } from "../../scripts/smlibTools.mjs";
import { stepSamplesDirectory } from "../../scripts/stepSamples.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const repo = resolve(here, "..", "..");
const at = process.argv.indexOf("--out");

/** Entry points whose bundles say what each path costs to download. */
const ENTRIES = {
  "BENTLEY_brep reader (Bézier tiles; the engine's today)": `export { readBrepExtension } from "${repo}/packages/core/src/brep/gltf.ts";`,
  "NURBS tile reader (the reader above, the split and both decompositions)": `export { decodeNurbs } from "${repo}/spikes/brep-storage/tile.ts";`,
  "USD subset reader (parse and compose)": `export { loadLayers, Stage } from "${repo}/spikes/usd-subset/compose.ts";`,
  "USD path (subset reader, BrepArray adapter, and the builder it calls)": `export { loadLayers, Stage } from "${repo}/spikes/usd-subset/compose.ts"; export { brepArrayPrims, readBrepArray, stageMetersPerUnit } from "${repo}/spikes/brep-storage/usdBrep.ts";`,
  "the engine parts the adapter calls (BrepBuilder, windLoop, trimNurbsCurve)": `export { BrepBuilder } from "${repo}/packages/core/src/brep/build.ts"; export { windLoop } from "${repo}/packages/core/src/brep/loops.ts"; export { trimNurbsCurve } from "${repo}/packages/core/src/brep/nurbs.ts";`,
};

const work = mkdtempSync(join(tmpdir(), "brep-storage-"));
try {
  const code = {};
  for (const [name, source] of Object.entries(ENTRIES)) {
    const entry = join(work, "entry.ts");
    writeFileSync(entry, source);
    const result = await build({
      entryPoints: [entry],
      bundle: true,
      minify: true,
      format: "esm",
      platform: "browser",
      target: "es2023",
      write: false,
      logLevel: "error",
    });
    const bytes = result.outputFiles[0].contents;
    code[name] = {
      minified: bytes.length,
      gzip: gzipSync(bytes, { level: 9 }).length,
      brotli: brotliCompressSync(bytes, {
        params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
      }).length,
    };
  }
  const bundled = join(work, "report.mjs");
  await build({
    entryPoints: [join(here, "report.ts")],
    bundle: true,
    format: "esm",
    platform: "node",
    outfile: bundled,
    external: ["*.mjs"],
    logLevel: "error",
  });
  const { report, defaultUsdBrep } = await import(pathToFileURL(bundled).href);
  const out =
    at > 0
      ? resolve(process.argv[at + 1])
      : join(defaultUsdBrep, "..", "report.json");
  // The report holds data from the store: never inside the repository.
  if (!out.endsWith(".json") || out === repo || out.startsWith(repo + sep)) {
    throw new Error(`--out must be a .json file outside the repository: ${out}`);
  }
  const result = await report(
    {
      occt: occtDirectory(),
      smlib: smlibDirectory(),
      step: stepSamplesDirectory(),
      usdBrep: defaultUsdBrep,
      out,
    },
    code,
  );
  const kib = (n) => `${(n / 1024).toFixed(1)} KiB`;
  console.log("Code, minified / gzip / Brotli:");
  for (const [name, s] of Object.entries(result.code)) {
    console.log(`  ${name}: ${kib(s.minified)} / ${kib(s.gzip)} / ${kib(s.brotli)}`);
  }
  console.log("\nTiles, Bézier → NURBS (raw; gzip; Brotli):");
  for (const t of result.tiles) {
    console.log(
      `  ${t.model} (${t.set}): ${kib(t.bezier.raw)} → ${kib(t.nurbs.raw)}; ${kib(t.bezier.gzip)} → ${kib(t.nurbs.gzip)}; ${kib(t.bezier.brotli)} → ${kib(t.nurbs.brotli)}${t.decodesIdentically ? "" : " (DIFFERS)"}`,
    );
  }
  console.log("\nusd-brep's samples:");
  for (const s of result.samples) {
    const tiles = (s.tiles ?? [])
      .map((t) => `${kib(t.bezier.brotli)} → ${kib(t.nurbs.brotli)} Brotli`)
      .join(", ");
    console.log(
      `  ${s.file}: ${s.threw ? `threw ${s.threw}` : `${s.breps} b-rep(s), refused [${s.refused.join("; ")}], problems [${s.validationProblems}], pcurve error ${s.projectionError.toExponential(1)} m, off surface ${s.offSurface.toExponential(1)} m, poles ${s.poles}${tiles ? `, ${tiles}` : ""}`}`,
    );
  }
  for (const note of result.notes) {
    console.log(`note: ${note}`);
  }
  console.log(`\nwrote ${out}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
