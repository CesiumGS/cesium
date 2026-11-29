// CS-914: OpenUSD 26.11.1 in WebAssembly as a test oracle for the subset
// reader (spikes/usd-readers/oracle.ts). Each fixture is composed by both:
// the six SimReady samples, and CS-913's hostile files (usdHostileFiles.ts).
// Every difference in stage facts, prim paths and errors is stated with which
// reader is right where that can be told.
//
// OpenUSD's build lives in the setup store, never in the repository
// (spikes/usd-readers/openusd/build.sh): where the store doesn't have it, the
// oracle's tests skip and say so. The comparison's own logic runs everywhere.

import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import type { PrimRecord, StageRecord } from "../spikes/usd-readers/facts.ts";
import {
  compareFixtures,
  compareStages,
  composeWithOpenUsd,
  composeWithSubset,
  liveChildren,
  oracleBuild,
  oracleHashProblem,
  RUNNER,
  sampleFixture,
  type Compared,
  type Fixture,
  type OpenUsdAnswer,
  type SubsetAnswer,
  type Verdict,
} from "../spikes/usd-readers/oracle.ts";
import { SAMPLES, simreadyDirectory } from "../spikes/usd-readers/samples.ts";
import { hostileCase, mutatedCrate, reviewCases } from "./usdHostileFiles.ts";

/** The oracle runs OpenUSD children of up to 2 GiB, so, like test:data, it is asked for: `npm run test:oracle`. */
const ASKED = !["", "0"].includes(process.env["OPENUSD_ORACLE"] ?? "");
const FOUND = oracleBuild();
const BUILD = ASKED ? FOUND : undefined;
const SKIP_REASON = !ASKED
  ? "OPENUSD_ORACLE isn't set (npm run test:oracle sets it)"
  : "OpenUSD's oracle build isn't in the setup store (spikes/usd-readers/openusd/build.sh makes it)";
if (!BUILD) {
  console.log(`usdOpenUsdOracle: ${SKIP_REASON}; the oracle's tests skip.`);
}
/** A describe title that says why, when its tests skip. */
const withBuild = (title: string): string =>
  BUILD ? title : `${title} (skipped: ${SKIP_REASON})`;

const prim = (path: string, typeName = "Xform"): PrimRecord => ({
  path,
  typeName,
  apiSchemas: [],
  attrs: {},
  rels: {},
});

const stage = (
  paths: readonly string[],
  errors: readonly string[] = [],
): StageRecord => ({
  upAxis: "Z",
  metersPerUnit: 1,
  defaultPrim: "World",
  prims: paths.map((p) => prim(p)),
  errors,
});

const composed = (record: StageRecord): OpenUsdAnswer => ({
  kind: "composed",
  record,
});

const subset = (record: StageRecord, stopped = false): SubsetAnswer => ({
  record,
  stopped,
});

describe("comparing two readers' stages", () => {
  it("finds nothing when they agree", () => {
    const s = stage(["/World", "/World/M"], ["Could not open asset @a@."]);
    expect(compareStages(composed(s), subset(s))).toEqual([]);
  });

  it("states a missing prim, its fact, and that OpenUSD is right when both finished", () => {
    const d = compareStages(
      composed(stage(["/World", "/World/M"])),
      subset(stage(["/World"])),
    );
    expect(d.map((x) => [x.what, x.right])).toEqual([
      ["fact", "openusd"],
      ["paths", "openusd"],
    ]);
    expect(d[0]!.detail).toBe("prims: OpenUSD 2, the subset reader 1.");
    expect(d[1]!.detail).toBe('1 prims only OpenUSD composes: "/World/M".');
  });

  it("states errors only one reader reports, each way", () => {
    const d = compareStages(
      composed(stage(["/World"], ["A", "B"])),
      subset(stage(["/World"], ["B", "C"])),
    );
    expect(d.map((x) => x.detail)).toEqual([
      '1 errors only OpenUSD reports: "A".',
      '1 errors only the subset reader reports: "C".',
    ]);
  });

  it("puts a difference down to the subset reader's stated limit when it applied one", () => {
    const stop =
      "Reading stopped at the subset reader's work limit of 5 units; the rest of the stage is not read or composed.";
    const d = compareStages(
      composed(stage(["/World", "/World/M"])),
      subset(stage(["/World"], [stop]), true),
    );
    expect(d.map((x) => [x.what, x.right])).toEqual([
      ["fact", "subset-limit"],
      ["paths", "subset-limit"],
      ["errors", "subset-limit"],
    ]);
    // A parser's cap and quoted()'s cut of a long path are stated limits too.
    for (const message of [
      "Could not open root layer @r.usda@: usda: a path longer than 4096 characters.",
      `Could not open asset @${"a".repeat(200)}… (9000 characters)@ for reference introduced by @r.usda@</W>.`,
    ]) {
      const [first] = compareStages(
        composed(stage(["/World"])),
        subset(stage([], [message])),
      );
      expect(first!.right).toBe("subset-limit");
    }
  });

  it("puts down to a limit only what the limit can explain", () => {
    const stop =
      "Reading stopped at the subset reader's work limit of 5 units; the rest of the stage is not read or composed.";
    const theirs: StageRecord = {
      ...stage(["/World", "/World/A", "/World/B"]),
      prims: [prim("/World"), prim("/World/A", "Mesh"), prim("/World/B")],
    };
    // Stopped early, and also wrong about things the limit can't explain:
    // the stage's up axis, the type of a prim both compose (so a mesh too
    // few), and a prim OpenUSD doesn't have.
    const ours: StageRecord = {
      ...stage(["/World", "/World/A", "/World/X"], [stop]),
      upAxis: "Y",
    };
    const d = compareStages(composed(theirs), subset(ours, true));
    const verdicts = Object.fromEntries(
      d.map((x) => [x.detail.split(":")[0], x.right]),
    );
    expect(verdicts).toEqual({
      upAxis: "openusd",
      meshes: "openusd",
      "1 prims only OpenUSD composes": "subset-limit",
      "1 prims only the subset reader composes": "openusd",
      "1 prims both compose differ in type or applied schemas": "openusd",
      "1 limit messages only the subset reader reports": "subset-limit",
    });
    // Fewer meshes because of prims it left out is the limit's.
    const short = compareStages(
      composed(theirs),
      subset(
        {
          ...stage(["/World"], [stop]),
          prims: [prim("/World")],
        },
        true,
      ),
    );
    expect(short.filter((x) => x.right === "openusd")).toEqual([]);
  });

  it("counts only the subset reader's own cut of a long path as a limit", () => {
    // The same words, written in the file rather than made by quoted().
    const [d] = compareStages(
      composed(stage(["/World"])),
      subset(
        stage(
          [],
          [
            "Could not open asset @x… (9000 characters)@ for reference introduced by @r.usda@</W>.",
          ],
        ),
      ),
    );
    expect(d!.right).toBe("openusd");
  });

  it("can't tell when OpenUSD didn't finish", () => {
    for (const answer of [
      { kind: "timed-out", ms: 10 },
      { kind: "timed-out", ms: 10, composed: { prims: 3, ms: 2 } },
      { kind: "crashed", detail: "out of memory", printed: [] },
    ] as const) {
      const d = compareStages(answer, subset(stage(["/World"])));
      expect(d).toHaveLength(1);
      expect(d[0]!.right).toBe("cannot-tell");
    }
  });

  it("takes both refusing a stage, each with an error, as agreement, and OpenUSD's refusal as right", () => {
    const refused: OpenUsdAnswer = { kind: "refused", errors: ["bad"] };
    expect(
      compareStages(refused, subset(stage([], ["Could not open root"]))),
    ).toEqual([]);
    const [d] = compareStages(refused, subset(stage(["/World"])));
    expect(d!.what).toBe("opened");
    expect(d!.right).toBe("openusd");
    // A silent refusal is not agreement: the subset reader should say why.
    const [silent] = compareStages(refused, subset(stage([])));
    expect(silent!.right).toBe("openusd");
    expect(silent!.detail).toContain("composed no prims and reported no error");
  });
});

/**
 * Every branch of the comparison, each side, with and without a stated
 * limit, and its verdict: a limit explains only what is missing from the
 * subset reader's result (limitCanExplain). "agrees" means no difference;
 * null, a case that can't arise (a limit message without a limit).
 */
describe("what a stated limit can explain", () => {
  const STOP =
    "Reading stopped at the subset reader's work limit of 5 units; the rest of the stage is not read or composed.";
  const rec = (
    prims: readonly PrimRecord[],
    errors: readonly string[] = [],
    upAxis: string | null = "Z",
  ): StageRecord => ({ ...stage([], errors), upAxis, prims });
  const W = prim("/World");
  const refused: OpenUsdAnswer = { kind: "refused", errors: ["bad"] };
  type Expected = Verdict | "agrees" | null;
  const rows: {
    name: string;
    theirs: OpenUsdAnswer;
    ours: StageRecord;
    /** The start of the difference's detail. */
    pick: string;
    /** Under a limit, and without one. */
    expected: readonly [Expected, Expected];
  }[] = [
    {
      name: "prims only OpenUSD composes",
      theirs: composed(rec([W, prim("/World/B")])),
      ours: rec([W]),
      pick: "1 prims only OpenUSD composes",
      expected: ["subset-limit", "openusd"],
    },
    {
      name: "prims only the subset reader composes",
      theirs: composed(rec([W])),
      ours: rec([W, prim("/World/X")]),
      pick: "1 prims only the subset reader composes",
      expected: ["openusd", "openusd"],
    },
    {
      name: "a prim both compose, of another type",
      theirs: composed(rec([W, prim("/World/A", "Scope")])),
      ours: rec([W, prim("/World/A")]),
      pick: "1 prims both compose differ",
      expected: ["openusd", "openusd"],
    },
    {
      name: "a fact short by prims the subset reader left out",
      theirs: composed(rec([W, prim("/World/M", "Mesh")])),
      ours: rec([W]),
      pick: "meshes:",
      expected: ["subset-limit", "openusd"],
    },
    {
      name: "a fact wrong on prims both compose",
      theirs: composed(rec([W, prim("/World/M")])),
      ours: rec([W, prim("/World/M", "Mesh")]),
      pick: "meshes:",
      expected: ["openusd", "openusd"],
    },
    {
      name: "a stage fact the subset reader never read",
      theirs: composed(rec([W])),
      ours: rec([W], [], null),
      pick: "upAxis:",
      expected: ["subset-limit", "openusd"],
    },
    {
      name: "a stage fact the subset reader read wrong",
      theirs: composed(rec([W])),
      ours: rec([W], [], "Y"),
      pick: "upAxis:",
      expected: ["openusd", "openusd"],
    },
    {
      name: "an error only OpenUSD reports, about a prim the subset reader left out",
      theirs: composed(
        rec(
          [W, prim("/World/B")],
          [
            "Could not open asset @a/x.usda@ for reference introduced by @a/root.usda@</World/B>.",
          ],
        ),
      ),
      ours: rec([W]),
      pick: "1 errors only OpenUSD reports",
      expected: ["subset-limit", "openusd"],
    },
    {
      name: "an error only OpenUSD reports, about a prim the subset reader composed",
      theirs: composed(
        rec(
          [W, prim("/World/B")],
          [
            "Could not open asset @a/x.usda@ for reference introduced by @a/root.usda@</World{v=on}B>.",
          ],
        ),
      ),
      ours: rec([W, prim("/World/B")]),
      pick: "1 errors only OpenUSD reports",
      expected: ["openusd", "openusd"],
    },
    {
      name: "an error only OpenUSD reports in full, which the subset reader reports cut",
      theirs: composed(
        rec(
          [W, prim("/World/B")],
          [
            `Could not open asset @${"p".repeat(500)}@ for reference introduced by @a/root.usda@</World/B>.`,
          ],
        ),
      ),
      ours: rec(
        [W, prim("/World/B")],
        [
          `Could not open asset @${"p".repeat(200)}… (500 characters)@ for reference introduced by @a/root.usda@</World/B>.`,
        ],
      ),
      pick: "1 errors only OpenUSD reports",
      // The cut is itself a limit, so this case has one either way.
      expected: ["subset-limit", "subset-limit"],
    },
    {
      name: "an error only OpenUSD reports, naming no prim",
      theirs: composed(
        rec(
          [W],
          [
            "Could not load sublayer @a/s.usda@ of layer @a/root.usda@; skipping.",
          ],
        ),
      ),
      ours: rec([W]),
      pick: "1 errors only OpenUSD reports",
      expected: ["subset-limit", "openusd"],
    },
    {
      name: "an error only the subset reader reports",
      theirs: composed(rec([W])),
      ours: rec(
        [W],
        [
          "Could not open asset @a/x.usda@ for reference introduced by @a/root.usda@</World>.",
        ],
      ),
      pick: "1 errors only the subset reader reports",
      expected: ["openusd", "openusd"],
    },
    {
      name: "the subset reader's limit message",
      theirs: composed(rec([W])),
      ours: rec([W]),
      pick: "1 limit messages only the subset reader reports",
      expected: ["subset-limit", null],
    },
    {
      name: "a stage OpenUSD refuses and the subset reader composes",
      theirs: refused,
      ours: rec([W]),
      pick: "OpenUSD refuses the stage",
      expected: ["openusd", "openusd"],
    },
    {
      name: "a stage OpenUSD refuses and the subset reader leaves empty",
      theirs: refused,
      ours: rec([]),
      pick: "OpenUSD refuses the stage",
      // Under a limit the subset reader says why (its limit): both refuse.
      expected: ["agrees", "openusd"],
    },
  ];
  for (const row of rows) {
    for (const [underLimit, expected] of [
      [true, row.expected[0]],
      [false, row.expected[1]],
    ] as const) {
      if (expected === null) {
        continue;
      }
      it(`${row.name}, ${underLimit ? "under a limit" : "without one"}: ${expected}`, () => {
        const ours = underLimit
          ? { ...row.ours, errors: [...row.ours.errors, STOP] }
          : row.ours;
        const d = compareStages(row.theirs, subset(ours, underLimit));
        if (expected === "agrees") {
          expect(d).toEqual([]);
        } else {
          expect(
            d.filter((x) => x.detail.startsWith(row.pick)).map((x) => x.right),
          ).toEqual([expected]);
        }
      });
    }
  }
});

/** The six samples, from the setup store. */
const samples = SAMPLES.map(([id, root]) => sampleFixture(id, root)).filter(
  (f): f is Fixture => f !== undefined,
);

/** A stage of 2^30 prims in 6 KB: OpenUSD composes it until it is killed. */
const FAN_OUT: Fixture = (() => {
  let src = `#usda 1.0\n(\n    defaultPrim = "L0"\n)\n`;
  for (let i = 0; i < 30; i++) {
    src += `def Xform "L${i}"\n{\n    def Xform "a" (\n        prepend references = </L${i + 1}>\n    )\n    {\n    }\n    def Xform "b" (\n        prepend references = </L${i + 1}>\n    )\n    {\n    }\n}\n`;
  }
  src += `def Xform "L30" {}\n`;
  return {
    name: "fan-out",
    root: "f/root.usda",
    files: { "f/root.usda": src },
  };
})();

/** Whether process `pid` is still running. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Waits until process `pid` is gone, for up to `ms`; true if it went. */
async function gone(pid: number, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (!alive(pid)) {
      return true;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return !alive(pid);
}

describe.skipIf(!BUILD)(
  withBuild("the oracle, with OpenUSD from the setup store"),
  () => {
    it("is the build SOURCES.md records, by sha256", () => {
      expect(oracleHashProblem(BUILD!)).toBeUndefined();
    });

    it("composes a stage with a missing reference as the subset reader does, in OpenUSD's words", async () => {
      const fixture: Fixture = {
        name: "missing reference",
        root: "a/root.usda",
        files: {
          "a/root.usda": `#usda 1.0\n(\n    defaultPrim = "World"\n)\ndef Xform "World" (\n    prepend references = @./gone.usda@\n)\n{\n    def Mesh "M" {}\n}\n`,
        },
      };
      const theirs = await composeWithOpenUsd(BUILD!, fixture);
      expect(theirs.kind).toBe("composed");
      expect(theirs.kind === "composed" && theirs.record.errors).toEqual([
        "Could not open asset @a/gone.usda@ for reference introduced by @a/root.usda@</World>.",
      ]);
      expect(compareStages(theirs, await composeWithSubset(fixture))).toEqual(
        [],
      );
    });

    it("stops OpenUSD at its deadline", async () => {
      const answer = await composeWithOpenUsd(
        BUILD!,
        { name: "any", root: "r.usda", files: { "r.usda": "#usda 1.0\n" } },
        1,
      );
      expect(answer.kind).toBe("timed-out");
    });

    it("kills itself at its deadline when nothing else does", async () => {
      // The runner alone, as a parent that never kills it would leave it.
      const child = spawn(process.execPath, [RUNNER, BUILD!, "500"], {
        stdio: ["pipe", "ignore", "ignore"],
      });
      const src = FAN_OUT.files["f/root.usda"] as string;
      child.stdin.end(
        `${JSON.stringify({ root: FAN_OUT.root, files: [[FAN_OUT.root, Buffer.byteLength(src)]] })}\n${src}`,
      );
      const started = Date.now();
      try {
        // Its deadline (0.5 s), its slack (2 s), and its start; this test
        // stops waiting before its own timeout, so the finally below runs.
        const signal = await new Promise<NodeJS.Signals | "still running">(
          (resolve) => {
            const wait = setTimeout(() => resolve("still running"), 15_000);
            child.once("exit", (_code, s) => {
              clearTimeout(wait);
              resolve(s ?? "still running");
            });
          },
        );
        expect(signal).toBe("SIGKILL");
        expect(Date.now() - started).toBeLessThan(10_000);
      } finally {
        child.kill("SIGKILL");
      }
    }, 30_000);

    for (const signal of ["SIGKILL", "SIGTERM"] as const) {
      it(`is gone within seconds when its parent is killed with ${signal}`, async () => {
        // A parent that composes the fan-out with a deadline far away, then
        // is killed: by SIGKILL, which nothing in it sees (the child notices
        // on its own), and by SIGTERM (the parent kills the child on its way out).
        const oracle = pathToFileURL(
          RUNNER.replace(/openusd\/oracle\.mjs$/, "oracle.ts"),
        ).href;
        const parent = spawn(
          process.execPath,
          [
            "--input-type=module",
            "-e",
            `const { composeWithOpenUsd } = await import(${JSON.stringify(oracle)});
await composeWithOpenUsd(${JSON.stringify(BUILD)}, ${JSON.stringify(FAN_OUT)}, 600000, { onSpawn: (pid) => console.log(pid) });`,
          ],
          { stdio: ["ignore", "pipe", "ignore"] },
        );
        let child = 0;
        try {
          child = await new Promise<number>((resolve, reject) => {
            parent.stdout.once("data", (c: Buffer) =>
              resolve(Number(String(c).trim())),
            );
            parent.once("exit", () =>
              reject(new Error("the parent exited first")),
            );
          });
          expect(child).toBeGreaterThan(0);
          // Let it get into OpenUSD's composition.
          await new Promise((r) => setTimeout(r, 1500));
          expect(alive(child)).toBe(true);
          parent.kill(signal);
          expect(await gone(child, 5_000)).toBe(true);
        } finally {
          parent.kill("SIGKILL");
          if (child > 0 && alive(child)) {
            process.kill(child, "SIGKILL");
          }
        }
      }, 30_000);
    }

    it("stops at once when its signal aborts, and leaves no child running", async () => {
      const started = Date.now();
      await expect(
        compareFixtures(BUILD!, [FAN_OUT, FAN_OUT, FAN_OUT], {
          deadlineMs: 600_000,
          signal: AbortSignal.timeout(1000),
        }),
      ).rejects.toThrow();
      expect(Date.now() - started).toBeLessThan(10_000);
      expect(liveChildren()).toBe(0);
    }, 30_000);

    it.skipIf(samples.length === 0)(
      "agrees with the subset reader on all six SimReady samples: facts, prim paths, types, schemas and errors (needs the samples)",
      async ({ signal }) => {
        // Some samples but not all is a broken store, not a reason to skip.
        expect(
          samples.map((f) => f.name),
          "the setup store has only some of the six samples",
        ).toEqual(SAMPLES.map(([id]) => id));
        const rs = await compareFixtures(BUILD!, samples, { signal });
        for (const r of rs) {
          expect(r.openusd, r.name).toBe("composed");
          expect(r.differences, r.name).toEqual([]);
        }
      },
      120_000,
    );
  },
);

/**
 * The hostile files where the subset reader differs from OpenUSD and
 * OpenUSD is right, found by this oracle: the differences' kinds, and why.
 * A new one fails the test, and so does one that goes away, so the list
 * stays true.
 */
const KNOWN: Readonly<Record<string, { what: string; why: string }>> = {
  "seed 9142: crateBigTokens + deepStack": {
    what: "errors",
    why: "OpenUSD rejects the crate sublayer, whose token table doesn't decompress (LZ4), and says so; the subset reader reads it and reports nothing. The prims and facts agree.",
  },
  "seed 9165: longList": {
    what: "opened",
    why: "OpenUSD refuses the root layer: one list op names the same reference twice ('Duplicate items exist for field references'). The subset reader composes it.",
  },
};

/**
 * Each hostile file's verdicts where OpenUSD finished: what it did, then how
 * many differences are OpenUSD's, the subset reader's limit's, and can't be
 * told. From a run of this test's fixtures with a 30-second deadline
 * (2026-11-24). Checked wherever OpenUSD finishes, so a difference that
 * drifts from one verdict to another, or into hiding behind a limit, fails.
 */
const PROFILE: Readonly<
  Record<string, readonly ["composed" | "refused", number, number, number]>
> = {
  "review 1: 25,000,000 crate specs with no fields (68 KB)": [
    "composed",
    0,
    2,
    0,
  ],
  "review 3: 20 package entries aliasing a 60 MB layer of whitespace": [
    "composed",
    0,
    2,
    0,
  ],
  "review 4: a 60 MiB string that never ends": ["composed", 0, 2, 0],
  "review 5: a crate token table of 64 MiB of nulls": ["composed", 0, 2, 0],
  "review 6: a crate int64 array of 79,000,000 values (71 KB)": [
    "composed",
    0,
    2,
    0,
  ],
  "seed 9130: wideChildren": ["composed", 0, 0, 0],
  "seed 9132: strangeAssets": ["refused", 0, 0, 0],
  "seed 9135: garbage + wideChildren + factsTaxonomies": ["refused", 0, 0, 0],
  "seed 9136: usdzBrackets": ["composed", 0, 2, 0],
  "seed 9137: longList + climbing + usdzManyPackages": ["refused", 0, 0, 0],
  "seed 9139: longNames + garbage": ["refused", 0, 0, 0],
  "seed 9140: deepPrims + openBraces + crateEmptySpecs": ["refused", 0, 0, 0],
  "seed 9141: classSelections": ["composed", 0, 3, 0],
  "seed 9142: crateBigTokens + deepStack": ["composed", 1, 0, 0],
  "seed 9143: wideProps": ["composed", 0, 0, 0],
  "seed 9145: deepPrims + wideProps": ["composed", 0, 4, 0],
  "seed 9147: wideChildren": ["composed", 0, 0, 0],
  "seed 9148: usdzAliased + deepPrims": ["composed", 0, 5, 0],
  "seed 9151: strangeAssets": ["refused", 0, 0, 0],
  "seed 9152: garbage + longList + variantScan": ["refused", 0, 0, 0],
  "seed 9165: longList": ["refused", 1, 0, 0],
  "crate seed 913": ["refused", 0, 0, 0],
  "crate seed 914": ["refused", 0, 0, 0],
  "crate seed 916": ["refused", 0, 0, 0],
  "crate seed 917": ["refused", 0, 0, 0],
  "crate seed 918": ["refused", 0, 0, 0],
  "crate seed 919": ["refused", 0, 0, 0],
  "crate seed 920": ["refused", 0, 0, 0],
  "crate seed 923": ["refused", 0, 0, 0],
  "crate seed 924": ["refused", 0, 0, 0],
};

/** CS-913's hostile files: its review's six, generated ones, and mutated crate files. */
function hostileFixtures(): Fixture[] {
  const fixtures: Fixture[] = [
    ...reviewCases(),
    ...Array.from({ length: 24 }, (_, i) => hostileCase(9130 + i)),
    // Found in a wider run (9130 to 9189).
    hostileCase(9165),
  ];
  const crate = `${simreadyDirectory()}/common_assets/props_general/industrialplasticpallet_a01/simready_usd/industrialplasticpallet_a01_base.usd`;
  if (existsSync(crate)) {
    const bytes = new Uint8Array(readFileSync(crate));
    fixtures.push(
      ...Array.from({ length: 12 }, (_, i) => mutatedCrate(bytes, 913 + i)),
    );
  }
  return fixtures;
}

function table(rs: readonly Compared[]): string {
  return rs
    .map((r) =>
      [
        `${r.name} [OpenUSD ${r.openusd}]: ${r.differences.length ? "" : "agrees"}`,
        ...r.differences.map(
          (d) => `  ${d.what}, ${d.right}: ${d.detail} (${d.why})`,
        ),
      ].join("\n"),
    )
    .join("\n");
}

describe.skipIf(!BUILD)(
  withBuild("CS-913's hostile files, with OpenUSD from the setup store"),
  () => {
    it("every difference has a verdict, and those where OpenUSD is right are the known ones", async ({
      signal,
    }) => {
      const rs = await compareFixtures(BUILD!, hostileFixtures(), {
        deadlineMs: 5_000,
        signal,
      });
      console.log(table(rs));
      // On a machine too loaded for OpenUSD to finish, every fixture times
      // out to cannot-tell and nothing would be compared: fail instead.
      const done = new Set(
        rs
          .filter((r) => r.openusd === "composed" || r.openusd === "refused")
          .map((r) => r.name),
      );
      for (const name of Object.keys(KNOWN)) {
        expect(
          done.has(name),
          `machine too loaded to compare: OpenUSD didn't finish ${name}`,
        ).toBe(true);
      }
      const wrong = Object.fromEntries(
        rs
          .filter((r) => r.differences.some((d) => d.right === "openusd"))
          .map((r) => [
            r.name,
            [
              ...new Set(
                r.differences
                  .filter((d) => d.right === "openusd")
                  .map((d) => d.what),
              ),
            ].join(", "),
          ]),
      );
      // A known one counts only where OpenUSD finished: on a loaded machine
      // a fixture can run past the deadline, and then nothing can be told.
      const finished = done;
      const count = (r: Compared, v: Verdict) =>
        r.differences.filter((d) => d.right === v).length;
      const profiles = Object.fromEntries(
        rs
          .filter((r) => r.openusd === "composed" || r.openusd === "refused")
          .map((r) => [
            r.name,
            [
              r.openusd,
              count(r, "openusd"),
              count(r, "subset-limit"),
              count(r, "cannot-tell"),
            ],
          ]),
      );
      // A fixture OpenUSD finishes on a quieter machine, but the profile
      // doesn't list, is recorded, not failed: add it to PROFILE.
      const unlisted = Object.keys(profiles).filter((n) => !(n in PROFILE));
      if (unlisted.length > 0) {
        console.warn(
          `usdOpenUsdOracle: ${unlisted.length} fixtures finished that PROFILE doesn't list: ${unlisted.join("; ")}`,
        );
      }
      expect(
        Object.fromEntries(
          Object.entries(profiles).filter(([name]) => name in PROFILE),
        ),
      ).toEqual(
        Object.fromEntries(
          Object.entries(PROFILE).filter(([name]) => name in profiles),
        ),
      );
      expect(wrong).toEqual(
        Object.fromEntries(
          Object.entries(KNOWN)
            .filter(([name]) => finished.has(name))
            .map(([name, k]) => [name, k.what]),
        ),
      );
    }, 600_000);
  },
);
