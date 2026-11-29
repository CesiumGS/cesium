// The outbox (CS-734): what this device wrote to its store and hasn't
// uploaded. With no remote configured nothing uploads, and the list only
// grows; CS-735's `dyno storage sync` (B3) empties it. One JSON line per
// object, appended, so two writers at once (a run and the dev server) never
// lose each other's lines.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { outboxFile } from "./paths.mjs";

/** Adds objects (their names in the store: `runs/<device>/<id>.json`, …). */
export function addToOutbox(store, names, at = new Date()) {
  if (!names.length) {
    return;
  }
  mkdirSync(store, { recursive: true });
  appendFileSync(
    outboxFile(store),
    names
      .map((name) => `${JSON.stringify({ name, at: at.toISOString() })}\n`)
      .join(""),
  );
}

/** The objects waiting, each once, in the order they were written. */
export function readOutbox(store) {
  const file = outboxFile(store);
  if (!existsSync(file)) {
    return [];
  }
  const seen = new Set();
  for (const line of readFileSync(file, "utf8").split("\n")) {
    try {
      const { name } = JSON.parse(line);
      if (typeof name === "string") {
        seen.add(name);
      }
    } catch {
      // A torn last line (a crash mid-write) is skipped.
    }
  }
  return [...seen];
}
