// The evidence report's join and text (CS-597), on fixtures: a claim holds
// only when the test the claim names passed and recorded a measurement
// within the claim's own bound, a sampled claim only with its bound fitted
// on another sample in the same run, and the report says when it doesn't.
// Also checks that the claims in test/registry/evidence/claims/ are well
// formed.
import { describe, expect, it } from "vitest";
import { loadClaims } from "../registry/evidence/index.ts";
import type { Claim } from "../registry/evidence/types.ts";
import type { Evidence, FitRecord } from "./measure.ts";
import {
  joinRun,
  renderMarkdown,
  summarize,
  type RunInfo,
  type VitestJson,
} from "./report.ts";

const ROOT = "/repo";

const exactClaim = (id: string): Claim => ({
  id,
  subject: "a function",
  statement: "It holds exactly.",
  bound: 0,
  unit: "units",
  domain: "everywhere",
  reference: "exact",
  basis: "exact",
  basisNote: "argued",
  limits: "none",
  test: "test/evidence/fixture.test.ts",
  item: "CS-597",
});

const claim = (id: string, bound = 2): Claim => ({
  ...exactClaim(id),
  statement: "It is within 2 units at the sampled inputs (seed 2, 10 cases).",
  bound,
  basis: "sampled",
  sample: { fit: "seed 1", check: "seed 2", cases: 10 },
  basisNote: "measured",
});

const evidence = (
  id: string,
  measured: number,
  bound = 2,
  sample: string | undefined = "seed 2",
): Evidence => ({
  claim: id,
  bound,
  unit: "units",
  ...(sample === undefined ? {} : { sample }),
  cases: 10,
  measured,
  worst: "the worst case",
});

const fitOf = (id: string, measured: number, sample = "seed 1"): FitRecord => ({
  claim: id,
  sample,
  bound: 2,
  cases: 9,
  measured,
  worst: "the fit's worst case",
});

const run = (
  rows: {
    file?: string;
    name: string;
    status?: string;
    evidence?: Evidence;
    fit?: FitRecord;
    mutant?: { claim: string; mutant: string; measured: number; bound: number };
  }[],
): VitestJson => ({
  testResults: [
    ...new Set(rows.map((r) => r.file ?? "test/evidence/fixture.test.ts")),
  ].map((file) => ({
    name: `${ROOT}/${file}`,
    assertionResults: rows
      .filter((r) => (r.file ?? "test/evidence/fixture.test.ts") === file)
      .map((r) => ({
        fullName: r.name,
        status: r.status ?? "passed",
        meta: { evidence: r.evidence, fit: r.fit, mutant: r.mutant },
      })),
  })),
});

const INFO: RunInfo = {
  runId: "evidence-20261205T000000Z-abcdef1",
  commit: "abcdef1234567890",
  uncommitted: [],
  date: "2026-12-05T00:00:00.000Z",
  node: "24.19.0",
  v8: "13.6",
  platform: "darwin arm64",
  vitest: "5.1.0",
};

describe("the evidence report", () => {
  const claims = new Map([
    ...[
      "a.holds",
      "a.fails",
      "a.failed",
      "a.missing",
      "a.elsewhere",
      "a.rebound",
      "a.empty",
      "a.unfitted",
      "a.overfitted",
      "a.sameSample",
      "a.otherSample",
      "a.fitRebound",
      "a.fitTwice",
    ].map((id) => [id, claim(id)] as const),
    ...["b.exact", "reference.exact"].map(
      (id) => [id, exactClaim(id)] as const,
    ),
  ]);
  const fitted = [...claims.keys()]
    .filter(
      (id) =>
        claims.get(id)!.basis === "sampled" &&
        ![
          "a.unfitted",
          "a.overfitted",
          "a.sameSample",
          "a.fitRebound",
          "a.fitTwice",
        ].includes(id),
    )
    .map((id) => ({ name: `${id} fitted`, fit: fitOf(id, 1) }));
  const results = joinRun(
    claims,
    run([
      ...fitted,
      { name: "overfitted", fit: fitOf("a.overfitted", 1.5) },
      { name: "same sample", fit: fitOf("a.sameSample", 1, "seed 2") },
      { name: "fit rebound", fit: { ...fitOf("a.fitRebound", 1), bound: 5 } },
      { name: "fit once", fit: fitOf("a.fitTwice", 1) },
      { name: "fit again", fit: fitOf("a.fitTwice", 1) },
      { name: "fit rebound check", evidence: evidence("a.fitRebound", 1) },
      { name: "fit twice check", evidence: evidence("a.fitTwice", 1) },
      { name: "unfitted", evidence: evidence("a.unfitted", 1) },
      { name: "overfitted check", evidence: evidence("a.overfitted", 1) },
      { name: "same sample check", evidence: evidence("a.sameSample", 1) },
      {
        name: "other sample",
        evidence: evidence("a.otherSample", 1, 2, "seed 1"),
      },
      { name: "exact", evidence: evidence("b.exact", 0, 0, undefined) },
      {
        name: "reference",
        evidence: evidence("reference.exact", 0, 0, undefined),
      },
      { name: "holds", evidence: evidence("a.holds", 1.5) },
      { name: "over its bound", evidence: evidence("a.fails", 3) },
      { name: "failed", status: "failed", evidence: evidence("a.failed", 1) },
      {
        file: "test/evidence/other.test.ts",
        name: "elsewhere",
        evidence: evidence("a.elsewhere", 1),
      },
      { name: "rebound", evidence: evidence("a.rebound", 1, 5) },
      {
        name: "no cases",
        // What Vitest's JSON holds for a check with no cases: NaN as null.
        evidence: {
          ...evidence("a.empty", 0),
          cases: 0,
          measured: null as unknown as number,
        },
      },
      {
        name: "mutant under the bound",
        mutant: {
          claim: "a.holds",
          mutant: "too small",
          measured: 1,
          bound: 2,
        },
      },
      {
        name: "mutant",
        mutant: {
          claim: "a.holds",
          mutant: "a broken one",
          measured: 9,
          bound: 2,
        },
      },
      {
        name: "mutant that survived",
        status: "failed",
        mutant: { claim: "a.fails", mutant: "survivor", measured: 1, bound: 2 },
      },
    ]),
    ROOT,
  );
  const by = (id: string) => results.find((r) => r.claim.id === id)!;

  it("holds a claim whose named test passed within the claim's bound", () => {
    expect(by("a.holds").verdict).toBe("holds");
    expect(by("a.holds").test).toEqual({
      file: "test/evidence/fixture.test.ts",
      name: "holds",
      status: "passed",
    });
  });

  it("fails a claim measured past its bound, or whose test failed", () => {
    expect(by("a.fails").verdict).toBe("fails");
    expect(by("a.failed").verdict).toBe("fails");
  });

  it("says when no test recorded a claim", () => {
    expect(by("a.missing").verdict).toBe("no evidence");
  });

  it("fails a claim recorded by another test, or against another bound", () => {
    expect(by("a.elsewhere").verdict).toBe("fails");
    expect(by("a.elsewhere").problems[0]).toMatch(
      /recorded by test\/evidence\/other\.test\.ts/,
    );
    expect(by("a.rebound").verdict).toBe("fails");
    expect(by("a.rebound").problems[0]).toMatch(/bound of 5/);
  });

  it("fails a sampled claim with no fit, a bound under 1.5 times its fit, or a fit on its check sample", () => {
    expect(by("a.unfitted").verdict).toBe("fails");
    expect(by("a.unfitted").problems).toEqual([
      "no fit of its bound in this run",
    ]);
    // 2 is under 1.5 × 1.5.
    expect(by("a.overfitted").verdict).toBe("fails");
    expect(by("a.overfitted").problems[0]).toMatch(/at least 1.5 times/);
    expect(by("a.sameSample").verdict).toBe("fails");
  });

  it("fails a sampled claim whose fit was against another bound", () => {
    expect(by("a.fitRebound").problems).toContain(
      "fitted against a bound of 5, but the claim states 2",
    );
  });

  it("fails a sampled claim fitted by two tests", () => {
    expect(by("a.fitTwice").problems).toEqual([
      "fitted by 2 tests: fit once; fit again",
    ]);
  });

  it("fails a sampled claim checked on a sample other than the one it states", () => {
    expect(by("a.otherSample").verdict).toBe("fails");
    expect(by("a.otherSample").problems[0]).toMatch(
      /checked on seed 1 \(10 cases\), but the claim states seed 2/,
    );
  });

  it("holds an exact claim with no fit", () => {
    expect(by("b.exact").verdict).toBe("holds");
    expect(by("reference.exact").verdict).toBe("holds");
  });

  it("fails a claim whose check measured nothing", () => {
    expect(by("a.empty").verdict).toBe("fails");
    expect(by("a.empty").problems[0]).toMatch(/no measurement/);
  });

  it("counts only the mutants a passing test caught past the claim's bound", () => {
    expect(by("a.holds").mutants.map((m) => m.mutant)).toEqual([
      "a broken one",
    ]);
    expect(by("a.fails").mutants).toEqual([]);
  });

  it("counts the claims that hold by kind, sampled ones apart", () => {
    expect(summarize(results)).toBe(
      "15 claims: 3 hold, 11 fail, 1 have no evidence in this run. Of those that hold: 1 exact, 1 exact on the reference itself, 1 sampled at stated seeds. 1 of them are shown to catch at least one mutant.",
    );
  });

  it("writes the run, a summary row per claim and each claim's audit trail", () => {
    const text = renderMarkdown(results, INFO);
    expect(text).toContain(
      "# Evidence report evidence-20261205T000000Z-abcdef1",
    );
    expect(text).toContain(
      "- Commit: abcdef1234567890, no uncommitted changes",
    );
    expect(text).toContain(summarize(results));
    expect(text).toContain("### Exact properties of the code");
    expect(text).toContain("| b.exact | holds | 0 | 0 | 10 | 0 |");
    expect(text).toContain("### Sampled bounds");
    expect(text).toContain(
      "| a.holds | holds | 1.5 | 2 | 1 on seed 1 | seed 2 | 10 | 1 |",
    );
    expect(text).toContain(
      "- Fitted: largest 1 over 9 cases at seed 1, worst at the fit's worst case",
    );
    expect(text).toContain(
      "- Measured: 1.5 over 10 cases at seed 2; worst at the worst case",
    );
    expect(text).toContain(
      '- Test: test/evidence/fixture.test.ts, "holds" (passed)',
    );
    expect(text).toContain("- Mutants caught: a broken one (measured 9)");
    expect(text).toContain(
      "- Test: test/evidence/fixture.test.ts, which recorded nothing in this run",
    );
  });
});

describe("the evidence suite's claims", () => {
  it("are well formed: unique dotted ids, a bound of 0 for exactly the exact ones, a test in test/evidence", async () => {
    const { claims, problems } = await loadClaims();
    expect(problems).toEqual([]);
    expect(claims.size).toBeGreaterThan(0);
  });
});
