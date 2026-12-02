// The design tiles' module runner (CS-1728, scripts/designTiles/moduleRunner.mjs)
// finds a CommonJS dependency from the file that imports it. pnpm installs a
// package only where it is declared, so a fixture stands in: the repository's
// root has no `geographiclib-geodesic`, and the package that imports it
// declares its own copy, which says so in what it exports.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { moduleRunner } from "../scripts/designTiles/moduleRunner.mjs";

const root = mkdtempSync(join(tmpdir(), "module-runner-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function write(path: string, text: string): string {
  const file = join(root, path);
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text);
  return file;
}

describe("the design tiles' module runner", () => {
  it("resolves a CommonJS dependency only the importing package declares", async () => {
    write("package.json", '{ "name": "fixture-root", "private": true }');
    write(
      "packages/measure/node_modules/geographiclib-geodesic/package.json",
      '{ "name": "geographiclib-geodesic", "main": "index.js" }',
    );
    write(
      "packages/measure/node_modules/geographiclib-geodesic/index.js",
      'exports.Geodesic = { origin: "the measure package\'s copy" };\n',
    );
    const entry = write(
      "packages/measure/src/surface.ts",
      [
        'import { Geodesic } from "geographiclib-geodesic";',
        "export const origin: string = Geodesic.origin;",
      ].join("\n"),
    );
    const runner = await moduleRunner(root);
    try {
      const loaded = await runner.import(entry);
      expect(loaded.origin).toBe("the measure package's copy");
    } finally {
      await runner.close();
    }
  });
});
