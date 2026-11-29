// The board's adapter against hitld over this repository's whole tracker
// (moved from dynoWork.test.ts, CS-1478). dynoWork.test.ts checks the same
// agreement on a fixed tracker that holds every kind and need the board's
// readiness (readyOf) has to get right; this one checks it on real data.
// The live tracker moves while the suite runs (other sessions claim, merge
// and file between the two reads), and reading all of it takes long on a
// loaded machine: quarantined (AGENTS.md, "Quarantine"; test/quarantine.ts),
// so it runs in the nightly stress lane and doesn't gate a merge.
import { execFileSync } from "node:child_process";
import { beforeAll, describe, expect, it } from "vitest";
import type { WorkSnapshot } from "../bench/suite/work.ts";
import { hitldPath, queryWork } from "../scripts/workBoard.mjs";

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
  encoding: "utf8",
}).trim();

/** hitld's own answer, for the adapter to agree with. */
const hitld = (...args: string[]) =>
  JSON.parse(
    execFileSync(process.execPath, [hitldPath(), ...args], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 1 << 28,
    }),
  ) as { api_version: number; entities: Array<{ id: string; entity: string }> };

describe("the board's adapter against hitld, on this repository's tracker", () => {
  let s: WorkSnapshot;
  beforeAll(async () => {
    s = await queryWork(root);
  }, 240_000);

  it("agrees with hitld: every item, the ready list, the long outcomes", () => {
    const all = hitld("work", "query", "--json");
    const ids = (kind: string) =>
      all.entities
        .filter((e) => e.entity === kind)
        .map((e) => e.id)
        .sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)));
    expect(s.items.map((i) => i.id)).toEqual(ids("item"));
    const ready = hitld("work", "query", "--ready", "--json").entities;
    expect(s.items.filter((i) => i.ready).map((i) => i.id)).toEqual(
      ready
        .map((e) => e.id)
        .sort((a, b) => Number(a.slice(3)) - Number(b.slice(3))),
    );
    // A long outcome's progress is its projects' together.
    for (const lo of s.long_outcomes) {
      const ps = s.projects.filter((p) => p.long_outcome === lo.id);
      expect(lo.progress.total).toBe(
        ps.reduce((n, p) => n + p.progress.total, 0),
      );
      expect(lo.progress.done).toBe(
        ps.reduce((n, p) => n + p.progress.done, 0),
      );
    }
    expect(s.long_outcomes.length).toBeGreaterThan(0);
    expect(s.milestones.every((m) => m.project)).toBe(true);
  }, 240_000);
});
