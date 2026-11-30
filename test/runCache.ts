// A folder for what one test run computes once and its files share
// (CS-1615): Vitest's global setup makes it before any worker starts, names
// it in CESIUM_TEST_CACHE, which the workers inherit, and removes it when the
// run ends. A `vitest run` never reads what an earlier one left, so a
// measurement of the suite's time is always a cold one. In watch mode the
// folder lasts until Vitest exits, across reruns: what is in it must check
// itself against its inputs (test/emittedDeclarations.ts does).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export default function setup(): () => void {
  const folder = mkdtempSync(join(tmpdir(), "cesium-tests-"));
  process.env.CESIUM_TEST_CACHE = folder;
  return () => {
    delete process.env.CESIUM_TEST_CACHE;
    rmSync(folder, { recursive: true, force: true });
  };
}
