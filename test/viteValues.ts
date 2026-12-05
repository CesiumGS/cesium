// The parts of the VITE_ value guard (CS-1599) that its two layers share:
// which `VITE_` values the environment holds, in which forms, which of them
// a text or a write contains, and the same with them replaced by their
// names. The worker layer is test/viteValueGuard.ts, the main-process layer
// test/viteValueMain.ts. Vitest loads `.env.local` into the test run, so an
// assertion that prints a configuration, or a failure message that includes
// one, can put a real key into a run's output. Names only ever leave this
// module, never a value. Nothing here has an effect until it is called.

/**
 * A value shorter than this isn't taken for a secret: "1", "true" and a
 * placeholder would match by chance. The same floor as `keepEnvSecretsOut`
 * (scripts/vitePluginEnvSecrets.ts) uses for builds.
 */
export const MIN_SECRET_LENGTH = 16;

/** One `VITE_` variable: its name and its value, which never leaves the test process. */
export type ViteValue = readonly [name: string, value: string];

/** The `VITE_` variables in `env` whose values could be a secret. */
export function viteValues(
  env: Readonly<Record<string, unknown>>,
): ViteValue[] {
  const out: ViteValue[] = [];
  for (const name of Object.keys(env)) {
    if (!name.startsWith("VITE_")) {
      continue;
    }
    const raw = env[name];
    const value = typeof raw === "string" ? raw.trim() : "";
    if (value.length >= MIN_SECRET_LENGTH) {
      out.push([name, value]);
    }
  }
  return out;
}

/**
 * `value` as it could appear in text: as is, URL-encoded, and in base64
 * (with and without padding) and base64url. The same forms as `tokenForms`
 * (bench/suite/headlessToken.mjs), which the guard's test checks this
 * against; a copy, so that the setup files don't import Dyno's token code.
 */
export function valueForms(value: string): string[] {
  const base64 = Buffer.from(value, "utf8").toString("base64");
  return [
    ...new Set([
      value,
      encodeURIComponent(value),
      base64,
      base64.replace(/=+$/, ""),
      Buffer.from(value, "utf8").toString("base64url"),
    ]),
  ];
}

/**
 * The values a run has seen, in every form, each with its variable's name.
 * Add-only: once a value is in, it stays redacted, even after the stub that
 * set it is undone or the variable is deleted.
 */
export class ValueBook {
  readonly #names = new Map<string, string>();
  #values: ViteValue[] = [];

  /** Adds the `VITE_` values in `env`, and says whether any was new. */
  add(env: Readonly<Record<string, unknown>>): boolean {
    let added = false;
    for (const [name, value] of viteValues(env)) {
      for (const form of valueForms(value)) {
        if (!this.#names.has(form)) {
          this.#names.set(form, name);
          added = true;
        }
      }
    }
    if (added) {
      // Longest first, so a form inside a longer one doesn't cut it.
      this.#values = [...this.#names]
        .map(([form, name]): ViteValue => [name, form])
        .sort((a, b) => b[1].length - a[1].length);
    }
    return added;
  }

  /** Each form with its variable's name, longest first. */
  get values(): readonly ViteValue[] {
    return this.#values;
  }
}

/** The names of the variables whose values `text` contains. */
export function namesIn(text: string, values: readonly ViteValue[]): string[] {
  const names = new Set<string>();
  for (const [name, value] of values) {
    if (text.includes(value)) {
      names.add(name);
    }
  }
  return [...names];
}

const mark = (name: string) => `‹${name}›`;

/** `text` with each value replaced by `‹NAME›`, and the names it held. */
export function redact(
  text: string,
  values: readonly ViteValue[],
): { text: string; names: string[] } {
  const names = namesIn(text, values);
  if (names.length === 0) {
    return { text, names };
  }
  let out = text;
  for (const [name, value] of values) {
    if (out.includes(value)) {
      out = out.split(value).join(mark(name));
    }
  }
  return { text: out, names };
}

/** `bytes` with each value's UTF-8 bytes replaced by `‹NAME›`'s, and the names. */
export function redactBytes(
  bytes: Uint8Array,
  values: readonly ViteValue[],
): { bytes: Buffer; names: string[] } {
  let out = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const names = new Set<string>();
  for (const [name, value] of values) {
    const needle = Buffer.from(value, "utf8");
    let at = out.indexOf(needle);
    if (at < 0) {
      continue;
    }
    names.add(name);
    const replacement = Buffer.from(mark(name), "utf8");
    const parts: Buffer[] = [];
    let from = 0;
    while (at >= 0) {
      parts.push(out.subarray(from, at), replacement);
      from = at + needle.length;
      at = out.indexOf(needle, from);
    }
    parts.push(out.subarray(from));
    out = Buffer.concat(parts);
  }
  return { bytes: out, names: [...names] };
}

/** String encodings whose text is UTF-16 code units, as a JavaScript string's. */
const UTF16 = new Set(["ucs2", "ucs-2", "utf16le", "utf-16le"]);

/**
 * The arguments of a stream's `write(chunk, encoding?, callback?)` call
 * with the values redacted, and the names, or undefined when nothing
 * changes. A string with no encoding, or UTF-8, is redacted as text. One in
 * UTF-16 is redacted as text and written as its bytes. One in another
 * encoding (latin1, ascii, hex, base64) is decoded to the bytes it stands
 * for, which are redacted and written. Bytes are redacted as bytes. Other
 * chunks (an object-mode stream's) pass as they are.
 */
export function redactWrite(
  args: readonly unknown[],
  values: readonly ViteValue[],
): { args: unknown[]; names: string[] } | undefined {
  if (values.length === 0) {
    return undefined;
  }
  const [chunk, ...rest] = args;
  if (typeof chunk === "string") {
    const encoding =
      typeof rest[0] === "string" ? rest[0].toLowerCase() : undefined;
    if (encoding === undefined || encoding === "utf8" || encoding === "utf-8") {
      const { text, names } = redact(chunk, values);
      return names.length > 0 ? { args: [text, ...rest], names } : undefined;
    }
    if (UTF16.has(encoding)) {
      const { text, names } = redact(chunk, values);
      return names.length > 0
        ? { args: [Buffer.from(text, "utf16le"), ...rest.slice(1)], names }
        : undefined;
    }
    if (!Buffer.isEncoding(encoding)) {
      return undefined;
    }
    const { bytes, names } = redactBytes(Buffer.from(chunk, encoding), values);
    return names.length > 0
      ? { args: [bytes, ...rest.slice(1)], names }
      : undefined;
  }
  if (chunk instanceof Uint8Array) {
    const { bytes, names } = redactBytes(chunk, values);
    return names.length > 0 ? { args: [bytes, ...rest], names } : undefined;
  }
  return undefined;
}

type Write = (this: unknown, ...args: unknown[]) => boolean;

/**
 * Wraps `stream.write` so that what it writes has the values redacted, and
 * passes the names it found to `found`. Reads `values` at each write. The
 * function it returns puts the original back, if no one has wrapped it
 * since.
 */
export function wrapWrite(
  stream: { write: unknown },
  values: () => readonly ViteValue[],
  found: (names: readonly string[]) => void,
): () => void {
  const original = stream.write as Write;
  const wrapped: Write = function (this: unknown, ...args: unknown[]) {
    const out = redactWrite(args, values());
    if (out === undefined) {
      return original.apply(this, args);
    }
    found(out.names);
    return original.apply(this, out.args);
  };
  stream.write = wrapped;
  return () => {
    if (stream.write === wrapped) {
      stream.write = original;
    }
  };
}

/** The error fields a reporter prints. */
const FIELDS = [
  "message",
  "stack",
  "diff",
  "frame",
  "actual",
  "expected",
] as const;

/**
 * Replaces the values in the printed fields of each error, and of its
 * `cause`s and an AggregateError's `errors`, in place, and returns the names
 * they held. A reporter prints a test's error after the test's hooks have
 * run, so what this redacts is what it shows.
 */
export function scrubErrors(
  errors: readonly unknown[] | undefined,
  values: readonly ViteValue[],
  seen = new Set<unknown>(),
): string[] {
  const found = new Set<string>();
  if (values.length === 0) {
    return [];
  }
  for (const error of errors ?? []) {
    if (typeof error !== "object" || error === null || seen.has(error)) {
      continue;
    }
    seen.add(error);
    const record = error as Record<string, unknown>;
    for (const field of FIELDS) {
      const text = record[field];
      if (typeof text !== "string") {
        continue;
      }
      const { text: clean, names } = redact(text, values);
      if (names.length === 0) {
        continue;
      }
      names.forEach((name) => found.add(name));
      try {
        record[field] = clean;
      } catch {
        // A read-only field: nothing more to do than name the variable.
      }
    }
    const inner: unknown[] = [
      record.cause,
      ...(Array.isArray(record.errors) ? (record.errors as unknown[]) : []),
    ];
    for (const name of scrubErrors(inner, values, seen)) {
      found.add(name);
    }
  }
  return [...found];
}

/** A test or a suite, as far as `scrubTasks` reads it. */
export interface TaskLike {
  name: string;
  readonly tasks?: readonly TaskLike[];
  readonly result?: { readonly errors?: readonly unknown[] };
}

/**
 * Walks a file's tasks: redacts each name and each suite's or test's
 * errors in place, and returns the names of the variables they held. A
 * suite's error (a `beforeAll` that threw) and a test's name can reach the
 * main process before this runs, so this one reports them, and the main
 * process's layer (test/viteValueMain.ts) redacts them as they are printed.
 */
export function scrubTasks(
  task: TaskLike,
  values: readonly ViteValue[],
): string[] {
  const found = new Set<string>();
  const walk = (node: TaskLike) => {
    const { text, names } = redact(node.name, values);
    if (names.length > 0) {
      names.forEach((name) => found.add(name));
      try {
        node.name = text;
      } catch {
        // A read-only name: the variable is still named.
      }
    }
    for (const name of scrubErrors(node.result?.errors, values)) {
      found.add(name);
    }
    node.tasks?.forEach(walk);
  };
  walk(task);
  return [...found];
}

/**
 * The guard's verdict on the names leaked in `where`: the message it fails
 * with, or undefined when there are none. It names the variables and never
 * holds a value.
 */
export function leakVerdict(
  names: readonly string[],
  where = "A test's output or failure message",
): string | undefined {
  if (names.length === 0) {
    return undefined;
  }
  return (
    `${where} contained the value of ${[...new Set(names)].sort().join(", ")}. ` +
    "Tests use canary values, never the real ones (AGENTS.md, Testing cadence)."
  );
}
