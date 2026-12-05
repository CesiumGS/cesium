// The VITE_ value guard (CS-1599, test/viteValueGuard.ts and
// test/viteValueMain.ts): canary tests with planted fake values, never a
// real one. A fake value is built here, so this file's text holds none of
// the guard's inputs either, and its snapshots are inline, so no `.snap`
// file is written.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { tokenForms } from "../bench/suite/headlessToken.mjs";
import setupMain from "./viteValueMain.ts";
import { takeLeaked } from "./viteValueLeaks.ts";
import {
  leakVerdict,
  MIN_SECRET_LENGTH,
  namesIn,
  redact,
  redactBytes,
  redactWrite,
  scrubErrors,
  scrubTasks,
  type TaskLike,
  ValueBook,
  valueForms,
  viteValues,
  wrapWrite,
} from "./viteValues.ts";

const NAME = "VITE_CANARY_KEY";
const OTHER = "VITE_CANARY_OTHER";
/** A fake secret, long enough to count as one. */
const FAKE = ["canary", "value", "0123456789"].join("-");
const FAKE_OTHER = ["canary", "other", "9876543210"].join("-");

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("which values count", () => {
  it("takes VITE_ variables with a long enough value, trimmed", () => {
    expect(
      viteValues({
        [NAME]: ` ${FAKE} `,
        [OTHER]: "short",
        VITE_EMPTY: "",
        VITE_UNSET: undefined,
        VITE_FLAG: true,
        NOT_VITE: FAKE_OTHER,
      }),
    ).toEqual([[NAME, FAKE]]);
  });

  it("takes a value of 16 characters, and not one of 15", () => {
    expect(MIN_SECRET_LENGTH).toBe(16);
    expect(viteValues({ VITE_A: "x".repeat(15) })).toEqual([]);
    expect(viteValues({ VITE_A: "x".repeat(16) })).toEqual([
      ["VITE_A", "x".repeat(16)],
    ]);
  });

  it("finds a value in the same forms as Dyno's token redactor", () => {
    const odd = `${FAKE}/+?&`;
    for (const value of [FAKE, odd]) {
      expect(valueForms(value)).toEqual(tokenForms(value));
    }
    const forms = valueForms(odd);
    expect(forms).toContain(encodeURIComponent(odd));
    expect(forms).toContain(Buffer.from(odd).toString("base64"));
  });
});

describe("the value book", () => {
  it("only grows: a value stays after the environment drops it", () => {
    const book = new ValueBook();
    expect(book.add({ [NAME]: FAKE })).toBe(true);
    expect(book.add({})).toBe(false);
    expect(book.add({ [NAME]: FAKE })).toBe(false);
    expect(namesIn(`a ${FAKE}`, book.values)).toEqual([NAME]);
    const base64 = Buffer.from(FAKE).toString("base64");
    expect(redact(`q=${base64}`, book.values).text).toBe(`q=‹${NAME}›`);
  });

  it("puts the longest form first", () => {
    const book = new ValueBook();
    book.add({ [NAME]: FAKE });
    const lengths = book.values.map(([, form]) => form.length);
    expect(lengths).toEqual([...lengths].sort((a, b) => b - a));
  });
});

describe("what a text holds", () => {
  const values = viteValues({ [NAME]: FAKE, [OTHER]: FAKE_OTHER });

  it("names the variables whose values it contains, only", () => {
    expect(namesIn(`a ${FAKE} b`, values)).toEqual([NAME]);
    expect(namesIn(`${FAKE_OTHER}${FAKE}`, values)).toEqual([NAME, OTHER]);
    expect(namesIn("nothing here", values)).toEqual([]);
  });

  it("replaces every value by its name", () => {
    const { text, names } = redact(
      `${FAKE} and ${FAKE} and ${FAKE_OTHER}`,
      values,
    );
    expect(names).toEqual([NAME, OTHER]);
    expect(text).toBe(`‹${NAME}› and ‹${NAME}› and ‹${OTHER}›`);
    expect(text).not.toContain(FAKE);
  });

  it("replaces a value in bytes, around bytes that aren't UTF-8", () => {
    const bytes = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from(`${FAKE}|${FAKE}`),
      Buffer.from([0x00]),
    ]);
    const out = redactBytes(bytes, values);
    expect(out.names).toEqual([NAME]);
    expect(out.bytes).toEqual(
      Buffer.concat([
        Buffer.from([0xff, 0xfe]),
        Buffer.from(`‹${NAME}›|‹${NAME}›`),
        Buffer.from([0x00]),
      ]),
    );
  });
});

describe("a write's arguments", () => {
  const values = viteValues({ [NAME]: FAKE });
  const done = () => {};

  it("redact a string and keep the encoding and the callback", () => {
    expect(redactWrite([`a ${FAKE}`, "utf8", done], values)).toEqual({
      args: [`a ‹${NAME}›`, "utf8", done],
      names: [NAME],
    });
  });

  it("redact bytes as bytes", () => {
    const out = redactWrite([new Uint8Array(Buffer.from(`a ${FAKE}`))], values);
    expect(out?.args[0]).toEqual(Buffer.from(`a ‹${NAME}›`));
  });

  it("decode a string in another encoding and write the redacted bytes", () => {
    const hex = Buffer.from(`a ${FAKE}`).toString("hex");
    const out = redactWrite([hex, "hex", done], values);
    expect(out?.args).toEqual([Buffer.from(`a ‹${NAME}›`), done]);
    const wide = redactWrite([`a ${FAKE}`, "utf16le"], values);
    expect(wide?.args).toEqual([Buffer.from(`a ‹${NAME}›`, "utf16le")]);
  });

  it("leave a clean write, and a chunk that is neither, alone", () => {
    expect(redactWrite(["fine"], values)).toBeUndefined();
    expect(redactWrite([{ value: FAKE }], values)).toBeUndefined();
    expect(redactWrite([`a ${FAKE}`], [])).toBeUndefined();
  });

  it("go through a wrapped stream, which unwraps", () => {
    const written: unknown[] = [];
    const original = (chunk: unknown) => written.push(chunk) > 0;
    const stream = { write: original as unknown };
    const found: string[] = [];
    const restore = wrapWrite(
      stream,
      () => values,
      (names) => found.push(...names),
    );
    (stream.write as (chunk: unknown) => boolean)(`a ${FAKE}`);
    (stream.write as (chunk: unknown) => boolean)("b");
    expect(written).toEqual([`a ‹${NAME}›`, "b"]);
    expect(found).toEqual([NAME]);
    restore();
    expect(stream.write).toBe(original);
  });
});

describe("a failure's printed fields", () => {
  const values = viteValues({ [NAME]: FAKE });

  it("are redacted in place, and the causes' too, naming the variable", () => {
    const cause = new Error(`inner ${FAKE}`);
    const error = Object.assign(new Error(`outer ${FAKE}`, { cause }), {
      diff: `- ${FAKE}`,
      actual: FAKE,
    });
    expect(scrubErrors([error], values)).toEqual([NAME]);
    for (const text of [
      error.message,
      error.stack ?? "",
      error.diff,
      error.actual,
      cause.message,
      cause.stack ?? "",
    ]) {
      expect(text).not.toContain(FAKE);
    }
    expect(error.message).toBe(`outer ‹${NAME}›`);
  });

  it("are redacted in an AggregateError's inner errors", () => {
    const inner = new Error(`inner ${FAKE}`);
    expect(scrubErrors([new AggregateError([inner], "agg")], values)).toEqual([
      NAME,
    ]);
    expect(inner.message).toBe(`inner ‹${NAME}›`);
  });

  it("leave a clean error alone and survive a cycle", () => {
    const error = new Error("fine");
    (error as { cause?: unknown }).cause = error;
    expect(scrubErrors([error], values)).toEqual([]);
    expect(error.message).toBe("fine");
    expect(scrubErrors(undefined, values)).toEqual([]);
  });
});

describe("a file's tasks", () => {
  const values = viteValues({ [NAME]: FAKE });

  it("have their names and suites' errors redacted, naming the variable", () => {
    const hookError = { message: `beforeAll ${FAKE}` };
    const test: TaskLike = { name: `t ${FAKE}` };
    const suite: TaskLike = {
      name: "s",
      tasks: [test],
      result: { errors: [hookError] },
    };
    const file: TaskLike = { name: "f.test.ts", tasks: [suite] };
    expect(scrubTasks(file, values)).toEqual([NAME]);
    expect(test.name).toBe(`t ‹${NAME}›`);
    expect(hookError.message).toBe(`beforeAll ‹${NAME}›`);
    expect(scrubTasks(file, values)).toEqual([]);
  });
});

describe("the verdict", () => {
  it("names the variable and never holds the value", () => {
    const message = leakVerdict([NAME, NAME]);
    expect(message).toContain(NAME);
    expect(message).not.toContain(FAKE);
    expect(message?.match(new RegExp(NAME, "g"))).toHaveLength(1);
    expect(leakVerdict([])).toBeUndefined();
  });
});

describe("the guard in a running test", () => {
  it("notes the variable when a test logs or writes its value", () => {
    vi.stubEnv(NAME, FAKE);
    vi.stubEnv(OTHER, FAKE_OTHER);
    console.log(`config: ${FAKE}`);
    console.table([{ key: FAKE_OTHER }]);
    process.stdout.write(`direct ${FAKE_OTHER}\n`);
    process.stderr.write(Buffer.from(`bytes ${FAKE}\n`));
    expect(takeLeaked().sort()).toEqual([NAME, OTHER]);
  });

  it("takes names, not values, from the leak record", () => {
    vi.stubEnv(NAME, FAKE);
    console.log(`config: ${FAKE}`);
    const names = takeLeaked();
    expect(names).toEqual([NAME]);
    expect(names.join()).not.toContain(FAKE);
    expect(takeLeaked()).toEqual([]);
  });

  it("keeps redacting a value after its stub is undone", () => {
    vi.stubEnv(NAME, FAKE);
    vi.unstubAllEnvs();
    expect(process.env[NAME]).toBeUndefined();
    console.log(`config: ${FAKE}`);
    expect(takeLeaked()).toEqual([NAME]);
  });

  it("redacts a value in a snapshot and names the variable", () => {
    vi.stubEnv(NAME, FAKE);
    expect({ key: FAKE, other: "fine" }).toMatchInlineSnapshot(`
      {
        "key": "‹VITE_CANARY_KEY›",
        "other": "fine",
      }
    `);
    expect(takeLeaked()).toEqual([NAME]);
  });

  it("redacts a raw string before a file snapshot compares it", async () => {
    vi.stubEnv(NAME, FAKE);
    const folder = mkdtempSync(join(tmpdir(), "vite-value-guard-"));
    try {
      const file = join(folder, "snapshot.txt");
      writeFileSync(file, `token ‹${NAME}›`);
      await expect(`token ${FAKE}`).toMatchFileSnapshot(file);
      expect(readFileSync(file, "utf8")).not.toContain(FAKE);
      expect(takeLeaked()).toEqual([NAME]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  // The test fails in the guard's afterEach, which test.fails expects. If the
  // guard weren't in this project's setup, the test would pass and `fails`
  // would report it.
  it.fails("fails a test whose output holds a value it did not take", () => {
    vi.stubEnv(NAME, FAKE);
    console.log(`config: ${FAKE}`);
  });
});

describe("the main-process layer", () => {
  it("redacts the reporters' output with the project's values and names them at the end", () => {
    const out: unknown[] = [];
    const err: unknown[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      out.push(chunk);
      return true;
    });
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      err.push(chunk);
      return true;
    });
    const spy = process.stdout.write;
    try {
      const project = { vite: { config: { env: { [OTHER]: FAKE_OTHER } } } };
      const teardown = setupMain(project as never);
      process.stdout.write(`report: ${FAKE_OTHER}\n`);
      teardown();
      expect(process.stdout.write).toBe(spy);
    } finally {
      vi.restoreAllMocks();
    }
    expect(out).toEqual([`report: ‹${OTHER}›\n`]);
    expect(err.join("")).toContain(OTHER);
    expect(err.join("")).not.toContain(FAKE_OTHER);
  });
});

describe("the wiring", () => {
  it("lists both layers in the setup every project inherits", () => {
    const config = readFileSync(
      join(import.meta.dirname, "..", "vite.config.ts"),
      "utf8",
    );
    expect(config).toContain('setupFiles: ["test/viteValueGuard.ts"]');
    expect(config).toMatch(/globalSetup: \[[^\]]*"test\/viteValueMain\.ts"/);
  });
});
