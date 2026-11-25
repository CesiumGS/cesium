// The Lab suites that gate a change (CS-575, CS-581). A change under a gate's
// paths runs its suite wherever `dyno lab --changed` runs, and a failing case
// makes `dyno lab` exit 1. The failure names the case, the bound and by how
// much, so a tolerance tuned on one GPU can be revisited with data from
// another instead of being loosened blind.
import { areasFor } from "./areas.mjs";

/**
 * The gates, in the shape of the catalog's areas (see areas.mjs): `id` is the
 * Lab suite, `paths` the source it guards (`dir/**` matches below dir).
 */
export const LAB_GATES = [
  // CS-51: the emitted WGSL against the float64 evaluator, 60 GPU readbacks.
  { id: "irWgsl", paths: ["packages/core/src/ir/**"] },
];

/** The gated suites `files` (repository-relative) call for, in gate order. */
export function gatedSuites(files, gates = LAB_GATES) {
  const hit = areasFor({ areas: gates }, files);
  return gates.map((g) => g.id).filter((id) => hit.has(id));
}

/**
 * The suites `dyno lab --changed` runs: the ones named, then the gated ones
 * the changed files call for (none repeated). Empty when neither applies.
 */
export function suitesToRun(named, files, gates = LAB_GATES) {
  return [...new Set([...named, ...gatedSuites(files, gates)])];
}

const BOUNDS = ["position", "center", "inputs", "jacobian", "drawn"];

/** A ratio read from a row; a missing or NaN one counts as infinitely bad. */
const ratioOf = (value) =>
  typeof value === "number" && !Number.isNaN(value) ? value : Infinity;

const num = (n) => (Number.isFinite(n) ? Number(n.toPrecision(4)) : String(n));

const at = (worst) =>
  worst
    ? ` at row ${worst.row}, lane ${worst.lane}: GPU ${num(worst.gpu)}, float64 ${num(worst.cpu)}`
    : "";

/** Why one failing row failed: which bound, by how much, where. */
function why(row) {
  if (row.compileMessages?.length) {
    return `did not compile: ${row.compileMessages[0]}`;
  }
  if (!row.compared) {
    return "compared no values";
  }
  if (row.tolerance) {
    const { abs, rel } = row.tolerance;
    return `worst error ratio ${num(ratioOf(row.worstRatio))} of its tolerance (abs ${num(abs)}, rel ${num(rel)})${at(row.worst)}; largest error abs ${num(row.maxAbs)}, rel ${num(row.maxRel)}`;
  }
  const bounds = BOUNDS.map((name) => [name, row[name]]).filter(
    ([, b]) => b && typeof b === "object",
  );
  if (bounds.length) {
    const [name, b] = bounds.reduce((a, c) =>
      ratioOf(c[1].worstRatio) > ratioOf(a[1].worstRatio) ? c : a,
    );
    const { abs, rel } = b.bound ?? {};
    return `${name} worst error ratio ${num(ratioOf(b.worstRatio))} of its bound (abs ${num(abs)}, rel ${num(rel)})${at(b.worst)}; largest error abs ${num(b.maxAbs)}`;
  }
  return `worst error ratio ${num(ratioOf(row.worstRatio))}`;
}

/**
 * One gated suite's rows, read: how many cases, which failed and why, and the
 * worst error ratio of the run with the case it came from. A suite that
 * returns no rows fails (nothing was checked).
 */
export function gateReport(suite, rows) {
  const list = Array.isArray(rows) ? rows : [];
  const failed = list
    .filter((r) => r?.pass !== true)
    .map((r) => ({ name: String(r?.name), why: why(r ?? {}) }));
  let worstRatio = 0;
  let worstCase = null;
  for (const r of list) {
    const ratio = ratioOf(r?.worstRatio);
    if (ratio > worstRatio || worstCase === null) {
      worstRatio = ratio;
      worstCase = String(r?.name);
    }
  }
  if (list.length === 0) {
    failed.push({ name: suite, why: "returned no cases, so nothing was checked" });
  }
  return { suite, cases: list.length, failed, worstRatio, worstCase };
}

/**
 * What a Lab run's results say about the gated suites it ran: a report per
 * suite, the lines to print, and the exit code (1 when any case failed).
 * `adapter` is recorded in the lines, since a tolerance is a GPU's.
 */
export function gateOutcome(results, adapter, gates = LAB_GATES) {
  const reports = [];
  const lines = [];
  for (const { id } of gates) {
    if (!Object.hasOwn(results, id)) {
      continue;
    }
    const report = gateReport(id, results[id]);
    reports.push(report);
    const gpu = adapter
      ? ` on ${[adapter.vendor, adapter.architecture, adapter.description].filter(Boolean).join(" ")}`
      : "";
    lines.push(
      `${id}: ${report.cases - report.failed.length} of ${report.cases} cases pass${gpu}; worst error ratio ${num(report.worstRatio)}${report.worstCase ? ` (${report.worstCase})` : ""}`,
    );
    for (const f of report.failed) {
      lines.push(`  FAIL ${id} ${f.name}: ${f.why}`);
    }
  }
  const failed = reports.some((r) => r.failed.length > 0);
  return { exitCode: failed ? 1 : 0, lines, gates: reports };
}
