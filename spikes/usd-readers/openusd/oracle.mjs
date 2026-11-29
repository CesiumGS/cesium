// CS-914's test oracle, one stage per process: composes a stage with
// OpenUSD 26.11.1 in WebAssembly (the openusd_oracle build in the setup
// store, made by build.sh) and prints what it found as one line of JSON.
// spikes/usd-readers/oracle.ts starts it and kills it at a deadline, since a
// running composition can't be interrupted. Nothing here ships.
//
//   node oracle.mjs <openusd_oracle.js> <deadline in ms>
//
// It limits itself too, so it is never left running: a watchdog thread,
// started before anything else, kills the process (SIGKILL) at the deadline
// plus SLACK_MS, or as soon as its parent goes away. The main thread can't
// do either while OpenUSD composes, synchronously, in WebAssembly.
//
// Its input is one line of JSON, {"root": "...", "files": [[path, length],
// ...]}, then each file's bytes in that order.
//
// Once OpenUSD has composed the stage, before it is described, it writes
// {"composed": <prims>, "ms": <milliseconds>} as a line on stderr, so a
// deadline that falls while describing can say composition finished.
//
// It prints one of:
//   { "kind": "composed", "record": StageRecord }
//   { "kind": "refused", "errors": [...] }        OpenUSD didn't open the stage
//   { "kind": "crashed", "detail": "...", "printed": [...] }

import { buffer } from "node:stream/consumers";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";

/** How long past its deadline the process lets itself run before it kills itself. */
const SLACK_MS = 2000;
/** How often the watchdog checks that its parent is still there. */
const WATCH_MS = 250;

// The watchdog: a thread of its own, so it runs while the main thread is
// inside OpenUSD. A parent that exits leaves the process to another parent
// (launchd or init), which changes process.ppid. The parent is read here,
// first thing, so one that is gone before the thread starts is noticed too.
const parent = process.ppid;
const deadlineMs = Number(process.argv[3]);
const watchdog = new Worker(
  `const { workerData } = require("node:worker_threads");
const end = Date.now() + workerData.limitMs;
setInterval(() => {
  if (process.ppid !== workerData.parent || Date.now() >= end) {
    process.kill(process.pid, "SIGKILL");
  }
}, workerData.watchMs);`,
  {
    eval: true,
    workerData: {
      parent,
      limitMs:
        Number.isFinite(deadlineMs) && deadlineMs > 0
          ? deadlineMs + SLACK_MS
          : 60_000,
      watchMs: WATCH_MS,
    },
  },
);
watchdog.unref();

/** Only the last lines OpenUSD prints are kept, for a crash's message. */
const KEEP = 40;
/** Where the stage's layers go in OpenUSD's in-memory file system. */
const DATA = "/data/";

const printed = [];
const keep = (t) => {
  printed.push(String(t));
  if (printed.length > KEEP) {
    printed.shift();
  }
};

/** Paths as the subset reader names them: relative to the stage's files, not to OpenUSD's file system. */
const local = (s) => s.replaceAll(DATA, "");

function done(answer) {
  process.stdout.write(`${JSON.stringify(answer)}\n`, () => process.exit(0));
}

try {
  const modulePath = process.argv[2];
  if (!modulePath) {
    throw new Error(
      "usage: node oracle.mjs <openusd_oracle.js> <deadline in ms>",
    );
  }
  const input = await buffer(process.stdin);
  const newline = input.indexOf(10);
  const request = JSON.parse(input.subarray(0, newline).toString());
  const factory = (await import(pathToFileURL(modulePath).href)).default;
  // Before OpenUSD's static constructors: Plug finds the plugInfo files the
  // build embedded under /usd only through PXR_PLUGINPATH_NAME, and its
  // temporary folder must exist for a crash report (as the Lab's worker).
  const M = await factory({
    print: keep,
    printErr: keep,
    preRun: [
      (m) => {
        m.ENV["PXR_PLUGINPATH_NAME"] = "/usd/";
        m.FS.mkdirTree("/var/tmp");
      },
    ],
  });
  let offset = newline + 1;
  for (const [key, length] of request.files) {
    const at = key.lastIndexOf("/");
    if (at > 0) {
      M.FS.mkdirTree(DATA + key.slice(0, at));
    }
    M.FS.writeFile(DATA + key, input.subarray(offset, offset + length));
    offset += length;
  }
  const started = performance.now();
  const prims = M.ccall("cs_open", "number", ["string"], [DATA + request.root]);
  process.stderr.write(
    `${JSON.stringify({ composed: prims, ms: performance.now() - started })}\n`,
  );
  const described = JSON.parse(M.UTF8ToString(M._cs_describe()));
  const errors = (described.errors ?? []).map(local);
  if (prims < 0) {
    done({ kind: "refused", errors });
  } else {
    done({ kind: "composed", record: { ...described, errors } });
  }
} catch (error) {
  done({
    kind: "crashed",
    detail: error instanceof Error ? error.message : String(error),
    printed: printed.map(local),
  });
}
