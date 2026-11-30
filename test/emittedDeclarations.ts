// Every package's declarations, emitted once per test run (CS-1615).
//
// `emitDeclarations` (scripts/build/declarations.mjs) type-checks all the
// packages as one program and emits their declarations: about a minute under
// load, and three tests (internalMembers' two and publishedTypes') each
// wanted the result, in workers of their own. A run emits it once: the first
// to ask emits and caches the result in the run's cache folder (the
// CESIUM_TEST_CACHE variable, which test/runCache.ts makes for the run and
// removes at its end), and the others wait for that result.
//
// A cached result is handed out only after it is checked against the
// program's own inputs: the compiler's version, its options, the list of
// files the packages' tsconfigs name, the packages' package.json texts (their
// `exports` and `types` steer resolution), and the SHA-1 of every file the
// program read. A source edited, added or removed during the run, a changed
// option or a different compiler is a miss, and a miss runs the real emit,
// which still throws on a type error. So a violation planted in a source file
// fails here as it does without the cache. With no run cache (a file run
// outside Vitest), every process emits for itself.
//
// The build (`npm run build`) never uses this: it always emits for real.
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import {
  declarationConfig,
  emitDeclarations,
  packageDirs,
} from "../scripts/build/declarations.mjs";

/** The emitted declarations: package folder, path under dist/types, text. */
export interface Emitted {
  /** `folder/path` to the declaration's text. */
  readonly files: ReadonlyMap<string, string>;
  /** The `@internal` names kept for `./internal` entries. */
  readonly kept: readonly string[];
}

interface Entry {
  readonly identity: string;
  readonly inputs: Readonly<Record<string, string>>;
  readonly files: readonly (readonly [string, string])[];
  readonly kept: readonly string[];
}

/** What a declaration cache needs from outside; replaced in tests. */
export interface Source {
  /** The cache's folder, or undefined for no disk cache. */
  readonly directory: string | undefined;
  /** What the emit depends on besides the files it read. */
  identity(): string;
  /** A real emit: the files, the kept names and the SHA-1 of each input. */
  emit(): {
    files: Map<string, string>;
    kept: string[];
    inputs: Record<string, string>;
  };
  /** A source file's text, or undefined when there is none. */
  read(file: string): string | undefined;
  /** Waits a moment, for a result another worker is making. */
  wait(milliseconds: number): void;
  /** Whether the process `pid` still runs (default: a signal-0 probe). */
  alive?(pid: number): boolean;
}

/** Whether `pid` runs: a probe that throws ESRCH when it doesn't. */
function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

/** The longest a worker waits for another's emit before making its own. */
const WAIT_LIMIT_MS = 10 * 60_000;

const sha1 = (text: string) => createHash("sha1").update(text).digest("hex");

/** The cache over `source`: `get()` is the emitted declarations. */
export function declarationCache(source: Source): { get(): Emitted } {
  let known: Emitted | undefined;
  const entryFile = source.directory && join(source.directory, "entry.json");
  const lock = source.directory && join(source.directory, "emitting");
  const alive = source.alive ?? processAlive;

  /** Whether the lock's holder has died: its pid recorded and gone. */
  const holderGone = (): boolean => {
    try {
      const pid = Number(readFileSync(join(lock!, "pid"), "utf8"));
      return Number.isInteger(pid) && pid > 0 && !alive(pid);
    } catch {
      // No pid yet (just made) or the lock is gone: keep to the loop's test.
      return false;
    }
  };

  const readEntry = (identity: string): Entry | undefined => {
    if (!entryFile) {
      return undefined;
    }
    try {
      const entry = JSON.parse(readFileSync(entryFile, "utf8")) as Entry;
      const unchanged = Object.entries(entry.inputs).every(([file, sha]) => {
        const text = source.read(file);
        return text !== undefined && sha1(text) === sha;
      });
      return entry.identity === identity && unchanged ? entry : undefined;
    } catch {
      return undefined;
    }
  };

  const emitAndKeep = (identity: string): Emitted => {
    const { files, kept, inputs } = source.emit();
    if (entryFile && source.directory) {
      const temporary = `${entryFile}.${process.pid}.tmp`;
      try {
        mkdirSync(source.directory, { recursive: true });
        writeFileSync(
          temporary,
          JSON.stringify({ identity, inputs, files: [...files], kept }),
        );
        // Atomic, so another worker reads a whole entry or none.
        renameSync(temporary, entryFile);
      } catch {
        // A cache that can't be written costs the next worker an emit.
        rmSync(temporary, { force: true });
      }
    }
    return { files, kept };
  };

  const toEmitted = (entry: Entry): Emitted => ({
    files: new Map(entry.files),
    kept: entry.kept,
  });

  return {
    get() {
      if (known) {
        return known;
      }
      const identity = source.identity();
      const hit = readEntry(identity);
      if (hit) {
        return (known = toEmitted(hit));
      }
      // One worker emits at a time: the one that makes the lock folder.
      let holding = false;
      if (lock) {
        try {
          mkdirSync(source.directory!, { recursive: true });
          mkdirSync(lock);
          holding = true;
          writeFileSync(join(lock, "pid"), String(process.pid));
        } catch {
          // Another worker holds the lock; or this one does, its pid
          // unwritten, and its waiters wait for it as for a live one.
        }
      }
      if (!holding && lock) {
        // While another worker emits, wait for it; then take its result if
        // it still matches, and emit for this worker's own inputs if not. A
        // holder that died mid-emit (its pid gone) is waited for no longer.
        for (
          let waited = 0;
          existsSync(lock) && !holderGone() && waited < WAIT_LIMIT_MS;
          waited += 250
        ) {
          source.wait(250);
        }
        const entry = readEntry(identity);
        if (entry) {
          return (known = toEmitted(entry));
        }
      }
      try {
        // Another worker may have written its entry just before this one
        // took the lock.
        const written = holding ? readEntry(identity) : undefined;
        if (written) {
          return (known = toEmitted(written));
        }
        return (known = emitAndKeep(identity));
      } finally {
        if (holding && lock) {
          rmSync(lock, { recursive: true, force: true });
        }
      }
    },
  };
}

const cache = declarationCache({
  directory: process.env.CESIUM_TEST_CACHE
    ? join(process.env.CESIUM_TEST_CACHE, "declarations")
    : undefined,
  identity() {
    const { options, fileNames } = declarationConfig();
    const manifests = packageDirs().map((dir) =>
      readFileSync(join(dir, "package.json"), "utf8"),
    );
    return JSON.stringify({
      version: ts.version,
      options,
      fileNames,
      manifests,
    });
  },
  emit() {
    const files = new Map<string, string>();
    const { kept, inputs } = emitDeclarations({
      write: (folder: string, path: string, text: string) =>
        files.set(`${folder}/${path}`, text),
    });
    return { files, kept, inputs };
  },
  read: (file) => ts.sys.readFile(file),
  wait: (milliseconds) =>
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds),
});

/**
 * Every package's emitted declarations: this process's, the run's cache when
 * its inputs are unchanged, otherwise a real emit, which it then caches.
 */
export function emittedDeclarations(): Emitted {
  return cache.get();
}
