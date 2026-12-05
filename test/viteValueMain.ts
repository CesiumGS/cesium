// The VITE_ value guard's main-process layer (CS-1599), a global setup of
// every Vitest project (vite.config.ts): what the reporters write to
// `process.stdout` and `process.stderr` has each `VITE_` value redacted to
// its variable's name. It covers what reaches the main process before the
// worker layer (test/viteValueGuard.ts) can redact it, or without passing
// through it: a suite's error (a `beforeAll` that threw), an unhandled
// error or rejection, and a test's name. It fails no test; the worker layer
// does that. When the run ends, it names the variables it redacted.
//
// The values come from the environment and from each project's Vite
// config, which holds what Vite loaded from `.env.local`: in the main
// process those aren't in `process.env`. A value a worker only stubs with
// `vi.stubEnv` is the worker layer's alone.
//
// A terminal's live summary (an interactive run's list of running files
// and slow tests) writes through a handle Vitest takes before global setup
// runs, so a test name in it isn't redacted while the run goes; the final
// report is. Reporters that write files (json, junit, blob) aren't covered.
import type { TestProject } from "vitest/node";
import { ValueBook, wrapWrite } from "./viteValues.ts";

/** One per process: each project runs its global setup, and they share it. */
interface MainGuard {
  readonly book: ValueBook;
  readonly redacted: Set<string>;
  readonly restores: Array<() => void>;
  projects: number;
}

const KEY = Symbol.for("cesium.viteValueGuard.main");

export default function setup(project: TestProject): () => void {
  const host = globalThis as { [KEY]?: MainGuard };
  const guard =
    host[KEY] ??
    (host[KEY] = (() => {
      const book = new ValueBook();
      const redacted = new Set<string>();
      const found = (names: readonly string[]) => {
        names.forEach((name) => redacted.add(name));
      };
      return {
        book,
        redacted,
        restores: [process.stdout, process.stderr].map((stream) =>
          wrapWrite(stream, () => book.values, found),
        ),
        projects: 0,
      };
    })());
  guard.book.add(process.env);
  guard.book.add((project.vite.config.env ?? {}) as Record<string, unknown>);
  guard.projects += 1;
  return () => {
    guard.projects -= 1;
    if (guard.projects > 0) {
      return;
    }
    for (const restore of guard.restores.splice(0)) {
      restore();
    }
    delete host[KEY];
    if (guard.redacted.size > 0) {
      process.stderr.write(
        `The VITE_ value guard (test/viteValueMain.ts) redacted the value of ${[...guard.redacted].sort().join(", ")} from this run's output.\n`,
      );
    }
  };
}
