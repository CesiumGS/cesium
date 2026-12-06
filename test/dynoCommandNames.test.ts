// Dyno's views, help and docs name `dyno` commands (CS-772). The old
// entry points, `bench/suite/cli.mjs` and `bench/run.mjs`, are gone (CS-721
// left them as wrappers that printed the new command), so a line that shows
// one is a command that no longer runs. This fails naming the file and line.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");

/** The old entry points, wherever a line names them (`cli.mjs`, `run.mjs`). */
const OLD_ENTRY = /(?<![\w.-])(?:cli|run)\.mjs\b/;

const TEXT = /\.(?:[cm]?[jt]sx?|mts|html|css|json|md)$/;

/** Every text file under `dir`, leaving out dependencies. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "node_modules" ? [] : filesUnder(path);
    }
    return TEXT.test(entry.name) ? [path] : [];
  });
}

/** `file:line: text` for each line of `path` that names an old entry point. */
function oldLines(path: string): string[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .flatMap((line, index) =>
      OLD_ENTRY.test(line)
        ? [`${relative(ROOT, path)}:${index + 1}: ${line.trim()}`]
        : [],
    );
}

describe("the command names Dyno shows (CS-772)", () => {
  it("catches an old line (the pattern)", () => {
    for (const line of [
      "node bench/suite/cli.mjs run",
      "<code>cli.mjs alerts</code>",
      "`node bench/run.mjs lod`",
      "bench/run.mjs",
    ]) {
      expect(OLD_ENTRY.test(line), line).toBe(true);
    }
    // Other names that end the same way are not the old entry points.
    for (const line of ["bench/dyno.mjs", "workApiRun.mjs", "precli.mjs"]) {
      expect(OLD_ENTRY.test(line), line).toBe(false);
    }
  });

  it("show no `cli.mjs` or `run.mjs` line in Dyno's views, help or pages", () => {
    const found = filesUnder(join(ROOT, "bench", "suite")).flatMap(oldLines);
    expect(found).toEqual([]);
  });

  it("show none in the docs that name Dyno's commands", () => {
    const docs = [
      ...filesUnder(join(ROOT, "handbook", "src")),
      join(ROOT, "packages", "cesium", "README.md"),
      join(ROOT, ".claude", "skills", "dyno", "SKILL.md"),
    ];
    expect(docs.flatMap(oldLines)).toEqual([]);
  });
});
