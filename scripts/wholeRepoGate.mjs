#!/usr/bin/env node
// Whole-repository type checks and builds don't overlap (CS-1521).
//
//   node scripts/wholeRepoGate.mjs [--limit <n>] -- <command> [args…]
//   node scripts/wholeRepoGate.mjs --status
//
// A whole-repository `tsc --build`, `tsc --noEmit -p .` or `npm run build`
// takes 2 to 3 GB. This waits until fewer than `--limit` (default 1) of
// them are running on the machine, then runs the command and returns its
// exit code. Put a chain in one command: `-- sh -c "npx tsc --build && npx
// tsc --noEmit -p ."`, so the chain is one turn.
//
// There is no lock file and no lock to go stale. It reads the process list:
//   - a job running with no gate in front of it (a bare `tsc --build`, or
//     `npm run build`) counts, and the gate waits for it to end;
//   - gates take turns by their start time (the process id breaks a tie):
//     one goes ahead only when no earlier gate is waiting or running. The
//     order is total and a dead gate leaves the list, so no turn is lost and
//     none waits for a later one.
// A command a gate started is that gate's job, not another one. The
// process list is the machine's, so another worktree's job counts too.
// A type check of one package (`tsc -p packages/<name>`, scripts/typecheck.mjs)
// is not a whole-repository check and never waits.
import { spawn, execFileSync } from "node:child_process";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";

/** How many whole-repository jobs run at once. */
export const LIMIT = 1;

/** Seconds between looks at the process list while waiting. */
export const POLL_SECONDS = 15;

/**
 * What a gate starts: the launchers of builds and type checks. This guards
 * against typos, not a security control: `sh -c` and `node -e` pass it, and
 * the command is the caller's own argv.
 */
export const LAUNCHERS = ["node", "npx", "npm", "pnpm", "sh", "bash", "zsh"];

const WHOLE_PROJECTS = new Set([".", "./", "tsconfig.json", "./tsconfig.json"]);

/** `tsc` arguments → the whole-repository check they are, or null. */
function wholeTsc(args) {
  const plain = args.filter((a) => !a.startsWith("-"));
  if (args.includes("--build") || args.includes("-b")) {
    return plain.length === 0 || plain.every((a) => WHOLE_PROJECTS.has(a))
      ? "tsc --build"
      : null;
  }
  for (let i = 0; i < args.length - 1; i++) {
    if (
      (args[i] === "-p" || args[i] === "--project") &&
      WHOLE_PROJECTS.has(args[i + 1])
    ) {
      return "tsc -p .";
    }
  }
  return null;
}

/**
 * The whole-repository job a command line is, or null: "tsc --build",
 * "tsc -p ." or "build". Only the program that runs it counts (node on the
 * TypeScript compiler, npm or npx), never a shell that has the words in its
 * text, so a lock's wrapper or a chain's shell isn't mistaken for one.
 */
export function wholeRepoJob(command) {
  const words = command.trim().split(/\s+/);
  const program = basename(words[0] ?? "");
  const tscScript = (w) => /(?:^|\/)(?:tsc|tsc\.js)$/.test(w ?? "");
  if (program === "node" || /^node\d*$/.test(program)) {
    const script = words[1] ?? "";
    if (tscScript(script)) {
      return wholeTsc(words.slice(2));
    }
    return /(?:^|\/)scripts\/build\.mjs$/.test(script) ? "build" : null;
  }
  if (program === "tsc") {
    return wholeTsc(words.slice(1));
  }
  if (program === "npx" || program === "npm" || program === "pnpm") {
    const rest = words.slice(1).filter((w) => w !== "exec" && w !== "--no-install");
    if (rest[0] === "tsc") {
      return wholeTsc(rest.slice(1));
    }
    if (program !== "npx" && rest[0] === "run" && rest[1] === "build") {
      return "build";
    }
    if (program !== "npx" && rest[0] === "run" && rest[1] === "typecheck") {
      return "tsc --build";
    }
  }
  return null;
}

/** Whether a command line is a gate that runs (or waits for) a command. */
export function isGate(command) {
  const words = command.trim().split(/\s+/);
  return (
    /^node\d*$/.test(basename(words[0] ?? "")) &&
    /(?:^|\/)wholeRepoGate\.mjs$/.test(words[1] ?? "") &&
    !words.includes("--status")
  );
}

/**
 * The process list from `ps -Ao pid=,ppid=,lstart=,command=`: one
 * `{ pid, ppid, started, command }` a line, `started` in milliseconds.
 */
export function parseProcesses(text) {
  const out = [];
  for (const line of text.split("\n")) {
    const m =
      /^\s*(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4})\s+(.*)$/.exec(
        line,
      );
    if (m) {
      out.push({
        pid: Number(m[1]),
        ppid: Number(m[2]),
        started: Date.parse(m[3]),
        command: m[4],
      });
    }
  }
  return out;
}

/** The process list now. */
export function listProcesses() {
  return parseProcesses(
    execFileSync("ps", ["-Aww", "-o", "pid=,ppid=,lstart=,command="], {
      encoding: "utf8",
      env: { ...process.env, LC_ALL: "C" },
      maxBuffer: 64 * 1024 * 1024,
    }),
  );
}

/**
 * Who is in front of the gate whose process is `self`: `running`, the
 * whole-repository jobs that run with no gate (each counted once: a
 * `npm exec tsc` and its `node` child are one job), and `earlier`, the gates
 * that started before this one.
 */
export function standing(processes, self) {
  const byPid = new Map(processes.map((p) => [p.pid, p]));
  const gates = processes.filter((p) => isGate(p.command));
  const gatePids = new Set(gates.map((g) => g.pid));
  const underGate = (p) => {
    for (let q = byPid.get(p.ppid), n = 0; q && n < 64; q = byPid.get(q.ppid), n++) {
      if (gatePids.has(q.pid)) {
        return true;
      }
    }
    return false;
  };
  const jobs = processes.filter(
    (p) => p.pid !== self && wholeRepoJob(p.command) !== null && !underGate(p),
  );
  // A job whose parent is a job too is the same job.
  const running = jobs.filter((p) => {
    const parent = byPid.get(p.ppid);
    return !(parent && jobs.includes(parent));
  });
  const me = byPid.get(self);
  const key = (p) => [p.started, p.pid];
  const before = (a, b) => (a[0] !== b[0] ? a[0] < b[0] : a[1] < b[1]);
  const earlier = me
    ? gates.filter((g) => g.pid !== self && before(key(g), key(me)))
    : [];
  return { running, earlier };
}

/** Whether a process `self` runs under a gate (any ancestor is one). */
export function hasGateAncestor(processes, self) {
  const byPid = new Map(processes.map((p) => [p.pid, p]));
  let q = byPid.get(byPid.get(self)?.ppid);
  for (let n = 0; q && n < 64; q = byPid.get(q.ppid), n++) {
    if (isGate(q.command)) {
      return true;
    }
  }
  return false;
}

/** Whether the gate whose process is `self` may start (`limit` jobs at most). */
export function turn(processes, self, limit = LIMIT) {
  const { running, earlier } = standing(processes, self);
  // A gate inside a gate's command is that gate's own turn: waiting for its
  // ancestor, which waits for it, would deadlock.
  if (hasGateAncestor(processes, self)) {
    return { go: true, running: [], earlier: [] };
  }
  return {
    go: running.length + earlier.length < limit,
    running,
    earlier,
  };
}

/**
 * Waits for this gate's turn. `list`, `sleep` and `say` are replaceable;
 * the message is printed once, then again whenever who is ahead changes.
 */
export async function waitForTurn({
  self = process.pid,
  limit = LIMIT,
  list = listProcesses,
  sleep = (s) => new Promise((r) => setTimeout(r, s * 1000)),
  say = console.log,
  pollSeconds = POLL_SECONDS,
} = {}) {
  let said = "";
  let waited = 0;
  for (;;) {
    const state = turn(list(), self, limit);
    if (state.go) {
      if (waited > 0) {
        say(`whole-repository check: my turn after ${waited} s`);
      }
      return waited;
    }
    const now = `${state.running.length} running, ${state.earlier.length} waiting ahead`;
    if (now !== said) {
      say(
        `whole-repository check: waiting (${now}; at most ${limit} at once)`,
      );
      said = now;
    }
    await sleep(pollSeconds);
    waited += pollSeconds;
  }
}

function usageError(message) {
  const e = new Error(
    `${message}\nusage: node scripts/wholeRepoGate.mjs [--limit <n>] -- <command> [args…]\n       node scripts/wholeRepoGate.mjs --status`,
  );
  e.usage = true;
  return e;
}

/** The options and the command from the arguments. */
export function parseArgs(argv) {
  let limit = LIMIT;
  let status = false;
  let i = 0;
  for (; i < argv.length && argv[i] !== "--"; i++) {
    if (argv[i] === "--status") {
      status = true;
    } else if (argv[i] === "--limit") {
      const v = argv[++i];
      if (!/^[1-9]\d*$/.test(v ?? "")) {
        throw usageError(`--limit takes a whole number above 0, not "${v ?? ""}"`);
      }
      limit = Number(v);
    } else {
      throw usageError(`unknown argument ${argv[i]}`);
    }
  }
  const command = argv.slice(i + 1);
  if (!status && command.length === 0) {
    throw usageError("no command after --");
  }
  if (!status && !LAUNCHERS.includes(basename(command[0]))) {
    throw usageError(
      `the command starts with ${command[0]}, not one of ${LAUNCHERS.join(", ")}`,
    );
  }
  return { limit, status, command };
}

export async function main(argv = process.argv.slice(2), io = {}) {
  const { start = runCommand, list = listProcesses, say = console.log } = io;
  const options = parseArgs(argv);
  if (options.status) {
    const state = turn(list(), process.pid, options.limit);
    say(
      `whole-repository checks: ${state.running.length} running without a gate, ${state.earlier.length} gate(s) ahead of a new one; a new one ${state.go ? "starts at once" : "waits"} (limit ${options.limit})`,
    );
    for (const p of state.running) {
      say(`  running: pid ${p.pid} ${wholeRepoJob(p.command)}`);
    }
    for (const p of state.earlier) {
      say(`  gate: pid ${p.pid}`);
    }
    return 0;
  }
  await waitForTurn({ ...io, limit: options.limit });
  return start(options.command);
}

function runCommand(command) {
  return new Promise((resolve) => {
    const child = spawn(command[0], command.slice(1), { stdio: "inherit" });
    child.on("error", (e) => {
      console.error(`whole-repository check: ${e.message}`);
      resolve(127);
    });
    child.on("close", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(error?.usage ? 2 : 1);
    },
  );
}
