// The Docs page's export (CS-1145): the handbook's tabs as one self-contained
// HTML page, built on demand for readers outside Dyno. `dyno docs export` and
// the Docs page's Export button both come here.
//
// Steps: regenerate the figures from their sources (scripts/handbookData.mjs),
// build the one file (handbook/vite.config.ts, which refuses a page that holds
// a secret, an absolute home path or an image it needs beside it), then run
// `hitld publish check` on it, which refuses a file that holds a term from
// the private list. A page that fails any step is deleted, never offered.
// The page is built into `dist/staging/` and moves out only after the check.
// A page built with `skipCheck` goes to `dist/unchecked/`, which the Docs
// page never lists, so an unchecked page is never offered as a checked one.
//
// Heavy work: it is refused while `dyno status` says a measurement runs or
// waits, and every step runs under `nice -n 5` (AGENTS.md).
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { binCommand } from "../../scripts/release/nodeTools.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** What an exported file is called: the date and commit it was built from. */
export const EXPORT_NAME = /^cesium-2\.0-handbook-[0-9-]+-[0-9a-f]+(?:-dirty)?\.html$/;

/** Where exports go (gitignored). */
export const exportsDirectory = (root = ROOT) => join(root, "handbook", "dist");

/** Where a page built without the check goes. */
export const uncheckedDirectory = (root = ROOT) =>
  join(exportsDirectory(root), "unchecked");

/** Heavy work was refused: a measurement runs or waits. */
export class DocsRefused extends Error {}

/**
 * Why heavy work should wait, or undefined when the machine is free of
 * measurements: `dyno status` says busy or waiting-for-quiet.
 */
export async function heavyWorkRefusal({ env = process.env } = {}) {
  const { measureStatus } = await import("./commands/measure.mjs");
  let state;
  try {
    ({ state } = measureStatus({ env }));
  } catch {
    // The state can't be read (a runner with no measurement store): nothing
    // is measuring there.
    return undefined;
  }
  return state === "quiet"
    ? undefined
    : `A measurement ${state === "busy" ? "is running" : "is waiting for a quiet machine"}, so a build waits (dyno status says ${state}). Try again when it is done.`;
}

/**
 * This process's environment without what a package manager or a shell leaves
 * for the programs it starts (npm's settings, NODE_PATH, the directory it was
 * started from): a server started through npx carries them, and a page built
 * with them in reach can end up holding this machine's paths, which the build
 * refuses. The export reads nothing from them.
 */
function cleanEnv() {
  const dropped = new Set(["NODE", "NODE_PATH", "INIT_CWD", "EDITOR", "COLOR"]);
  const env = {};
  for (const [name, value] of Object.entries(process.env)) {
    // A Vite dev server sets NODE_ENV for itself; a production build must not
    // inherit it (a development build holds this machine's paths).
    if (!/^npm_/i.test(name) && !dropped.has(name) && name !== "NODE_ENV") {
      env[name] = value;
    }
  }
  return { ...env, NODE_ENV: "production" };
}

/** A line without the terminal's color codes. */
const stripColor = (line) =>
  // eslint-disable-next-line no-control-regex
  line.replace(/\u001b\[[0-9;]*m/g, "");

/**
 * The program and arguments to start: `file args`, under `nice -n 5` where
 * there is a `nice` (not Windows), so a build doesn't take the machine from
 * other work. No shell is involved: since Node's April 2024 security releases
 * (CVE-2024-27980) Windows refuses to start a `.cmd` file (`npx.cmd`) without
 * one, so every program here is `node` or
 * a real executable, never a `.cmd`.
 */
export function commandFor(file, args, { nice = false, platform = process.platform } = {}) {
  return nice && platform !== "win32"
    ? { file: "nice", args: ["-n", "5", file, ...args] }
    : { file, args };
}

/**
 * `hitld publish check --file <page>`, as `node <hitld's script> …`: the
 * command line's own script, found through the package that holds it, so
 * neither `npx` nor `npx.cmd` is started and no shell parses an argument.
 * Fails saying how to install it where the package isn't there.
 */
export function hitldCheckCommand(
  page,
  { root = ROOT, node = process.execPath } = {},
) {
  return binCommand(
    root,
    "human-in-the-lead",
    "hitld",
    ["publish", "check", "--file", page],
    node,
  );
}

/** Runs a program, passing each output line on; resolves with its output. */
function run(file, args, { cwd, onLine, env, nice = false }) {
  return new Promise((resolve, reject) => {
    const command = commandFor(file, args, { nice });
    const child = spawn(command.file, command.args, {
      cwd,
      env: { ...cleanEnv(), ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let pending = "";
    const take = (chunk) => {
      const text = String(chunk);
      out += text;
      pending += text;
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) {
        const plain = stripColor(line);
        if (plain.trim()) {
          onLine?.(plain);
        }
      }
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    child.on("error", reject);
    child.on("close", (code) => {
      if (stripColor(pending).trim()) {
        onLine?.(stripColor(pending));
      }
      if (code === 0) {
        resolve(out);
      } else {
        reject(new Error(`${file} ${args.join(" ")} exited with ${code}`));
      }
    });
  });
}

/**
 * Regenerates the handbook's figures from their sources
 * (scripts/handbookData.mjs), under `nice -n 5`. `full` includes the library
 * build, which a checkout needs once; without it the last build's sizes stay.
 */
export function regenerateFigures({
  root = ROOT,
  full = true,
  requireFont = false,
  onLine,
} = {}) {
  return run(
    process.execPath,
    [
      join(root, "scripts", "handbookData.mjs"),
      ...(full ? [] : ["--no-bundles"]),
      // Only the exported page needs the font: Dyno's Docs page doesn't.
      ...(requireFont ? ["--require-font"] : []),
    ],
    { cwd: root, onLine, nice: true },
  );
}

/**
 * Builds the export. Resolves with { file, name, bytes, check }; rejects with
 * the failing step's message (and no file left behind).
 */
export async function exportDocs({
  root = ROOT,
  onLine,
  buildOnly = false,
} = {}) {
  const refusal = await heavyWorkRefusal();
  if (refusal) {
    throw new DocsRefused(refusal);
  }
  const dist = exportsDirectory(root);
  const node = process.execPath;
  onLine?.("figures: regenerating from their sources");
  await regenerateFigures({ root, onLine, requireFont: true });
  const vite = join(
    dirname(createRequire(join(root, "package.json")).resolve("vite/package.json")),
    "bin",
    "vite.js",
  );
  // The build writes into a staging folder the Docs page never lists, so a page
  // is offered only after the check, whatever happens in between.
  const staging = join(dist, "staging");
  rmSync(staging, { recursive: true, force: true });
  onLine?.("page: building the one file");
  await run(
    node,
    [
      vite,
      "build",
      "--config",
      join(root, "handbook", "vite.config.ts"),
      "--outDir",
      staging,
      "--emptyOutDir",
      "true",
    ],
    { cwd: root, onLine, nice: true },
  );
  const built = readdirSync(staging)
    .filter((n) => EXPORT_NAME.test(n))
    .map((n) => ({ n }))[0];
  if (!built) {
    throw new Error("the build wrote no page");
  }
  const file = join(staging, built.n);
  if (buildOnly) {
    // Never beside the checked pages: the Docs page offers those.
    const held = uncheckedDirectory(root);
    mkdirSync(held, { recursive: true });
    const moved = join(held, built.n);
    renameSync(file, moved);
    rmSync(staging, { recursive: true, force: true });
    return {
      file: moved,
      name: built.n,
      bytes: statSync(moved).size,
      check: null,
    };
  }
  onLine?.("check: hitld publish check, for anything private");
  let check;
  try {
    const command = hitldCheckCommand(file, { root });
    const out = await run(command.file, command.args, {
      cwd: root,
      nice: true,
    });
    check = JSON.parse(out);
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    throw new Error(
      `hitld publish check refused the page, so it was deleted: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  if (!check.ok) {
    rmSync(staging, { recursive: true, force: true });
    throw new Error(
      `hitld publish check refused the page, so it was deleted: ${check.message ?? "see hitld's output"}`,
    );
  }
  // `hitld publish check` passes when it has no private terms to check against
  // (a machine without the list): that is no check, so the page isn't offered.
  if (!(check.private_terms > 0)) {
    const held = uncheckedDirectory(root);
    mkdirSync(held, { recursive: true });
    const moved = join(held, built.n);
    renameSync(file, moved);
    rmSync(staging, { recursive: true, force: true });
    return {
      file: moved,
      name: built.n,
      bytes: statSync(moved).size,
      check: null,
      unchecked: "hitld has no private terms here, so nothing was checked",
    };
  }
  // Checked: now it may be offered.
  const offered = join(dist, built.n);
  renameSync(file, offered);
  rmSync(staging, { recursive: true, force: true });
  return {
    file: offered,
    name: built.n,
    bytes: statSync(offered).size,
    check: { ok: true, message: check.message },
  };
}

/** The exports on disk, newest first. */
export function listExports(root = ROOT) {
  const dist = exportsDirectory(root);
  if (!existsSync(dist)) {
    return [];
  }
  return readdirSync(dist)
    .filter((n) => EXPORT_NAME.test(n))
    .map((name) => {
      const s = statSync(join(dist, name));
      return { name, bytes: s.size, at: s.mtime.toISOString() };
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}
