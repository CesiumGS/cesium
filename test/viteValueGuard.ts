// The VITE_ value guard's worker layer (CS-1599), a setup file of every
// Vitest project (vite.config.ts): a test whose output, failure message or
// snapshot contains the value of a `VITE_` variable fails, naming the
// variable and never the value. Tests use canary values, never the real
// ones (AGENTS.md, Testing cadence). The main-process layer,
// test/viteValueMain.ts, redacts what the reporters print.
//
// What this layer covers, in each test file:
// - Output: what the file writes to `console` (through the console's own
//   streams, so each call is formatted once, by the console) and to
//   `process.stdout` and `process.stderr`, as text or bytes, is redacted as
//   it is written, so the value never reaches a reporter.
// - A test's failure: its printed fields, its causes' and an
//   AggregateError's inner errors, are redacted before the reporter reads
//   them, and the test fails.
// - Snapshots: a serializer redacts a string that holds a value, so a
//   `.snap` file or an inline snapshot gets the name, and the test fails.
//   `toMatchFileSnapshot` of a raw string skips serializers, so its string
//   is redacted before it is compared or written.
// - The file, once its tests are done: output outside a test (while the
//   file is collected, in `beforeAll` and `afterAll`), a suite's error (a
//   `beforeAll` that threw) and a test or suite name that holds a value
//   fail the file. A suite's error and a name can reach the main process
//   first; the main-process layer redacts them as they are printed.
//
// The values are set aside when the file starts, when each test starts and
// ends, and when a test stubs one with `vi.stubEnv` or puts them back, not at
// each write. They only accumulate: a stub that was undone, or a variable a
// test deleted, stays redacted to the end of the file. A value a test
// assigns straight to `process.env` and prints in the same test, before it
// ends, isn't redacted as it is written: use `vi.stubEnv`.
//
// Gaps: a child process started with inherited stdio writes past this
// layer and fails no test (when the worker's output is piped to the main
// process, the main-process layer redacts it there); a value split across
// two writes is in neither, in either layer; and a form other than the
// value itself, URL-encoded, base64 or base64url (valueForms), is found
// only whole, not inside a longer encoding. A non-secret `VITE_` value of
// 16 characters or more fails a test that prints it: give such a test a
// short value with `vi.stubEnv`. Reporters that write files (json, junit,
// blob) write what this layer left, so a test name or a suite's error that
// holds a value reaches their files.
import { afterAll, afterEach, beforeEach, chai, expect, vi } from "vitest";
import {
  note,
  resetLeaked,
  setAsideOutside,
  takeLeaked,
  takeOutside,
} from "./viteValueLeaks.ts";
import {
  leakVerdict,
  namesIn,
  redact,
  scrubErrors,
  scrubTasks,
  type TaskLike,
  ValueBook,
  type ViteValue,
  wrapWrite,
} from "./viteValues.ts";

/** This file's values, read again by `refresh`; they only accumulate. */
const book = new ValueBook();
const refresh = () => {
  book.add(process.env);
};
const values = () => book.values;
refresh();
resetLeaked();

const restores: Array<() => void> = [];

/** Wraps what the file writes so a value never leaves it. */
function install(): void {
  const streams: Array<{ write: unknown }> = [process.stdout, process.stderr];
  // Vitest's console writes to streams of its own, which it sends to the
  // main process; without them (`disableConsoleIntercept`), it writes to
  // the process's streams, wrapped above.
  const own = console as unknown as { _stdout?: unknown; _stderr?: unknown };
  for (const stream of [own._stdout, own._stderr]) {
    if (
      typeof stream === "object" &&
      stream !== null &&
      typeof (stream as { write?: unknown }).write === "function" &&
      !streams.includes(stream as { write: unknown })
    ) {
      streams.push(stream as { write: unknown });
    }
  }
  for (const stream of streams) {
    restores.push(wrapWrite(stream, values, note));
  }
}

/** Reads again after `vi` changes the environment. */
function watchStubs(): void {
  for (const method of ["stubEnv", "unstubAllEnvs"] as const) {
    const original = vi[method] as (...args: unknown[]) => typeof vi;
    (vi as unknown as Record<string, unknown>)[method] = function (
      this: unknown,
      ...args: unknown[]
    ) {
      const result = original.apply(this, args);
      refresh();
      return result;
    };
    restores.push(() => {
      (vi as unknown as Record<string, unknown>)[method] = original;
    });
  }
}

/**
 * What the snapshot hooks read: the current file's values. The hooks go in
 * once per `expect`, which the `unit` project's files share, and each file
 * points them at its own values.
 */
interface SnapshotHooks {
  values: () => readonly ViteValue[];
}

const HOOKS = Symbol.for("cesium.viteValueGuard.snapshots");

function snapshotHooks(): SnapshotHooks {
  const proto = chai.Assertion.prototype as unknown as Record<
    PropertyKey,
    unknown
  >;
  const existing = proto[HOOKS] as SnapshotHooks | undefined;
  if (existing) {
    return existing;
  }
  const hooks: SnapshotHooks = { values };
  Object.defineProperty(proto, HOOKS, { value: hooks });
  expect.addSnapshotSerializer({
    test: (value: unknown) =>
      typeof value === "string" && namesIn(value, hooks.values()).length > 0,
    serialize: (value, config, indentation, depth, refs, printer) => {
      const { text, names } = redact(value as string, hooks.values());
      note(names);
      return printer(text, config, indentation, depth, refs);
    },
  });
  const original = proto.toMatchFileSnapshot as (
    this: object,
    ...args: unknown[]
  ) => unknown;
  proto.toMatchFileSnapshot = function (this: object, ...args: unknown[]) {
    const received: unknown = chai.util.flag(this, "object");
    if (typeof received === "string") {
      const { text, names } = redact(received, hooks.values());
      if (names.length > 0) {
        note(names);
        chai.util.flag(this, "object", text);
      }
    }
    return original.apply(this, args);
  };
  return hooks;
}

install();
watchStubs();
snapshotHooks().values = values;

beforeEach(() => {
  refresh();
  setAsideOutside();
});

afterEach(({ task }) => {
  refresh();
  note(scrubErrors(task.result?.errors, values()));
  const verdict = leakVerdict(takeLeaked());
  if (verdict !== undefined) {
    throw new Error(verdict);
  }
});

// Registered first, so with Vitest's default stacked hooks it runs after
// the file's own `afterAll`s. Vitest reads the first parameter as fixtures,
// which must be a pattern.
// eslint-disable-next-line no-empty-pattern
afterAll(({}, file) => {
  refresh();
  const names = [
    ...takeOutside(),
    ...scrubTasks(file as unknown as TaskLike, values()),
  ];
  for (const restore of restores.splice(0).reverse()) {
    restore();
  }
  const verdict = leakVerdict(
    names,
    "This file's output outside its tests, a suite's error or a test's name",
  );
  if (verdict !== undefined) {
    throw new Error(verdict);
  }
});
