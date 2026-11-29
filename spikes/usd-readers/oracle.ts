// CS-914: OpenUSD 26.11.1 in WebAssembly as a test oracle for the subset
// reader. Each fixture is composed twice: by OpenUSD, in a child process of
// its own (openusd/oracle.mjs) that is killed at a deadline and also limits
// itself, and by the subset reader. `compareStages` states every difference in stage facts,
// prim paths and errors, and which reader is right where that can be told.
//
// OpenUSD never ships and is never a dependency: its build lives in the
// setup store (openusd/build.sh), and `oracleBuild` answers undefined
// where the store doesn't have it. Node only. Spike code; not part of
// @cesium/next.

import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { isMainThread } from "node:worker_threads";
import { MAX_QUOTED } from "../usd-subset/compose.ts";
import {
  stageFacts,
  type PrimRecord,
  type StageFacts,
  type StageRecord,
} from "./facts.ts";
import { sampleFiles, simreadyDirectory } from "./samples.ts";
import { open } from "./subsetEntry.ts";

/** One stage to compose: its files by path (relative, "/"-separated), and its root layer. */
export interface Fixture {
  readonly name: string;
  readonly files: Readonly<Record<string, string | Uint8Array>>;
  readonly root: string;
}

/** Where the setup store keeps the USD reader builds (USD_READERS_STORE overrides it). */
export const storeDirectory = (): string =>
  process.env["USD_READERS_STORE"] ?? `${homedir()}/.cesium-bench/usd-readers`;

/** The OpenUSD oracle's module in the setup store, or undefined where the store doesn't have it. */
export function oracleBuild(store = storeDirectory()): string | undefined {
  const path = `${store}/openusd-26.11.1/harness/openusd_oracle.js`;
  return existsSync(path) && existsSync(path.replace(/\.js$/, ".wasm"))
    ? path
    : undefined;
}

/**
 * Checks the oracle's files against the sha256 sums the store's SOURCES.md
 * records (a line naming `openusd_oracle.js` or `.wasm` and a sum in
 * backticks). Returns what is wrong, or undefined when both match.
 */
export function oracleHashProblem(
  build: string,
  store = storeDirectory(),
): string | undefined {
  const notes = existsSync(`${store}/SOURCES.md`)
    ? readFileSync(`${store}/SOURCES.md`, "utf8")
    : "";
  for (const file of [build, build.replace(/\.js$/, ".wasm")]) {
    const name = file.slice(file.lastIndexOf("/") + 1);
    const recorded = new RegExp(`\`${name}\` sha256 \`([0-9a-f]{64})\``).exec(
      notes,
    )?.[1];
    if (recorded === undefined) {
      return `SOURCES.md records no sha256 for ${name}`;
    }
    const actual = createHash("sha256")
      .update(readFileSync(file))
      .digest("hex");
    if (actual !== recorded) {
      return `${name} is ${actual}, but SOURCES.md records ${recorded}: rebuild it, or update the record if the change is yours`;
    }
  }
  return undefined;
}

/**
 * One of the six SimReady samples as a fixture: every layer under its
 * simready_usd folder, as CS-900 read it. Undefined where the setup store
 * doesn't have it.
 */
export function sampleFixture(
  id: string,
  root: string,
  data = simreadyDirectory(),
): Fixture | undefined {
  const paths = sampleFiles(root, data);
  if (paths.length === 0) {
    return undefined;
  }
  return {
    name: id,
    root,
    files: Object.fromEntries(
      paths.map((p) => [p, new Uint8Array(readFileSync(`${data}/${p}`))]),
    ),
  };
}

/** What OpenUSD made of a fixture. */
export type OpenUsdAnswer =
  | { readonly kind: "composed"; readonly record: StageRecord }
  /** UsdStage::Open returned nothing: the root layer didn't open. */
  | { readonly kind: "refused"; readonly errors: readonly string[] }
  /** The module threw or aborted (a Tf fatal error, out of memory). */
  | {
      readonly kind: "crashed";
      readonly detail: string;
      readonly printed: readonly string[];
    }
  | {
      readonly kind: "timed-out";
      readonly ms: number;
      /** When OpenUSD had composed the stage before the deadline: its prims (-1 when it refused it) and how long that took. */
      readonly composed?: { readonly prims: number; readonly ms: number };
    };

/** What the subset reader made of a fixture. */
export interface SubsetAnswer {
  readonly record: StageRecord;
  /** The subset reader's work limit stopped it. */
  readonly stopped: boolean;
}

/** The child process's script: `node RUNNER <build> <deadline in ms>`. */
export const RUNNER = fileURLToPath(
  new URL("openusd/oracle.mjs", import.meta.url),
);

const STACK = "--stack-size=4000";

/** Every OpenUSD child still running, so none outlives this process. */
const live = new Set<ChildProcess>();
let hooked = false;

/** How many OpenUSD children are running. */
export const liveChildren = (): number => live.size;

/**
 * Kills the live children when this process exits, and on a signal that
 * would end it. A signal handler is added only where nothing else handles
 * that signal, and raises it again, so the default (ending the process)
 * still happens, unless a handler added later has taken the signal on. The children also kill themselves when this process is
 * gone (openusd/oracle.mjs), for a SIGKILL no handler sees.
 */
function hookExit(): void {
  if (hooked) {
    return;
  }
  hooked = true;
  const killAll = (): void => {
    for (const child of live) {
      child.kill("SIGKILL");
    }
    live.clear();
  };
  process.once("exit", killAll);
  if (isMainThread) {
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
      if (process.listenerCount(signal) === 0) {
        process.once(signal, () => {
          killAll();
          // Raised again for the default (ending the process) only when no
          // other handler was added after ours: one that was runs after
          // this one and decides how the process ends, and raising the
          // signal again would run it twice. (`once` has already removed
          // ours.) The exit hook still kills any child started meanwhile.
          if (process.listenerCount(signal) === 0) {
            process.kill(process.pid, signal);
          }
        });
      }
    }
  }
}

/** Its stdout is one line of JSON; a stage's records past this are refused rather than kept. */
const MAX_ANSWER_BYTES = 256 << 20;

const bytesOf = (v: string | Uint8Array): Uint8Array =>
  typeof v === "string" ? new TextEncoder().encode(v) : v;

/**
 * Composes `fixture` with OpenUSD in a child process, killed after
 * `deadlineMs`, or at once when `signal` aborts: a composition in
 * WebAssembly can't be interrupted. `onSpawn` is told the child's process
 * id.
 */
export function composeWithOpenUsd(
  build: string,
  fixture: Fixture,
  deadlineMs = 60_000,
  {
    signal,
    onSpawn,
  }: { signal?: AbortSignal; onSpawn?: (pid: number) => void } = {},
): Promise<OpenUsdAnswer> {
  // One line of JSON naming each file and its length, then their bytes.
  const entries = Object.entries(fixture.files).map(
    ([k, v]) => [k, bytesOf(v)] as const,
  );
  const header = JSON.stringify({
    root: fixture.root,
    files: entries.map(([k, v]) => [k, v.length]),
  });
  return new Promise((resolve) => {
    // V8's stack limit, raised to half the main thread's 8 MiB: deeply
    // nested stages recurse through OpenUSD on it.
    hookExit();
    const child = spawn(
      process.execPath,
      [STACK, RUNNER, build, String(deadlineMs)],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    live.add(child);
    if (child.pid !== undefined) {
      onSpawn?.(child.pid);
    }
    const started = performance.now();
    const chunks: Buffer[] = [];
    let size = 0;
    let stderr = "";
    let composed: { prims: number; ms: number } | undefined;
    let settled = false;
    const settle = (answer: OpenUsdAnswer): void => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        child.kill("SIGKILL");
        live.delete(child);
        resolve(answer);
      }
    };
    const timer = setTimeout(
      () =>
        settle({
          kind: "timed-out",
          ms: deadlineMs,
          ...(composed ? { composed } : {}),
        }),
      deadlineMs,
    );
    const onAbort = (): void =>
      settle({
        kind: "timed-out",
        ms: Math.round(performance.now() - started),
        ...(composed ? { composed } : {}),
      });
    if (signal?.aborted) {
      onAbort();
    } else {
      signal?.addEventListener("abort", onAbort, { once: true });
    }
    child.stdout.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_ANSWER_BYTES) {
        settle({
          kind: "crashed",
          detail: `its answer passed ${MAX_ANSWER_BYTES} bytes`,
          printed: [],
        });
      } else {
        chunks.push(c);
      }
    });
    child.stderr.on("data", (c: Buffer) => {
      stderr = (stderr + c.toString()).slice(-4000);
      composed ??= composedLine(stderr);
    });
    child.on("error", (e) =>
      settle({ kind: "crashed", detail: e.message, printed: [] }),
    );
    child.on("close", (code, signal) => {
      const out = Buffer.concat(chunks).toString();
      try {
        settle(JSON.parse(out) as OpenUsdAnswer);
      } catch {
        settle({
          kind: "crashed",
          detail: `the oracle exited (${signal ?? code}) without an answer`,
          printed: stderr.split("\n").filter(Boolean).slice(-40),
        });
      }
    });
    // A child that dies early closes its stdin: that shows up as "close".
    child.stdin.on("error", () => {});
    child.stdin.write(`${header}\n`);
    for (const [, bytes] of entries) {
      child.stdin.write(bytes);
    }
    child.stdin.end();
  });
}

/** The runner's "composed" line on stderr, if it wrote one. */
function composedLine(
  stderr: string,
): { prims: number; ms: number } | undefined {
  for (const line of stderr.split("\n")) {
    if (line.startsWith('{"composed":')) {
      try {
        const { composed, ms } = JSON.parse(line) as {
          composed: number;
          ms: number;
        };
        return { prims: composed, ms };
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/** Composes `fixture` with the subset reader, in this process. */
export async function composeWithSubset(
  fixture: Fixture,
): Promise<SubsetAnswer> {
  const files = new Map(
    Object.entries(fixture.files).map(([k, v]) => [k, bytesOf(v)]),
  );
  const opened = await open(files, fixture.root);
  return { record: opened.describe(), stopped: opened.stopped };
}

/** Which reader is right about a difference. */
export type Verdict =
  /** Both finished within their bounds: OpenUSD's composition is the reference. */
  | "openusd"
  /** The subset reader stopped at one of its stated limits, as designed: OpenUSD composed past it. */
  | "subset-limit"
  /** OpenUSD didn't finish, so there is no reference to tell by. */
  | "cannot-tell";

export interface Difference {
  readonly what: "opened" | "fact" | "paths" | "prims" | "errors";
  /** The difference, stated with both readers' values. */
  readonly detail: string;
  readonly right: Verdict;
  readonly why: string;
}

/**
 * The subset reader's limit messages, as its templates write them: the work
 * limit (budget.ts), the caps on layers, bytes, arc chains, namespace and
 * prim paths, and the error list's (compose.ts), and the parsers' caps on
 * nesting and on the length of paths, keys and names (usda.ts, crate.ts).
 */
const LIMITS: readonly RegExp[] = [
  /^Reading stopped at the subset reader's work limit of \d+ units; /,
  /^The stage names more than \d+ layers, the subset reader's limit; /,
  / -- \d+ bytes, over the subset reader's limit of \d+ for one layer\.$/,
  / -- over the subset reader's limit of \d+ bytes for a whole stage\.$/,
  /^Arcs nested deeper than \d+ at @/,
  /^Namespace deeper than \d+ prims at </,
  /^Prim path longer than \d+ characters at </,
  /^\d+ more composition errors not listed /,
  /(: | -- )us(da|dc): (a (path|key|metadata name) longer than \d+ characters|(values|prims) nested deeper than \d+)\.?$/,
];

/**
 * Whether `message` quotes text that quoted() (compose.ts) cut: MAX_QUOTED
 * characters after an opening "@", "<" or separator, then "… (N
 * characters)" with N over MAX_QUOTED.
 */
export function quotesCutText(message: string): boolean {
  for (const m of message.matchAll(/… \((\d+) characters\)/g)) {
    const at = m.index - MAX_QUOTED;
    if (
      Number(m[1]) > MAX_QUOTED &&
      at > 0 &&
      "@< ".includes(message[at - 1]!)
    ) {
      return true;
    }
  }
  return false;
}

/** Whether `message` is one of the subset reader's limit messages, or names cut text. */
export const isLimitMessage = (message: string): boolean =>
  LIMITS.some((l) => l.test(message)) || quotesCutText(message);

/** The first of the subset reader's limit messages in its errors, if it stopped at or applied one. */
export function subsetLimit(subset: SubsetAnswer): string | undefined {
  const message = subset.record.errors.find(isLimitMessage);
  return message !== undefined
    ? JSON.stringify(clip(message))
    : subset.stopped
      ? "its work limit"
      : undefined;
}

/** How many of a list's items a difference names before it counts the rest. */
const SHOWN = 3;

/** A message is quoted up to this many characters. */
const CLIP = 300;

const clip = (s: string): string =>
  s.length > CLIP ? `${s.slice(0, CLIP)}… (${s.length} characters)` : s;

function listed(items: readonly string[]): string {
  const shown = items.slice(0, SHOWN).map((s) => JSON.stringify(clip(s)));
  return items.length > SHOWN
    ? `${shown.join(", ")} and ${items.length - SHOWN} more`
    : shown.join(", ");
}

const minus = (a: readonly string[], b: readonly string[]): string[] => {
  const in_b = new Set(b);
  return [...new Set(a)].filter((x) => !in_b.has(x));
};

const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** The facts that belong to the stage's root layer, not to its prims. */
const STAGE_FACTS = new Set<keyof StageFacts>([
  "upAxis",
  "metersPerUnit",
  "defaultPrim",
]);

const OPENUSD_RIGHT = {
  right: "openusd" as const,
  why: "Both finished within their bounds; OpenUSD's composition is the reference.",
};

/**
 * A prim's type and authored API schemas, as compared, in either order.
 * OpenUSD's records also list the schemas its registry adds (a Shader's
 * NodeDefAPI), which no file authors; its harness gives the authored list
 * apart, as `authoredApiSchemas`.
 */
const shape = (p: PrimRecord & { authoredApiSchemas?: readonly string[] }) =>
  `${p.typeName || "(no type)"} [${[...(p.authoredApiSchemas ?? p.apiSchemas)].sort().join(", ")}]`;

/**
 * The prim paths an error names (`</World/A>`, `</A{v=x}B>`), variant
 * selections and properties taken out. They are paths in the namespace of
 * the layer that introduced the arc, which is the stage's for the root
 * layer stack.
 */
export function primsNamed(message: string): string[] {
  return [...message.matchAll(/<(\/[^<>]*)>/g)].map((m) => {
    const path = m[1]!
      .replace(/\{[^{}]*\}/g, "/")
      .split(".")[0]!
      .replace(/\/+/g, "/");
    return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
  });
}

/**
 * A message with every long quote replaced by "‹long›": a path over
 * MAX_QUOTED characters between "@" or "<" and its close, and the subset
 * reader's cut of one ("… (N characters)"). An error OpenUSD reports in
 * full and the subset reader reports cut have the same form.
 */
export function cutForm(message: string): string {
  return message
    .replace(/@[^@]*… \(\d+ characters\)@/g, "@‹long›@")
    .replace(/<[^<>]*… \(\d+ characters\)>/g, "<‹long›>")
    .replace(new RegExp(`@[^@]{${MAX_QUOTED + 1},}@`, "g"), "@‹long›@")
    .replace(new RegExp(`<[^<>]{${MAX_QUOTED + 1},}>`, "g"), "<‹long›>");
}

/** One thing two readers' stages differ in, as `limitCanExplain` judges it. */
export type Claim =
  /** Prims only one reader composes. */
  | { readonly kind: "prims"; readonly only: "openusd" | "subset" }
  /** A prim both compose, with a different type or authored schemas. */
  | { readonly kind: "shape" }
  /**
   * A fact. A stage fact (up axis, units, default prim) is missing when the
   * subset reader has none; a prim fact is missing when OpenUSD's value over
   * the prims the subset reader composed agrees with the subset reader's.
   */
  | { readonly kind: "fact"; readonly missing: boolean }
  /** An error only one reader reports. */
  | {
      readonly kind: "error";
      readonly only: "openusd" | "subset";
      readonly message: string;
      /** The prims the subset reader composed. */
      readonly composed: ReadonlySet<string>;
      /** For OpenUSD's: the subset reader reports the same error with a long quote cut. */
      readonly cutTwin?: boolean;
    }
  /** OpenUSD refuses a stage the subset reader composed, or refused without a word. */
  | { readonly kind: "refusal" };

/**
 * Whether a stated limit of the subset reader's can explain a difference.
 * A limit makes the subset reader leave things out, and nothing else, so it
 * explains only what is missing from the subset reader's result: prims only
 * OpenUSD composes, a fact that is short by those prims or a stage fact it
 * never read, an error only OpenUSD reports about a prim the subset reader
 * didn't compose or that the subset reader reports with a long quote cut,
 * and the limit's own message. It never explains what the
 * subset reader has and OpenUSD doesn't, a prim both compose that differs,
 * or a stage OpenUSD refuses.
 */
export function limitCanExplain(claim: Claim): boolean {
  switch (claim.kind) {
    case "prims":
      return claim.only === "openusd";
    case "shape":
      return false;
    case "fact":
      return claim.missing;
    case "error":
      return claim.only === "openusd"
        ? claim.cutTwin === true ||
            !primsNamed(claim.message).some((p) => claim.composed.has(p))
        : isLimitMessage(claim.message);
    case "refusal":
      return false;
  }
}

/**
 * Every difference between OpenUSD's composition of a fixture and the
 * subset reader's: whether each opened the stage, the stage facts that
 * CS-802's answer B needs (facts.ts), the prim paths, each shared prim's type
 * and authored schemas, and the errors. Empty when they agree.
 *
 * Where both finished within their bounds, OpenUSD is right (`openusd`).
 * Where the subset reader stopped at or applied a stated limit, a
 * difference is put down to it (`subset-limit`) only when
 * `limitCanExplain` says the limit can explain it; otherwise OpenUSD is
 * right. Where OpenUSD didn't finish, nothing can be told (`cannot-tell`).
 */
export function compareStages(
  openusd: OpenUsdAnswer,
  subset: SubsetAnswer,
): Difference[] {
  const limit = subsetLimit(subset);
  const subsetPrims = subset.record.prims.length;
  if (openusd.kind === "timed-out" || openusd.kind === "crashed") {
    const what =
      openusd.kind === "crashed"
        ? `OpenUSD crashed: ${clip(openusd.detail)}`
        : openusd.composed
          ? `OpenUSD ${openusd.composed.prims < 0 ? "refused the stage" : `composed ${openusd.composed.prims} prims`} in ${Math.round(openusd.composed.ms)} ms, then ran past its deadline of ${openusd.ms} ms writing its answer`
          : `OpenUSD ran past its deadline of ${openusd.ms} ms`;
    return [
      {
        what: "opened",
        detail: `${what}; the subset reader composed ${subsetPrims} prims${limit ? `, at a stated limit (${limit})` : ""}.`,
        right: "cannot-tell",
        why: "OpenUSD didn't finish, so there is no reference composition.",
      },
    ];
  }
  /** The verdict on one claim: the limit's where it can explain it, else OpenUSD's. */
  const judge = (claim: Claim) =>
    limit && limitCanExplain(claim)
      ? {
          right: "subset-limit" as const,
          why: `The subset reader applied a stated limit: ${limit}. It leaves this out; OpenUSD has no limit there.`,
        }
      : OPENUSD_RIGHT;

  if (openusd.kind === "refused") {
    // Both refusing, each with an error, is agreement: their parse errors
    // can't share words.
    if (subsetPrims === 0 && subset.record.errors.length > 0) {
      return [];
    }
    const refusal = judge({ kind: "refusal" });
    return [
      {
        what: "opened",
        detail: `OpenUSD refuses the stage (${listed(openusd.errors) || "no error given"}); the subset reader ${subsetPrims === 0 ? "composed no prims and reported no error" : `composed ${subsetPrims} prims`}.`,
        ...refusal,
        ...(refusal.right === "openusd"
          ? {
              why: "OpenUSD, the reference, doesn't read the file as USD: the subset reader should refuse it, and say so.",
            }
          : {}),
      },
    ];
  }

  const out: Difference[] = [];
  const ours = new Map(subset.record.prims.map((p) => [p.path, p]));
  const theirs = new Map(openusd.record.prims.map((p) => [p.path, p]));
  // OpenUSD's facts over the prims the subset reader composed: where those
  // agree with the subset reader's, the rest of the difference is prims it
  // left out.
  const theirFacts = stageFacts(openusd.record);
  const ourFacts = stageFacts(subset.record);
  const sharedFacts = stageFacts({
    ...openusd.record,
    prims: openusd.record.prims.filter((p) => ours.has(p.path)),
  });
  for (const key of Object.keys(theirFacts) as (keyof StageFacts)[]) {
    if (same(theirFacts[key], ourFacts[key])) {
      continue;
    }
    const missing = STAGE_FACTS.has(key)
      ? ourFacts[key] === null
      : same(sharedFacts[key], ourFacts[key]);
    out.push({
      what: "fact",
      detail: `${key}: OpenUSD ${JSON.stringify(theirFacts[key])}, the subset reader ${JSON.stringify(ourFacts[key])}${
        !STAGE_FACTS.has(key) && limit && !missing
          ? `; OpenUSD's over the prims the subset reader composed, ${JSON.stringify(sharedFacts[key])}`
          : ""
      }.`,
      ...judge({ kind: "fact", missing }),
    });
  }

  const onlyTheirs = [...theirs.keys()].filter((p) => !ours.has(p));
  const onlyOurs = [...ours.keys()].filter((p) => !theirs.has(p));
  if (onlyTheirs.length > 0) {
    out.push({
      what: "paths",
      detail: `${onlyTheirs.length} prims only OpenUSD composes: ${listed(onlyTheirs)}.`,
      ...judge({ kind: "prims", only: "openusd" }),
    });
  }
  if (onlyOurs.length > 0) {
    out.push({
      what: "paths",
      detail: `${onlyOurs.length} prims only the subset reader composes: ${listed(onlyOurs)}.`,
      ...judge({ kind: "prims", only: "subset" }),
    });
  }
  const reshaped = [...ours.values()]
    .filter(
      (p) => theirs.has(p.path) && shape(p) !== shape(theirs.get(p.path)!),
    )
    .map(
      (p) =>
        `${p.path}: OpenUSD ${shape(theirs.get(p.path)!)}, the subset reader ${shape(p)}`,
    );
  if (reshaped.length > 0) {
    out.push({
      what: "prims",
      detail: `${reshaped.length} prims both compose differ in type or applied schemas: ${listed(reshaped)}.`,
      ...judge({ kind: "shape" }),
    });
  }

  // Errors, each side split by what a limit can explain, each part stated.
  const composed = new Set(ours.keys());
  const ourOnly = minus(subset.record.errors, openusd.record.errors);
  const ourCut = new Set(ourOnly.filter(quotesCutText).map(cutForm));
  const errorsOf = (
    only: "openusd" | "subset",
    messages: readonly string[],
    say: (n: number, explained: boolean) => string,
  ): void => {
    const verdicts = messages.map((message) =>
      judge({
        kind: "error",
        only,
        message,
        composed,
        cutTwin: only === "openusd" && ourCut.has(cutForm(message)),
      }),
    );
    for (const right of ["subset-limit", "openusd"] as const) {
      const these = messages.filter((_, i) => verdicts[i]!.right === right);
      if (these.length > 0) {
        out.push({
          what: "errors",
          detail: `${say(these.length, right === "subset-limit")}: ${listed(these)}.`,
          ...verdicts[messages.indexOf(these[0]!)]!,
        });
      }
    }
  };
  errorsOf(
    "openusd",
    minus(openusd.record.errors, subset.record.errors),
    (n) => `${n} errors only OpenUSD reports`,
  );
  errorsOf("subset", ourOnly, (n, explained) =>
    explained
      ? `${n} limit messages only the subset reader reports`
      : `${n} errors only the subset reader reports`,
  );
  return out;
}

/** One fixture's comparison. */
export interface Compared {
  readonly name: string;
  readonly openusd: OpenUsdAnswer["kind"];
  readonly differences: readonly Difference[];
}

/**
 * Composes each fixture with both readers and compares them, `parallel`
 * OpenUSD processes at a time. When `signal` aborts (a test's time running
 * out), the live children are killed, no further fixture starts, and the
 * call rejects with the signal's reason.
 */
export async function compareFixtures(
  build: string,
  fixtures: readonly Fixture[],
  {
    deadlineMs = 60_000,
    parallel = 2,
    signal,
  }: { deadlineMs?: number; parallel?: number; signal?: AbortSignal } = {},
): Promise<Compared[]> {
  const out: Compared[] = new Array(fixtures.length);
  let next = 0;
  const work = async (): Promise<void> => {
    for (let i = next++; i < fixtures.length; i = next++) {
      if (signal?.aborted) {
        return;
      }
      const fixture = fixtures[i]!;
      const theirs = await composeWithOpenUsd(build, fixture, deadlineMs, {
        signal,
      });
      if (signal?.aborted) {
        return;
      }
      const ours = await composeWithSubset(fixture);
      out[i] = {
        name: fixture.name,
        openusd: theirs.kind,
        differences: compareStages(theirs, ours),
      };
    }
  };
  await Promise.all(Array.from({ length: parallel }, work));
  signal?.throwIfAborted();
  return out;
}
