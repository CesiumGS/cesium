// Judgments as events (CS-734; docs/design/benchmark-devices-and-sharing.md,
// section 2, "Writing and reading without conflicts"). Triage, annotations,
// labels, pins and image approvals used to be files rewritten in place. Now
// each change is one event file from the device that made it, written once
// and never rewritten:
//
//   <store>/events/<device id>/<stamp>-<kind>-<random>.json
//   { "format": 1, "kind", "subject", "at", "device", "value" }
//
// `subject` is what the judgment is about (an alert's ID, a run's ID, a
// check's `<run>#<key>`); a `value` of null clears it (an unpin). The state
// is the fold of every device's events: per kind and subject, the newer
// event wins and the older ones are its history. Ties in time fall to the
// device ID, then the file name, so every device folds alike.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { stampOf } from "../identity.mjs";
import { writeDurable } from "./durable.mjs";
import { addToOutbox } from "./outbox.mjs";
import { deviceEventsDirectory, storeDevices } from "./paths.mjs";

export const EVENT_KINDS = [
  "triage",
  "annotation",
  "label",
  "pin",
  "approval",
  // A pruned result's record (retention.mjs). A reader that doesn't know the
  // kind skips the event, as for any other it doesn't know.
  "pruned",
];
const FORMAT = 1;
/** The most an event's subject may hold, characters. */
const MAX_SUBJECT = 512;

/** Writes one event; returns it with its file name. */
export function writeEvent(store, device, { kind, subject, value, at = new Date() }) {
  if (!EVENT_KINDS.includes(kind)) {
    throw new Error(`not an event kind: ${String(kind).slice(0, 40)}`);
  }
  if (typeof subject !== "string" || !subject || subject.length > MAX_SUBJECT) {
    throw new Error("an event needs a subject");
  }
  const directory = deviceEventsDirectory(store, device);
  mkdirSync(directory, { recursive: true });
  const file = `${stampOf(at)}-${kind}-${randomBytes(6).toString("hex")}.json`;
  const event = {
    format: FORMAT,
    kind,
    subject,
    at: at.toISOString(),
    device,
    value: value ?? null,
  };
  // The outbox line first, then the event, written whole and flushed: a
  // crash between them leaves an outbox name with no file (a sync skips
  // it), never an event that would never sync. A torn write leaves only a
  // `.tmp` file, which readers skip.
  addToOutbox(store, [`events/${device}/${file}`], at);
  if (!writeDurable(join(directory, file), `${JSON.stringify(event)}\n`)) {
    throw new Error(`an event named ${file} is already there`);
  }
  return { ...event, file };
}

/**
 * Every device's events in a store (of one kind, if given). An event whose
 * body names another device than its folder, or that isn't readable, is
 * skipped: a device writes only its own folder.
 */
export function readEvents(store, kind) {
  const out = [];
  for (const device of storeDevices(store, "events")) {
    const directory = deviceEventsDirectory(store, device);
    for (const file of readdirSync(directory).sort()) {
      if (!file.endsWith(".json") || (kind && !file.includes(`-${kind}-`))) {
        continue;
      }
      let event;
      try {
        event = JSON.parse(readFileSync(join(directory, file), "utf8"));
      } catch {
        continue;
      }
      if (
        event?.format !== FORMAT ||
        event.device !== device ||
        !EVENT_KINDS.includes(event.kind) ||
        (kind && event.kind !== kind) ||
        typeof event.subject !== "string" ||
        Number.isNaN(Date.parse(event.at))
      ) {
        continue;
      }
      out.push({ ...event, file });
    }
  }
  return out;
}

const order = (a, b) =>
  Date.parse(a.at) - Date.parse(b.at) ||
  (a.device < b.device ? -1 : a.device > b.device ? 1 : 0) ||
  (a.file < b.file ? -1 : a.file > b.file ? 1 : 0);

/**
 * The state: Map `<kind>\u0000<subject>` → { kind, subject, value, at,
 * device, history }, where `history` holds the older events, newest first.
 * `earlier` are events from before the store (a legacy file's entries, in
 * the same shape), folded in as the oldest.
 */
export function foldEvents(events, earlier = []) {
  const state = new Map();
  for (const e of [...earlier, ...events].sort(order)) {
    const key = `${e.kind}\u0000${e.subject}`;
    const before = state.get(key);
    const entry = { value: e.value, at: e.at, device: e.device ?? null };
    state.set(key, {
      kind: e.kind,
      subject: e.subject,
      ...entry,
      history: before
        ? [
            { value: before.value, at: before.at, device: before.device },
            ...before.history,
          ]
        : [],
    });
  }
  return state;
}

/** The folded state of one kind: Map subject → state. */
export function foldKind(store, kind, earlier = []) {
  const out = new Map();
  for (const s of foldEvents(readEvents(store, kind), earlier).values()) {
    if (s.kind === kind) {
      out.set(s.subject, s);
    }
  }
  return out;
}

/** Whether a store has any event folder (a quick check for readers). */
export const hasEvents = (store) => existsSync(join(store, "events"));
