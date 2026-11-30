// The run's cache of the packages' emitted declarations (CS-1615): a result
// is shared between workers only while its inputs are the ones it was made
// from, and a real emit, which throws on a type error, runs otherwise.
// Hermetic: a fake emit and a fake reader stand in for the compiler.
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { declarationCache, type Source } from "./emittedDeclarations.ts";

const sha = (text: string) => createHash("sha1").update(text).digest("hex");

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "emitted-declarations-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A source whose files and emits the test controls. */
function world(overrides: Partial<Source> = {}) {
  const files = new Map([["a.ts", "export const a = 1;"]]);
  const state = { identity: "v1", emits: 0, waits: 0 };
  const source: Source = {
    directory: join(dir, "declarations"),
    identity: () => state.identity,
    emit: () => {
      state.emits++;
      return {
        files: new Map([["core/a.d.ts", `declared from ${files.get("a.ts")}`]]),
        kept: ["kept"],
        inputs: { "a.ts": sha(files.get("a.ts") ?? "") },
      };
    },
    read: (file) => files.get(file),
    wait: () => {
      state.waits++;
    },
    ...overrides,
  };
  return { files, state, source };
}

describe("the declaration cache", () => {
  it("emits once for a process, and again for another worker only when its inputs changed", () => {
    const { files, state, source } = world();
    const first = declarationCache(source).get();
    expect(first.files.get("core/a.d.ts")).toBe(
      "declared from export const a = 1;",
    );
    expect(first.kept).toEqual(["kept"]);
    expect(state.emits).toBe(1);

    // A second cache in this process: it reads the entry, and doesn't emit.
    const again = declarationCache(source);
    expect(again.get().files.get("core/a.d.ts")).toBe(
      "declared from export const a = 1;",
    );
    expect(state.emits).toBe(1);

    // Another worker, the sources unchanged: the first's result.
    const other = declarationCache(source).get();
    expect([...other.files]).toEqual([...first.files]);
    expect(state.emits).toBe(1);

    // A source edited since: a real emit, with the new text.
    files.set("a.ts", "export const a: number = 'planted';");
    const edited = declarationCache(source).get();
    expect(state.emits).toBe(2);
    expect(edited.files.get("core/a.d.ts")).toContain("planted");

    // A source removed, or the compiler or its options changed: the same.
    files.delete("a.ts");
    declarationCache(source).get();
    expect(state.emits).toBe(3);
    files.set("a.ts", "back");
    state.identity = "v2";
    declarationCache(source).get();
    expect(state.emits).toBe(4);
  });

  it("lets a type error through, caches nothing for it and frees the lock", () => {
    const { source } = world({
      emit: () => {
        throw new Error("declarations: the packages don't type-check");
      },
    });
    expect(() => declarationCache(source).get()).toThrow(/don't type-check/);
    expect(existsSync(join(dir, "declarations", "entry.json"))).toBe(false);
    expect(existsSync(join(dir, "declarations", "emitting"))).toBe(false);
  });

  it("waits for another worker's emit and takes its result", () => {
    const { source, state } = world();
    const lock = join(dir, "declarations", "emitting");
    mkdirSync(lock, { recursive: true });
    // While this worker waits, the other finishes: its lock is gone and its
    // entry is written.
    const other = world({ directory: source.directory });
    source.wait = () => {
      state.waits++;
      rmSync(lock, { recursive: true });
      declarationCache(other.source).get();
    };
    const got = declarationCache(source).get();
    expect(state.waits).toBe(1);
    expect(state.emits).toBe(0);
    expect(other.state.emits).toBe(1);
    expect(got.files.get("core/a.d.ts")).toBe(
      "declared from export const a = 1;",
    );
  });

  it("emits for itself when what it waited for doesn't match its inputs", () => {
    const { source, state, files } = world();
    const lock = join(dir, "declarations", "emitting");
    mkdirSync(lock, { recursive: true });
    const other = world({ directory: source.directory });
    source.wait = () => {
      rmSync(lock, { recursive: true });
      declarationCache(other.source).get();
      // This worker's file differs from the one the other emitted over.
      files.set("a.ts", "export const a = 2;");
    };
    const got = declarationCache(source).get();
    expect(state.emits).toBe(1);
    expect(got.files.get("core/a.d.ts")).toBe(
      "declared from export const a = 2;",
    );
  });

  it("stops waiting for a holder whose process is gone, and emits for itself", () => {
    const { source, state } = world({ alive: (pid) => pid !== 424242 });
    const lock = join(dir, "declarations", "emitting");
    mkdirSync(lock, { recursive: true });
    // A worker that died mid-emit: its lock and pid stay behind.
    writeFileSync(join(lock, "pid"), "424242");
    const got = declarationCache(source).get();
    expect(state.waits).toBe(0);
    expect(state.emits).toBe(1);
    expect(got.files.get("core/a.d.ts")).toBe(
      "declared from export const a = 1;",
    );
  });

  it("keeps waiting for a holder that still runs", () => {
    const { source, state } = world({ alive: () => true });
    const lock = join(dir, "declarations", "emitting");
    mkdirSync(lock, { recursive: true });
    writeFileSync(join(lock, "pid"), "424242");
    source.wait = () => {
      state.waits++;
      if (state.waits === 3) {
        rmSync(lock, { recursive: true });
      }
    };
    declarationCache(source).get();
    expect(state.waits).toBe(3);
  });

  it("takes an entry written just before it took the lock, and writes its pid in the lock", () => {
    const { source, state } = world();
    const other = world({ directory: source.directory });
    const pids: boolean[] = [];
    const emit = other.source.emit;
    other.source.emit = () => {
      pids.push(existsSync(join(dir, "declarations", "emitting", "pid")));
      return emit();
    };
    // The other worker's entry is written; this one's first look misses it
    // (it read the folder a moment before), then it takes the lock.
    declarationCache(other.source).get();
    let reads = 0;
    const read = source.read;
    source.read = (file) => (reads++ === 0 ? undefined : read(file));
    const got = declarationCache(source).get();
    expect(other.state.emits).toBe(1);
    expect(pids).toEqual([true]);
    expect(reads).toBe(2);
    expect(state.emits).toBe(0);
    expect(got.files.get("core/a.d.ts")).toBe(
      "declared from export const a = 1;",
    );
    expect(existsSync(join(dir, "declarations", "emitting"))).toBe(false);
  });

  it("keeps nothing on disk without a folder", () => {
    const { source, state } = world({ directory: undefined });
    declarationCache(source).get();
    declarationCache(source).get();
    expect(state.emits).toBe(2);
    expect(existsSync(join(dir, "declarations"))).toBe(false);
  });
});
