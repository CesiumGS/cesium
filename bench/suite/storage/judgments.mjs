// The judgments Dyno keeps, read as the fold of the legacy file and the
// store's events (events.mjs), and written as events (CS-734):
//
//   triage      an alert's status, owner and note      subject: the alert's ID
//   approval    an image check's review                subject: <run>#<check key>
//   pin         a run kept by the clean-up             subject: the run's ID
//   annotation  a dated note on the trend charts       subject: a random ID
//   label       a run's classification (CS-737's)      subject: the run's ID
//
// A machine that isn't enrolled has no device ID to write events under: it
// keeps writing the legacy files, as before. The legacy files are read as
// the oldest entries and never rewritten once the device is enrolled.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { deviceDirectory, readDevice } from "../devices.mjs";
import { foldKind, writeEvent } from "./events.mjs";
import { isDeviceId, storeOf } from "./paths.mjs";

/** This machine's device ID, or undefined when it isn't enrolled. */
export function thisDevice(env = process.env) {
  const id = readDevice(deviceDirectory(env), env)?.id;
  return isDeviceId(id) ? id : undefined;
}

const readJson = (file, fallback) => {
  if (!existsSync(file)) {
    return fallback;
  }
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
};

const EPOCH = "1970-01-01T00:00:00.000Z";
const isoOr = (text, fallback = EPOCH) =>
  typeof text === "string" && !Number.isNaN(Date.parse(text))
    ? new Date(text).toISOString()
    : fallback;

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// ------------------------------------------------------------------ triage

/** The legacy triage file's entries as the oldest events. */
function legacyTriage(results) {
  const file = readJson(join(results, "triage.json"), {});
  if (!file || typeof file !== "object" || Array.isArray(file)) {
    return [];
  }
  return Object.entries(file).map(([subject, value]) => ({
    kind: "triage",
    subject,
    value,
    at: isoOr(value?.updated),
    device: null,
    file: "",
  }));
}

/** Triage with each alert's history: Map alert ID → state (events.mjs). */
export const triageState = (results) =>
  foldKind(storeOf(results), "triage", legacyTriage(results));

/** Triage as Dyno's views read it: { alert ID: entry }. */
export function readTriage(results) {
  const out = {};
  for (const [id, s] of triageState(results)) {
    if (s.value !== null) {
      out[id] = s.value;
    }
  }
  return out;
}

/**
 * The entries of a triage patch that apply: those that differ from the
 * current state and aren't older than it. A view posts only the alerts it
 * changed, and an alert it leaves out is never cleared. An entry whose
 * `updated` is before the state it would replace is a stale view's (a tab
 * loaded before another tab, the CLI or another device triaged that alert)
 * and is skipped, so an old tab that posts its whole object can't undo
 * newer triage either.
 */
export const triagePatch = (results, patch) => planTriage(results, patch).apply;

/**
 * triagePatch's plan: `apply`, the entries to write, and `skipped`, the IDs
 * of entries left out because the stored state is newer (sorted). An entry
 * with the stored one's value is neither: there is nothing to write, and
 * nothing was lost. An entry with the same timestamp as the stored state
 * but another value is applied, not skipped: only a strictly older one, or
 * one without a readable `updated`, is a stale view's.
 */
export function planTriage(results, patch) {
  const state = triageState(results);
  const apply = {};
  const skipped = [];
  for (const [id, entry] of Object.entries(patch ?? {})) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      continue;
    }
    const current = state.get(id);
    if (same(current?.value, entry)) {
      continue;
    }
    const posted = Date.parse(entry.updated);
    const stored = Date.parse(current?.value?.updated ?? current?.at);
    if (current && Number.isFinite(stored) && !(posted >= stored)) {
      skipped.push(id);
      continue;
    }
    apply[id] = entry;
  }
  return { apply, skipped: skipped.sort() };
}

/**
 * Saves triage from Dyno's views: `patch` is { alert ID: entry } for the
 * alerts the view changed. On an enrolled device, one event per entry that
 * applies (triagePatch); returns the events written. On a machine that
 * isn't enrolled, returns undefined, and the caller writes
 * `legacyTriageAfter(results, patch)` to the legacy file, as before.
 */
export function saveTriage(results, patch, env = process.env, at = new Date()) {
  const device = thisDevice(env);
  if (!device) {
    return undefined;
  }
  return Object.entries(triagePatch(results, patch)).map(([id, entry]) =>
    writeEvent(storeOf(results), device, {
      kind: "triage",
      subject: id,
      value: entry,
      at,
    }),
  );
}

/** The legacy triage file's object with a patch's applicable entries merged in. */
export function legacyTriageAfter(results, patch) {
  const file = readJson(join(results, "triage.json"), {});
  const base =
    file && typeof file === "object" && !Array.isArray(file) ? file : {};
  return { ...base, ...triagePatch(results, patch) };
}

/**
 * Handles a triage post from Dyno's views: `body` is `{ changes }` (or an
 * old view's whole object). Writes events on an enrolled device, else the
 * legacy file. Returns the response: 204 when every entry applied (or was
 * already there), or 200 with `{ skipped: [alert IDs] }` when some were
 * newer in the store, so the view says what wasn't saved instead of a
 * silent success.
 */
export function postTriage(results, body, env = process.env, at = new Date()) {
  const patch = triagePostPatch(body);
  const { skipped } = planTriage(results, patch);
  if (!saveTriage(results, patch, env, at)) {
    const merged = legacyTriageAfter(results, patch);
    mkdirSync(results, { recursive: true });
    writeFileSync(join(results, "triage.json"), JSON.stringify(merged, null, 1));
  }
  return skipped.length
    ? { status: 200, body: { skipped } }
    : { status: 204, body: undefined };
}

/** A triage post's patch: `{ changes: {…} }`, or an old view's whole object. */
export function triagePostPatch(body) {
  return body &&
    typeof body === "object" &&
    !Array.isArray(body) &&
    body.changes &&
    typeof body.changes === "object" &&
    !Array.isArray(body.changes)
    ? body.changes
    : body;
}

// --------------------------------------------------------------- approvals

/** The image reviews: Map `<run>#<key>` → state. */
export const reviewState = (results) => foldKind(storeOf(results), "approval");

/**
 * An image run's record with the reviews from events applied to its rows
 * (a review in the record itself, from before, stays unless an event is
 * newer). Returns a new record; the file isn't changed.
 */
export function withReviews(record, runName, reviews) {
  if (!record || !Array.isArray(record.checks)) {
    return record;
  }
  return {
    ...record,
    checks: record.checks.map((row) => {
      const s = reviews.get(`${runName}#${row.key}`);
      if (!s?.value) {
        return row;
      }
      return {
        ...row,
        review: s.value,
        ...(s.value.decision === "approve" ? { approved: true } : {}),
      };
    }),
  };
}

/** Records an image review as an event; undefined when not enrolled. */
export function saveReview(results, { run, key, review }, env = process.env, at = new Date()) {
  const device = thisDevice(env);
  if (!device) {
    return undefined;
  }
  return writeEvent(storeOf(results), device, {
    kind: "approval",
    subject: `${run}#${key}`,
    value: review,
    at,
  });
}

// -------------------------------------------------------------------- pins

/**
 * The pins as they stand: the legacy pins (Map run ID → when pinned) and
 * every device's pin events, folded by time. A legacy pin counts from when
 * it was made, so an older unpin event doesn't clear a newer pins.json pin
 * (one an older Dyno wrote), and a newer unpin event does clear an older
 * one. Returns Map run ID → when pinned.
 */
export function foldPins(results, legacy) {
  const earlier = [...legacy].map(([subject, pinned]) => ({
    kind: "pin",
    subject,
    value: { pinned },
    at: isoOr(pinned),
    device: null,
    file: "",
  }));
  const pins = new Map();
  for (const [id, s] of foldKind(storeOf(results), "pin", earlier)) {
    if (s.value !== null) {
      pins.set(id, s.value.pinned ?? s.at);
    }
  }
  return pins;
}

/** Pins or unpins a run as an event; undefined when not enrolled. */
export function savePin(results, id, pinned, env = process.env, at = new Date()) {
  const device = thisDevice(env);
  if (!device) {
    return undefined;
  }
  return writeEvent(storeOf(results), device, {
    kind: "pin",
    subject: id,
    value: pinned ? { pinned } : null,
    at,
  });
}

// ------------------------------------------------------------- annotations

/** The annotations: the legacy file's and the events', oldest first. */
export function readAnnotations(results) {
  const legacy = readJson(join(results, "annotations.json"), {}).annotations;
  const notes = [...(Array.isArray(legacy) ? legacy : [])];
  for (const s of foldKind(storeOf(results), "annotation").values()) {
    if (s.value) {
      notes.push(s.value);
    }
  }
  return notes.sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

/** Adds an annotation as an event; undefined when not enrolled. */
export function saveAnnotation(results, note, env = process.env, at = new Date()) {
  const device = thisDevice(env);
  if (!device) {
    return undefined;
  }
  return writeEvent(storeOf(results), device, {
    kind: "annotation",
    subject: randomBytes(8).toString("hex"),
    value: note,
    at,
  });
}

// ------------------------------------------------------------------ labels

/** The classification labels set after a run: Map run ID → state. */
export const labelState = (results) => foldKind(storeOf(results), "label");
