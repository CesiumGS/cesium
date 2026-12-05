// The evidence report (CS-597): each claim of test/registry/evidence/claims/
// joined with what its test measured in one Vitest run, so a person can
// audit which claim, which test and which run. scripts/evidenceReport.mjs
// runs the suite and writes the report; this module is the join and the
// text, pure, so test/evidence/report.test.ts checks them on fixtures.
import type { Basis, Claim } from "../registry/evidence/types.ts";
import {
  FIT_MARGIN,
  type Evidence,
  type FitRecord,
  type MutantRecord,
} from "./measure.ts";

/** The parts of Vitest's JSON report the join reads. */
export interface VitestJson {
  readonly testResults: readonly {
    /** The test file's absolute path. */
    readonly name: string;
    readonly assertionResults: readonly {
      readonly fullName: string;
      readonly status: string;
      readonly meta?: {
        readonly evidence?: Evidence;
        readonly fit?: FitRecord;
        readonly mutant?: MutantRecord;
      };
    }[];
  }[];
}

/** Which run the report is of. */
export interface RunInfo {
  readonly runId: string;
  readonly commit: string;
  /** Files changed against the commit when the run started, by path. */
  readonly uncommitted: readonly string[];
  /** ISO 8601, UTC. */
  readonly date: string;
  readonly node: string;
  readonly v8: string;
  readonly platform: string;
  readonly vitest: string;
}

export type Verdict = "holds" | "fails" | "no evidence";

export interface ClaimResult {
  readonly claim: Claim;
  readonly verdict: Verdict;
  readonly evidence?: Evidence;
  /** A sampled claim's fit: the largest error on its fit sample. */
  readonly fit?: FitRecord;
  /** The test that recorded it: file from the root, and its full name. */
  readonly test?: {
    readonly file: string;
    readonly name: string;
    readonly status: string;
  };
  /** Mutants a passing test showed the claim's check to catch. */
  readonly mutants: readonly MutantRecord[];
  readonly problems: readonly string[];
}

const relative = (root: string, file: string) =>
  file.startsWith(`${root}/`) ? file.slice(root.length + 1) : file;

/** Joins each claim with the run's evidence and mutants. */
export function joinRun(
  claims: ReadonlyMap<string, Claim>,
  run: VitestJson,
  root: string,
): ClaimResult[] {
  const records = run.testResults.flatMap((file) =>
    file.assertionResults.map((a) => ({
      file: relative(root, file.name),
      name: a.fullName,
      status: a.status,
      evidence: a.meta?.evidence,
      fit: a.meta?.fit,
      mutant: a.meta?.mutant,
    })),
  );
  return [...claims.values()].map((claim) => {
    const problems: string[] = [];
    const found = records.filter((r) => r.evidence?.claim === claim.id);
    if (found.length > 1) {
      problems.push(
        `recorded by ${found.length} tests: ${found.map((r) => r.name).join("; ")}`,
      );
    }
    const record = found[0];
    // A mutant counts as caught only when its test passed and it measured
    // past this claim's own bound.
    const mutants = records
      .filter(
        (r) =>
          r.mutant?.claim === claim.id &&
          r.status === "passed" &&
          r.mutant.bound === claim.bound &&
          r.mutant.measured > claim.bound,
      )
      .map((r) => r.mutant!);
    // A sampled claim holds only with its fit in the same run: its bound at
    // least FIT_MARGIN times the fit sample's largest, measured on a sample
    // other than the one checked.
    const fitRecords = records.filter((r) => r.fit?.claim === claim.id);
    const fitRecord = fitRecords[0];
    const fit = fitRecord?.fit;
    const sample = claim.sample;
    if (sample) {
      if (fitRecords.length > 1) {
        problems.push(
          `fitted by ${fitRecords.length} tests: ${fitRecords.map((r) => r.name).join("; ")}`,
        );
      }
      if (!fitRecord || !fit) {
        problems.push("no fit of its bound in this run");
      } else if (fit.bound !== claim.bound) {
        problems.push(
          `fitted against a bound of ${fit.bound}, but the claim states ${claim.bound}`,
        );
      }
      if (
        fitRecord &&
        fit &&
        (fitRecord.status !== "passed" ||
          fit.sample !== sample.fit ||
          // NaN, from a fit with no cases, reaches the JSON as null.
          !Number.isFinite(fit.measured) ||
          !(fit.cases > 0) ||
          !(claim.bound >= FIT_MARGIN * fit.measured))
      ) {
        problems.push(
          `its fit on ${fit.sample} measured ${String(fit.measured)}, and its bound of ${claim.bound} must be at least ${FIT_MARGIN} times that, fitted on ${sample.fit}`,
        );
      }
    }
    if (!record) {
      return { claim, verdict: "no evidence", fit, mutants, problems };
    }
    if (record.file !== claim.test) {
      problems.push(
        `recorded by ${record.file}, but the claim names ${claim.test}`,
      );
    }
    const evidence = record.evidence!;
    if (evidence.bound !== claim.bound) {
      problems.push(
        `measured against a bound of ${evidence.bound}, but the claim states ${claim.bound}`,
      );
    }
    // A check with no cases measures NaN, which JSON writes as null, and
    // null ≤ bound is true in JavaScript: so a measurement must be a finite
    // number over at least one case.
    if (!Number.isFinite(evidence.measured) || !(evidence.cases > 0)) {
      problems.push(
        `measured ${String(evidence.measured)} over ${evidence.cases} cases, which is no measurement`,
      );
    }
    if (
      sample &&
      (evidence.sample !== sample.check || evidence.cases !== sample.cases)
    ) {
      problems.push(
        `checked on ${evidence.sample ?? "an unnamed sample"} (${evidence.cases} cases), but the claim states ${sample.check} (${sample.cases} cases)`,
      );
    }
    const holds =
      record.status === "passed" &&
      evidence.measured <= claim.bound &&
      problems.length === 0;
    return {
      claim,
      verdict: holds ? "holds" : "fails",
      evidence,
      fit,
      test: { file: record.file, name: record.name, status: record.status },
      mutants,
      problems,
    };
  });
}

/** A number for the table: up to four significant digits. */
function figure(x: number | null | undefined): string {
  if (typeof x !== "number" || !Number.isFinite(x)) {
    return "–";
  }
  return Number.isInteger(x) ? String(x) : String(Number(x.toPrecision(4)));
}

/** Escapes a table cell. */
const cell = (text: string) =>
  text.replaceAll("|", "\\|").replaceAll("\n", " ");

/** The kinds a summary counts separately. */
const KINDS: readonly {
  readonly label: string;
  readonly heading: string;
  readonly is: (c: Claim) => boolean;
}[] = [
  {
    label: "exact",
    heading: "Exact properties of the code",
    is: (c) => c.basis === "exact" && !c.id.startsWith("reference."),
  },
  {
    label: "exact on the reference itself",
    heading: "Checks of the suite's own reference",
    is: (c) => c.basis === "exact" && c.id.startsWith("reference."),
  },
  ...(["proved", "derived"] as const).map((basis: Basis) => ({
    label: basis,
    heading: `${basis[0]!.toUpperCase()}${basis.slice(1)} bounds`,
    is: (c: Claim) => c.basis === basis,
  })),
  {
    label: "sampled at stated seeds",
    heading:
      "Sampled bounds (each fitted on one sample and checked on another, disjoint one: evidence at those inputs, not a proof)",
    is: (c) => c.basis === "sampled",
  },
];

/**
 * The summary's sentence: the verdicts, then the claims that hold by kind,
 * so sampled bounds are never counted in with exact or proved ones.
 */
export function summarize(results: readonly ClaimResult[]): string {
  const count = (v: Verdict) => results.filter((r) => r.verdict === v).length;
  const holding = results.filter((r) => r.verdict === "holds");
  const kinds = KINDS.map(
    (k) => [k.label, holding.filter((r) => k.is(r.claim)).length] as const,
  )
    .filter(([, n]) => n > 0)
    .map(([label, n]) => `${n} ${label}`);
  const withMutants = results.filter((r) => r.mutants.length > 0).length;
  return `${results.length} claims: ${count("holds")} hold, ${count("fails")} fail, ${count("no evidence")} have no evidence in this run. Of those that hold: ${kinds.length > 0 ? kinds.join(", ") : "none"}. ${withMutants} of them are shown to catch at least one mutant.`;
}

/** The report as Markdown. */
export function renderMarkdown(
  results: readonly ClaimResult[],
  run: RunInfo,
): string {
  const lines: string[] = [
    `# Evidence report ${run.runId}`,
    "",
    "Each claim below states an accuracy or a property of Cesium 2.0's code, with the test that measures it and what that test measured in this run. A sampled bound was fitted on one sample (at least 1.5 times the largest error there) and is checked here on another, disjoint one: it is evidence at those inputs, not a proof for every input, and its statement says where it was checked. To audit one, read its test and rerun the report at the same commit: `node scripts/evidenceReport.mjs`.",
    "",
    "## The run",
    "",
    `- Commit: ${run.commit}${run.uncommitted.length > 0 ? `, with ${run.uncommitted.length} uncommitted file${run.uncommitted.length === 1 ? "" : "s"}: ${run.uncommitted.join(", ")}` : ", no uncommitted changes"}`,
    `- Date: ${run.date}`,
    `- Node ${run.node} (V8 ${run.v8}), ${run.platform}, Vitest ${run.vitest}`,
    "",
    "## Summary",
    "",
    summarize(results),
  ];
  for (const kind of KINDS) {
    const rows = results.filter((r) => kind.is(r.claim));
    if (rows.length === 0) {
      continue;
    }
    const sampled = kind.label.startsWith("sampled");
    lines.push(
      "",
      `### ${kind.heading}`,
      "",
      sampled
        ? "| Claim | Verdict | Measured | Bound | Fitted | Checked on | Cases | Mutants caught |"
        : "| Claim | Verdict | Measured | Bound | Cases | Mutants caught |",
      sampled
        ? "| --- | --- | --- | --- | --- | --- | --- | --- |"
        : "| --- | --- | --- | --- | --- | --- |",
      ...rows.map((r) =>
        sampled
          ? `| ${r.claim.id} | ${r.verdict} | ${figure(r.evidence?.measured)} | ${figure(r.claim.bound)} | ${figure(r.fit?.measured)} on ${r.claim.sample?.fit ?? "–"} | ${r.claim.sample?.check ?? "–"} | ${r.evidence?.cases ?? "–"} | ${r.mutants.length} |`
          : `| ${r.claim.id} | ${r.verdict} | ${figure(r.evidence?.measured)} | ${figure(r.claim.bound)} | ${r.evidence?.cases ?? "–"} | ${r.mutants.length} |`,
      ),
    );
  }
  lines.push("", "## Claims");
  for (const r of results) {
    const c = r.claim;
    lines.push(
      "",
      `### ${c.id}: ${r.verdict}`,
      "",
      cell(c.statement),
      "",
      `- Subject: ${cell(c.subject)}`,
      `- Bound: ${figure(c.bound)}, in ${cell(c.unit)}`,
      ...(c.sample
        ? [
            `- Fitted: ${r.fit ? `largest ${figure(r.fit.measured)} over ${r.fit.cases} cases at ${cell(c.sample.fit)}, worst at ${cell(r.fit.worst)}` : `nothing in this run (to be fitted on ${cell(c.sample.fit)})`}`,
          ]
        : []),
      `- Measured: ${r.evidence ? `${figure(r.evidence.measured)} over ${r.evidence.cases} cases${r.evidence.sample ? ` at ${cell(r.evidence.sample)}` : ""}; worst at ${cell(r.evidence.worst)}` : "nothing in this run"}`,
      `- Domain: ${cell(c.domain)}`,
      `- Reference: ${cell(c.reference)}`,
      `- Basis: ${c.basis}. ${cell(c.basisNote)}`,
      `- Limits: ${cell(c.limits)}`,
      `- Test: ${r.test ? `${r.test.file}, "${cell(r.test.name)}" (${r.test.status})` : `${c.test}, which recorded nothing in this run`}`,
      `- Mutants caught: ${r.mutants.length === 0 ? "none yet" : r.mutants.map((m) => `${cell(m.mutant)} (measured ${figure(m.measured)})`).join("; ")}`,
      `- Added by: ${c.item}`,
    );
    for (const problem of r.problems) {
      lines.push(`- Problem: ${cell(problem)}`);
    }
  }
  return `${lines.join("\n")}\n`;
}
