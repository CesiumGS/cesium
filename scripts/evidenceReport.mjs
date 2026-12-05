// The evidence report (CS-597): runs the evidence suite (test/evidence/)
// once, joins each claim of test/registry/evidence/claims/ with what its
// test measured, and writes a report a person can audit: which claim, which
// test, which run. test/evidence/README.md says what the suite is.
//
//   node scripts/evidenceReport.mjs [--out-dir <dir>] [--print]
//
// It writes <run ID>.md and <run ID>.json to the output folder (by default
// ~/.cesium-bench/evidence, outside the repository) and prints the summary,
// or the whole report with --print. It exits 1 when a claim doesn't hold or
// has no evidence, or the claims are malformed. The suite is hermetic and
// takes a few seconds; it takes no lock.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadClaims } from "../test/registry/evidence/index.ts";
import {
  joinRun,
  renderMarkdown,
  summarize,
} from "../test/evidence/report.ts";
import { refuseOutDir } from "./evidenceOutDir.mjs";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");

const args = process.argv.slice(2);
let outDir = join(homedir(), ".cesium-bench", "evidence");
let print = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--out-dir" && args[i + 1]) {
    outDir = resolve(args[++i]);
  } else if (args[i] === "--print") {
    print = true;
  } else {
    console.error(
      "usage: node scripts/evidenceReport.mjs [--out-dir <dir>] [--print]",
    );
    process.exit(2);
  }
}

// Reports stay outside the repository and every git working tree, like
// Dyno's records: a report is a run's output, not a source.
const refused = refuseOutDir(outDir, root);
if (refused) {
  console.error(
    `evidenceReport: ${refused}; choose a folder outside every git working tree`,
  );
  process.exit(2);
}

function git(...gitArgs) {
  const r = spawnSync("git", gitArgs, { cwd: root, encoding: "utf8" });
  if (r.status !== 0) {
    throw new Error(`git ${gitArgs.join(" ")} failed: ${r.stderr}`);
  }
  return r.stdout.trim();
}

const commit = git("rev-parse", "HEAD");
const uncommitted = git("status", "--porcelain")
  .split("\n")
  .filter(Boolean)
  .map((line) => line.slice(3));
const now = new Date();
const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
const runId = `evidence-${stamp}-${commit.slice(0, 10)}${uncommitted.length > 0 ? "-uncommitted" : ""}`;
const vitestPackage = JSON.parse(
  readFileSync(join(root, "node_modules", "vitest", "package.json"), "utf8"),
);

// One run of the suite, its JSON report in a temporary folder.
const scratch = mkdtempSync(join(tmpdir(), "evidence-"));
const jsonPath = join(scratch, "vitest.json");
const vitest = spawnSync(
  "nice",
  [
    "-n",
    "5",
    process.execPath,
    join(root, "node_modules", "vitest", "vitest.mjs"),
    "run",
    "test/evidence/",
    "--maxWorkers=2",
    "--reporter=json",
    `--outputFile=${jsonPath}`,
  ],
  { cwd: root, stdio: ["ignore", "ignore", "inherit"] },
);
let json;
try {
  json = JSON.parse(readFileSync(jsonPath, "utf8"));
} catch {
  console.error(
    `evidenceReport: the suite wrote no JSON report (Vitest exited ${vitest.status})`,
  );
  process.exit(1);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

const { claims, problems } = await loadClaims();
const results = joinRun(claims, json, root);
const run = {
  runId,
  commit,
  uncommitted,
  date: now.toISOString(),
  node: process.versions.node,
  v8: process.versions.v8,
  platform: `${process.platform} ${process.arch}`,
  vitest: vitestPackage.version,
};
const markdown = renderMarkdown(results, run);

mkdirSync(outDir, { recursive: true });
const mdPath = join(outDir, `${runId}.md`);
writeFileSync(mdPath, markdown);
writeFileSync(
  join(outDir, `${runId}.json`),
  `${JSON.stringify({ run, problems, results }, null, 2)}\n`,
);

if (print) {
  process.stdout.write(markdown);
} else {
  console.log(`${runId}: ${summarize(results)}`);
  for (const r of results.filter((x) => x.verdict !== "holds")) {
    console.log(`  ${r.verdict}: ${r.claim.id}${r.problems.length ? ` (${r.problems.join("; ")})` : ""}`);
  }
}
for (const p of problems) {
  console.error(`evidenceReport: ${p}`);
}
console.log(`report: ${mdPath}`);
process.exit(
  problems.length === 0 && results.every((r) => r.verdict === "holds") ? 0 : 1,
);
