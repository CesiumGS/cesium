// How long results are kept, what is pruned and when, and the record a
// pruned result leaves (CS-1748; docs/design/benchmark-devices-and-sharing.md,
// section 8).
//
// The rule is data, in the store's settings, never code: the file
// `<state>/retention.json`, next to the default label (classification.json).
//
//   { "format": 1, "keep_days": 365, "keep": ["pinned", "cited"] }
//
//   keep_days  null (the default): results are kept without a time limit.
//              A whole number: a result older than that many days may be
//              pruned, unless `keep` protects it.
//   keep       the reasons that always keep a result, however old:
//              `pinned` (dyno pin) and `cited` (a study cites or attaches
//              it, on any local branch). Both by default: a study's
//              evidence and a pinned result never go.
//
// Nothing here prunes. Retention is stated and a prune is planned
// (`planRetention`); deleting is a command someone runs (CS-736's
// `dyno storage prune`, which the owner turns on). A prune writes a `pruned`
// event (events.mjs) for each result it removes, so the result never
// vanishes silently: `dyno result show` on a pruned result says it was
// pruned, when and why. The event folder syncs like every other judgment, so
// every device sees it.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { planPrune } from "../studies.mjs";
import { foldKind, writeEvent } from "./events.mjs";
import { thisDevice } from "./judgments.mjs";
import { stateDirectory, storeOf } from "./paths.mjs";

/** A retention file or a prune record that can't be used. */
export class RetentionError extends Error {}

/** The reasons that keep a result, in the order a statement names them. */
export const KEEP_REASONS = ["pinned", "cited"];

/** What the store does when no file says otherwise: keep everything. */
export const BUILT_IN_RETENTION = Object.freeze({
  keep_days: null,
  keep: Object.freeze([...KEEP_REASONS]),
});

/** The most days a result may be kept for by a number (a hundred years). */
const MAX_DAYS = 36500;
const DAY_MS = 86400000;
/** The most characters a prune's reason may hold. */
const MAX_REASON = 200;

/**
 * The store's retention rule: `<state>/retention.json` when it exists (a
 * malformed one is an error, never a quiet fall back to something that
 * prunes more), else the built-in rule. `source` says which.
 */
export function retentionPolicy(env = process.env) {
  const file = join(stateDirectory(env), "retention.json");
  if (!existsSync(file)) {
    return {
      keep_days: BUILT_IN_RETENTION.keep_days,
      keep: [...BUILT_IN_RETENTION.keep],
      source: "default",
    };
  }
  let body;
  try {
    body = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new RetentionError("the retention file is not valid JSON");
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new RetentionError("the retention file is not an object");
  }
  const days = body.keep_days === undefined ? null : body.keep_days;
  if (
    days !== null &&
    !(Number.isInteger(days) && days >= 1 && days <= MAX_DAYS)
  ) {
    throw new RetentionError(
      `the retention file: keep_days is null or a whole number from 1 to ${MAX_DAYS}`,
    );
  }
  const keep = body.keep === undefined ? [...BUILT_IN_RETENTION.keep] : body.keep;
  if (
    !Array.isArray(keep) ||
    keep.some((k) => !KEEP_REASONS.includes(k)) ||
    new Set(keep).size !== keep.length
  ) {
    throw new RetentionError(
      `the retention file: keep lists each of ${KEEP_REASONS.join(", ")} at most once`,
    );
  }
  return {
    keep_days: days,
    keep: KEEP_REASONS.filter((k) => keep.includes(k)),
    source: "file",
  };
}

const KEEP_WORDS = {
  pinned: "pinned results",
  cited: "results a study cites",
};

/** The rule in words, for `result show`, `capabilities` and the skill. */
export function retentionStatement(policy) {
  const kept =
    policy.keep_days === null
      ? "Results are kept without a time limit."
      : `Results older than ${policy.keep_days} days may be pruned.`;
  const always = policy.keep.length
    ? ` ${policy.keep
        .map((k) => KEEP_WORDS[k])
        .join(" and ")
        .replace(/^./, (c) => c.toUpperCase())} are always kept.`
    : "";
  return `${kept}${always} Nothing prunes by itself: a prune is a command someone runs, and each pruned result leaves a record that \`dyno result show\` reports with its date.`;
}

/** The rule as `--json` data: the policy, its source and the statement. */
export function describeRetention(policy) {
  return {
    keep_days: policy.keep_days,
    keep: policy.keep,
    source: policy.source,
    automatic: false,
    statement: retentionStatement(policy),
  };
}

/**
 * What a prune would do under the rule: of `results` ({ id, date }), the ones
 * old enough to prune and not protected. Pure: the caller supplies the
 * study citations (studies.mjs's studyRuns) and the pins, and `now`.
 * Returns { prune, kept: [{ id, reason }] }; a result inside its time is
 * not listed.
 */
export function planRetention({
  results,
  policy,
  now = new Date(),
  cited = new Map(),
  pinned = new Set(),
}) {
  if (policy.keep_days === null) {
    return { prune: [], kept: [] };
  }
  const cutoff = now.getTime() - policy.keep_days * DAY_MS;
  const old = results
    .filter((r) => Date.parse(r.date) < cutoff)
    .map((r) => r.id);
  return planPrune(old, { cited, pinned, keep: policy.keep });
}

/**
 * Records that a result was pruned: one event from this device, kept in the
 * store and synced like a pin. Written when the prune deletes the result,
 * never before. Refused on a device that isn't enrolled (it has no folder
 * to write the event in).
 */
export function recordPruned({
  results,
  id,
  reason,
  at = new Date(),
  env = process.env,
}) {
  const text = typeof reason === "string" ? reason.trim() : "";
  if (!text || text.length > MAX_REASON) {
    throw new RetentionError(
      `a pruned result's reason: some text, at most ${MAX_REASON} characters`,
    );
  }
  const device = thisDevice(env);
  if (!device) {
    throw new RetentionError(
      "this machine isn't enrolled (dyno device enroll): a prune leaves its record in the store",
    );
  }
  return writeEvent(storeOf(results), device, {
    kind: "pruned",
    subject: id,
    value: { reason: text },
    at,
  });
}

/**
 * The record a pruned result left: { pruned_at, reason, device }, or null
 * when the store holds none.
 */
export function prunedRecord({ results, id }) {
  const entry = foldKind(storeOf(results), "pruned").get(id);
  if (!entry || entry.value === null) {
    return null;
  }
  return {
    pruned_at: entry.at,
    reason:
      typeof entry.value?.reason === "string" ? entry.value.reason : null,
    device: entry.device,
  };
}
