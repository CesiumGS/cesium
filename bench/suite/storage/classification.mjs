// Classification labels on results (CS-737;
// docs/design/benchmark-devices-and-sharing.md, sections 2 and 8, D3).
//
// A run's record carries two plain strings:
//
//   classification  who may read the data, from an open set. The first three
//                   are `confidential` (the default), `internal` and
//                   `public`; any other word of the same form is accepted
//                   and kept, so a finer scheme can be mapped on later.
//   destination     where the result may go: `anywhere`, `synced-store` (a
//                   private store that syncs the owner's devices) or
//                   `this-machine` (the default: it stays where it was made).
//
// The default comes from `<state>/classification.json`
// ({ "classification", "destination" }) when that file exists, else it is
// `confidential` and `this-machine`. A run's own label never changes: a
// relabel is a `label` event (events.mjs) that the reading side folds over
// the run's own label and the default. Legacy runs have no label and read
// with the default.
//
// Dyno stores and shows the label. It enforces it in one place today:
// `result fetch` (commands/result.mjs) refuses to put a blob into a git
// working tree unless its label allows that (`mayEnterGitTree`). `mayGoTo`
// is the check a later sync asks before it moves a result.
import { foldKind, writeEvent } from "./events.mjs";
import { thisDevice } from "./judgments.mjs";
import { storeOf } from "./paths.mjs";
import {
  BUILT_IN_DEFAULT,
  ClassificationError,
  DESTINATIONS,
  WORD,
  parseDestination,
  parseLabel,
  storeDefault,
} from "./labels.mjs";

export * from "./labels.mjs";

/**
 * A run's label as read: its own fields, else the default (a legacy run);
 * then the newest relabel event over either. `source` says which.
 * Reads the run only through `fields` (a record or summary), never a file.
 */
export function labelOf({ results, id, fields = {}, env = process.env }) {
  const own =
    typeof fields.classification === "string" &&
    WORD.test(fields.classification);
  const base = own
    ? {
        classification: fields.classification,
        destination: DESTINATIONS.includes(fields.destination)
          ? fields.destination
          : BUILT_IN_DEFAULT.destination,
        source: "run",
      }
    : { ...storeDefault(env), source: "default" };
  const event = foldKind(storeOf(results), "label").get(id);
  const value = event?.value;
  if (value && WORD.test(String(value.classification))) {
    return {
      classification: value.classification,
      destination: DESTINATIONS.includes(value.destination)
        ? value.destination
        : base.destination,
      source: "relabel",
      at: event.at,
      ...(value.reason ? { reason: value.reason } : {}),
    };
  }
  return base;
}

/**
 * Relabels a run: one `label` event from this device. The run's files are
 * not touched. Without `destination`, the run's current one stays.
 */
export function relabelRun({
  results,
  id,
  fields,
  classification,
  destination,
  reason,
  env = process.env,
  at = new Date(),
}) {
  const device = thisDevice(env);
  if (!device) {
    throw new ClassificationError(
      "a relabel is an event from an enrolled device: run `dyno device enroll` first",
    );
  }
  const current = labelOf({ results, id, fields, env });
  const value = {
    classification:
      classification === undefined
        ? current.classification
        : parseLabel(classification),
    destination:
      destination === undefined
        ? current.destination
        : parseDestination(destination),
    ...(reason ? { reason: String(reason).slice(0, 300) } : {}),
  };
  const event = writeEvent(storeOf(results), device, {
    kind: "label",
    subject: id,
    value,
    at,
  });
  return { event, from: current, to: value };
}

