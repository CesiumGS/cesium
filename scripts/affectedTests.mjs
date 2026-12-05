#!/usr/bin/env node
// The affected-tests gate (CS-1480, CS-1549): the tests a commit's change
// reaches, instead of the whole suite (AGENTS.md, "Testing cadence").
//
//   node scripts/affectedTests.mjs [--base <ref>] [--files <file>…] [options]
//
// It takes the files changed against the base (the main branch's merge
// base by default, uncommitted and untracked files included) and runs, in
// one Vitest invocation over the `unit`, `unit-isolated` and `integration`
// projects:
//   - the tests `vitest related` finds for them, the changed test files
//     among them;
//   - the tests that scan the repository's sources (test/affected.ts,
//     SCANS), on every change, since they import nothing they check;
//   - the tests that read or run a changed file without importing it
//     (INPUTS, and the paths test/affected.ts's detector finds in them).
// The data tests (test/data) are chosen by a path rule, never by an
// environment flag: a change under packages/frames, packages/time,
// packages/crs or test/data runs the whole `npm run test:data` after the
// rest, and no other change runs a data test. A change to what the Vitest
// config imports, to a project's setup files, or to what Vitest itself
// reruns everything for (a package manifest), and the lockfile, runs the
// whole suite instead.
//
// It prints what it runs and why, and the Lab suites the change's
// rendering files call for, without running them (labAdviceOf, which a
// merge train's runner calls too: a train runs the full suite, test:data
// for frames, time or crs, and those Lab suites). A run of more than
// HEAVY_ABOVE related and input tests waits first while Dyno measures. It
// runs at a lower priority (nice 5) on two Vitest workers, since the
// machine is shared. `--plan` prints the plan and runs nothing; `--json`
// prints it as JSON.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { getPriority, setPriority } from "node:os";
import {
  dirname,
  isAbsolute,
  join,
  normalize,
  relative,
  sep,
} from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  foundInputs,
  INPUTS,
  kindUnder,
  readsRepository,
  SCANS,
} from "../test/affected.ts";
import { readUnder, testFiles } from "../test/projects.ts";
import { QUARANTINED_FILES } from "../test/quarantine.ts";
import { dynoLets } from "./stressLane.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/**
 * The most related and input-reading test files a run takes before it
 * counts as heavy work (the scans aren't counted): above it, the gate
 * waits while Dyno measures (AGENTS.md, "Testing cadence").
 */
export const HEAVY_ABOVE = 50;

/** Vitest's workers for the gate, on a shared machine (AGENTS.md, CS-1504). */
export const WORKERS = 2;

/** The Vitest projects a commit's tests run in; test/data runs on its own. */
export const PROJECTS = ["unit", "unit-isolated", "integration"];

/**
 * Changes that run the whole suite beside what Vitest's own config graph
 * names: the install's inputs, which change every package at once.
 */
export const INSTALL_TRIGGERS = [
  { glob: "pnpm-lock.yaml", why: "the lockfile" },
  { glob: "pnpm-workspace.yaml", why: "the workspace" },
];

/** Changes that run the whole `npm run test:data` (AGENTS.md). */
export const DATA_PATHS = [
  "packages/frames/**",
  "packages/time/**",
  "packages/crs/**",
  "test/data/**",
];

const CORE = "packages/core/src";

/** `glob` with each `{a,b}` written out: one glob per choice. */
function choices(glob) {
  const open = glob.indexOf("{");
  const close = open < 0 ? -1 : glob.indexOf("}", open);
  if (close < 0) {
    return [glob];
  }
  const head = glob.slice(0, open);
  const tail = glob.slice(close + 1);
  return glob
    .slice(open + 1, close)
    .split(",")
    .flatMap((choice) => choices(head + choice + tail));
}

/** Whether one path segment matches one glob segment (`*`, `?`). */
function segmentMatches(name, pattern) {
  // The usual two-pointer wildcard match: linear in the two lengths.
  let n = 0;
  let p = 0;
  let star = -1;
  let mark = 0;
  while (n < name.length) {
    if (p < pattern.length && (pattern[p] === "?" || pattern[p] === name[n])) {
      n++;
      p++;
    } else if (p < pattern.length && pattern[p] === "*") {
      star = p++;
      mark = n;
    } else if (star >= 0) {
      p = star + 1;
      n = ++mark;
    } else {
      return false;
    }
  }
  while (p < pattern.length && pattern[p] === "*") {
    p++;
  }
  return p === pattern.length;
}

/** Whether path segments from `n` on match glob segments from `p` on. */
function segmentsMatch(names, patterns, n = 0, p = 0, seen = new Set()) {
  const key = n * (patterns.length + 1) + p;
  if (seen.has(key)) {
    return false;
  }
  seen.add(key);
  if (p === patterns.length) {
    return n === names.length;
  }
  if (patterns[p] === "**") {
    // None or more whole segments.
    for (let k = n; k <= names.length; k++) {
      if (segmentsMatch(names, patterns, k, p + 1, seen)) {
        return true;
      }
    }
    return false;
  }
  return (
    n < names.length &&
    segmentMatches(names[n], patterns[p]) &&
    segmentsMatch(names, patterns, n + 1, p + 1, seen)
  );
}

/**
 * Whether `file`, from the root, fits `glob`: `*` and `?` within one
 * segment, `**` for none or more whole segments (so a trailing `/**`
 * takes the folder itself too, as Vitest's rerun triggers mean it),
 * `{a,b}` for either.
 * Plain string work, no regular expression: the globs are the gate's,
 * its lists' and Vitest's, and a path is only ever compared with them.
 */
export function fitsGlob(file, glob) {
  const names = file.split("/");
  return choices(glob).some((g) => segmentsMatch(names, g.split("/")));
}

/**
 * The parts of packages/core/src whose changes call for no Lab suite:
 * the boundary schema, the core utilities, the content sources and the
 * thread protocol, and the CPU queries. `profile/` (looks, WebGL 2 rules)
 * and `query/drawBackend.ts` can change what draws, so they aren't here.
 */
export const NON_RENDERING = [
  `${CORE}/boundary/**`,
  `${CORE}/core/**`,
  `${CORE}/source/**`,
  `${CORE}/thread/**`,
  `${CORE}/query/ellipsoidBackend.ts`,
  `${CORE}/query/frameRays.ts`,
  `${CORE}/query/geometryBackend.ts`,
  `${CORE}/query/queries.ts`,
  `${CORE}/query/terrainBackend.ts`,
];

/**
 * The Lab suites (and image checks) a rendering change calls for, by the
 * paths it touches (the dyno skill, "Which suite a change needs"). Any
 * change in packages/core/src outside NON_RENDERING calls for `parity`.
 */
export const LAB_ADVICE = [
  {
    paths: [
      `${CORE}/**/*.slang`,
      `${CORE}/shaders/**`,
      `${CORE}/render/**`,
      `${CORE}/gpu/**`,
      `${CORE}/lighting/**`,
      `${CORE}/webgl2/**`,
      "examples/**/*.slang",
    ],
    suites: [
      "parity",
      "models",
      "translucency",
      "customShader",
      "suite images",
    ],
  },
  {
    paths: [
      `${CORE}/gltf/**`,
      `${CORE}/io/gltf*.ts`,
      `${CORE}/scene/gltfModel.ts`,
      `${CORE}/scene/meshes.ts`,
    ],
    suites: ["models"],
  },
  {
    paths: [
      `${CORE}/scene/CustomShader.ts`,
      `${CORE}/scene/ShaderSwap.ts`,
      `${CORE}/scene/slang*.ts`,
    ],
    suites: ["customShader"],
  },
  { paths: [`${CORE}/scene/tileSelection.ts`], suites: ["selection"] },
  { paths: [`${CORE}/vector/**`], suites: ["tracks", "models"] },
  { paths: [`${CORE}/globe/**`], suites: ["globe", "imagery", "heights"] },
  {
    paths: [`${CORE}/streaming/**`, `${CORE}/tiles/**`],
    suites: ["tileset", "lod", "selection"],
  },
  {
    paths: [`${CORE}/atmosphere/**`],
    suites: ["sky", "atmosphere", "observer"],
  },
  {
    paths: [`${CORE}/render/post/**`, `${CORE}/scene/observer.ts`],
    suites: ["observer"],
  },
  { paths: [`${CORE}/ir/**`], suites: ["irWgsl", "irGlsl"] },
  {
    paths: [
      `${CORE}/render/view/pick*.ts`,
      `${CORE}/scene/pickWindow.ts`,
    ],
    suites: ["pickWindow", "rayIds"],
  },
  { paths: ["parity/**"], suites: ["parity"] },
];

/** The parity harnesses with a page of their own under parity/. */
const PARITY_PAGES = [
  "models",
  "globe",
  "imagery",
  "translucency",
  "customShader",
  "tracks",
  "rayIds",
  "pickWindow",
  "heights",
  "tileset",
  "lod",
  "selection",
];

/**
 * The Lab suites `changed` calls for, each with the files that call for
 * it. A commit's gate prints them; a merge train's runner runs them.
 */
export function labAdviceOf(changed) {
  const lab = new Map();
  const call = (suite, file) =>
    lab.set(suite, [...new Set([...(lab.get(suite) ?? []), file])]);
  for (const file of changed) {
    for (const advice of LAB_ADVICE) {
      if (advice.paths.some((p) => fitsGlob(file, p))) {
        advice.suites.forEach((suite) => call(suite, file));
      }
    }
    if (
      fitsGlob(file, `${CORE}/**`) &&
      !NON_RENDERING.some((p) => fitsGlob(file, p))
    ) {
      call("parity", file);
    }
    const page = /^parity\/([^/.]+)\./.exec(file)?.[1];
    if (page && PARITY_PAGES.includes(page)) {
      call(page, file);
    }
  }
  return [...lab].map(([suite, because]) => ({ suite, because }));
}

const USAGE = [
  "usage: node scripts/affectedTests.mjs [--base <ref>] [--files <file>…] [options]",
  "options: --plan, --json, --heavy-above <n>, --max-workers <n>, -- <vitest args>",
].join("\n");

/** The longest path `--files` takes. */
const MAX_PATH = 1024;

/** A path in the repository: printable characters, bounded, not above the root. */
const SAFE_PATH = new RegExp(
  `^(?!\\.\\.?(?:/|$))[\\w@+=,.~ /-]{1,${MAX_PATH}}$`,
);

/** A wrong use of the gate's arguments: exit 2, with the usage. */
export class UsageError extends Error {}

/** The gate's options from its arguments. */
export function parseArgs(argv) {
  const options = {
    base: undefined,
    files: undefined,
    plan: false,
    json: false,
    heavyAbove: HEAVY_ABOVE,
    maxWorkers: WORKERS,
    vitest: [],
  };
  const value = (flag, v) => {
    if (v === undefined || v.startsWith("--")) {
      throw new UsageError(`${flag} takes a value\n${USAGE}`);
    }
    return v;
  };
  const whole = (flag, v) => {
    if (!/^\d+$/.test(v ?? "")) {
      throw new UsageError(
        `${flag} takes a whole number, not "${v ?? ""}"\n${USAGE}`,
      );
    }
    return Number(v);
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") {
      options.vitest = argv.slice(i + 1);
      break;
    } else if (arg === "--files") {
      options.files = [];
      while (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
        options.files.push(argv[++i]);
      }
    } else if (arg === "--base") {
      options.base = value(arg, argv[++i]);
    } else if (arg === "--plan") {
      options.plan = true;
    } else if (arg === "--json") {
      options.json = true;
    } else if (arg === "--heavy-above") {
      options.heavyAbove = whole(arg, argv[++i]);
    } else if (arg === "--max-workers") {
      options.maxWorkers = whole(arg, argv[++i]);
    } else {
      throw new UsageError(`unknown argument "${arg}"\n${USAGE}`);
    }
  }
  if (options.files && options.base !== undefined) {
    throw new UsageError(
      `--files and --base each name the change; give one\n${USAGE}`,
    );
  }
  if (options.files?.length === 0) {
    throw new UsageError(`--files takes files\n${USAGE}`);
  }
  if (options.files) {
    options.files = options.files.map((f) => {
      const path = normalize(isAbsolute(f) ? relative(ROOT, f) : f)
        .split(sep)
        .join("/");
      if (!SAFE_PATH.test(path)) {
        throw new UsageError(
          `--files takes paths in the repository (at most ${MAX_PATH} characters, no control characters), not "${path.slice(0, 80)}"\n${USAGE}`,
        );
      }
      return path;
    });
  }
  return options;
}

const git = (root, args) =>
  execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

const lines = (text) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

/**
 * Refuses a `--files` path that is neither in the working tree nor in git
 * at HEAD (a deleted file is in git, and its importers still run).
 */
export function checkFiles(root, files) {
  const unknown = files.filter((f) => {
    if (existsSync(join(root, f))) {
      return false;
    }
    try {
      git(root, ["cat-file", "-e", `HEAD:${f}`]);
      return false;
    } catch {
      return true;
    }
  });
  if (unknown.length) {
    throw new UsageError(
      `--files names what is neither in the tree nor in git: ${unknown.join(", ")}\n${USAGE}`,
    );
  }
}

/** The main branch, from the tracker's policy, or `main`. */
export function mainBranch(root) {
  try {
    const policy = JSON.parse(
      readFileSync(join(root, ".human-in-the-lead", "policy.json"), "utf8"),
    );
    return typeof policy.main_branch === "string" ? policy.main_branch : "main";
  } catch {
    return "main";
  }
}

/**
 * A commit's changed files: the working tree against the merge base of
 * `base` and HEAD, both sides of a rename, untracked files included.
 */
export function commitChanges(root, base) {
  const from = git(root, ["merge-base", base, "HEAD"]).trim();
  return [
    ...new Set([
      ...lines(git(root, ["diff", "--name-only", "--no-renames", from])),
      ...lines(git(root, ["ls-files", "--others", "--exclude-standard"])),
    ]),
  ].sort();
}

/**
 * INPUTS with the inputs the detector finds for each test (foundInputs)
 * merged in, one entry a file. A test in `scans` needs none.
 */
export function mergeInputs(hand, found, scans = SCANS) {
  const scanned = new Set(scans.map((s) => s.file));
  const out = new Map();
  for (const i of [...hand, ...found]) {
    if (scanned.has(i.file)) {
      continue;
    }
    const known = out.get(i.file);
    out.set(
      i.file,
      known
        ? { ...known, inputs: [...new Set([...known.inputs, ...i.inputs])] }
        : { ...i },
    );
  }
  return [...out.values()];
}

/**
 * The change that runs the whole suite, if any: a file a trigger names
 * (`file`), or one a trigger's glob fits (`glob`).
 */
export function fullSuiteTrigger(changed, triggers) {
  for (const file of changed) {
    const rule = triggers.find((t) =>
      t.file !== undefined
        ? t.file === file
        : fitsGlob(file, t.glob),
    );
    if (rule) {
      return { file, why: rule.why };
    }
  }
  return null;
}

/**
 * What a commit's gate runs, and why. `related` gives the test files
 * `vitest related` finds for the changed files (it isn't called for the
 * full suite or an empty change); `triggers` are the changes that run the
 * whole suite (vitestGraph's, beside INSTALL_TRIGGERS). Quarantined files
 * never run (test/quarantine.ts), and a data test (test/data) never runs
 * in the first run: `data` says whether the whole `npm run test:data`
 * follows, which it does when a change falls under DATA_PATHS (`because`).
 * Nothing else runs one.
 */
export async function planOf({
  changed,
  related,
  triggers = INSTALL_TRIGGERS,
  scans = SCANS,
  inputs = INPUTS,
  quarantined = QUARANTINED_FILES,
  heavyAbove = HEAVY_ABOVE,
}) {
  const dataChanges = changed.filter((f) =>
    DATA_PATHS.some((p) => fitsGlob(f, p)),
  );
  const data = { run: dataChanges.length > 0, because: dataChanges };
  const lab = labAdviceOf(changed);
  const full = fullSuiteTrigger(changed, triggers);
  if (full) {
    return { changed, empty: false, full, files: [], heavy: true, data, lab };
  }
  const out = new Map();
  const counted = new Set();
  const add = (file, why, count) => {
    if (quarantined.includes(file) || file.startsWith("test/data/")) {
      return;
    }
    out.set(file, [...(out.get(file) ?? []), why]);
    if (count) {
      counted.add(file);
    }
  };
  if (changed.length > 0) {
    const changedSet = new Set(changed);
    for (const file of await related(changed)) {
      add(
        file,
        changedSet.has(file) ? "changed" : "reached by the changed files' imports",
        true,
      );
    }
  }
  for (const s of scans) {
    add(s.file, `scans the repository: ${s.why}`, false);
  }
  for (const i of inputs) {
    const hit = changed.find((f) => i.inputs.some((g) => fitsGlob(f, g)));
    if (hit) {
      add(i.file, `reads ${hit}: ${i.why}`, true);
    }
  }
  const files = [...out]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([file, why]) => ({ file, why }));
  return {
    changed,
    empty: changed.length === 0,
    full: null,
    files,
    heavy: counted.size > heavyAbove,
    data,
    lab,
  };
}

/** A path from the root, with forward slashes. */
const fromRoot = (root, file) => relative(root, file).split(sep).join("/");

/** Relative value imports in a module's text. */
const RELATIVE_IMPORT =
  /(?:^|\n)\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+["'](\.[^"']+)["']|(?:^|\n)\s*import\s+["'](\.[^"']+)["']/g;

/** A reader of the files under `root`: their text, or undefined. */
const readText = (root) => (path) => {
  try {
    return readFileSync(join(root, path), "utf8");
  } catch {
    return undefined;
  }
};

/** The extensions a relative import may leave off, in the order tried. */
const EXTENSIONS = ["", ".ts", ".mts", ".tsx", ".js", ".mjs", "/index.ts"];

/**
 * `files` and the relative modules they import, wherever they land in the
 * repository, from the root. `read` gives a file's text, or undefined when
 * there is none. A setup file that imports a helper outside test/ is
 * followed; a bare or aliased import (a package) isn't, since it isn't a
 * file of ours, and the packages' own tests reach it through `related`.
 */
export function closureUnder(root, files, read = readText(root)) {
  const seen = new Set(files);
  const queue = [...files];
  for (let i = 0; i < queue.length; i++) {
    const text = read(queue[i]);
    if (text === undefined) {
      continue;
    }
    for (const m of text.matchAll(RELATIVE_IMPORT)) {
      const base = normalize(join(dirname(queue[i]), m[1] ?? m[2]))
        .split(sep)
        .join("/");
      const to = EXTENSIONS.map((e) => base + e).find(
        (c) => !c.startsWith("..") && read(c) !== undefined,
      );
      if (to && !seen.has(to)) {
        seen.add(to);
        queue.push(to);
      }
    }
  }
  return [...seen].sort();
}

/**
 * The setup files of Vitest's projects, from the root: each project's
 * `setupFiles` and `globalSetup`, whatever their form (a path, or a list
 * of paths). Files outside the repository are left out.
 */
export function setupPathsOf(configs, inside) {
  return configs
    .flatMap((config) => [
      ...[config.setupFiles ?? []].flat(),
      ...[config.globalSetup ?? []].flat(),
    ])
    .filter((file) => typeof file === "string")
    .map(inside)
    .filter(Boolean);
}

/**
 * Vitest's own view of the tree, from one Vitest instance on the
 * repository's config: the changes that rerun everything (what the
 * config imports, each project's setup files and the modules they
 * import, Vitest's rerun triggers) and `related`, the test files Vitest's
 * module graph reaches from changed files, in PROJECTS. Close it when done.
 */
export async function vitestGraph(root) {
  // As the Vitest command line does, so the config sorts the projects.
  process.env.VITEST ??= "true";
  const { createVitest } = await import("vitest/node");
  const vitest = await createVitest(
    "test",
    { watch: false, reporters: [], project: PROJECTS },
    { logLevel: "error" },
  );
  const inside = (file) => {
    const path = fromRoot(root, file);
    return path.startsWith("..") || path.includes("node_modules/")
      ? undefined
      : path;
  };
  const configured = (vitest.vite.config.configFileDependencies ?? [])
    .map(inside)
    .filter(Boolean);
  const setups = closureUnder(
    root,
    setupPathsOf(
      vitest.projects.map((p) => p.config),
      inside,
    ),
  );
  const triggers = [
    ...configured.map((file) => ({
      file,
      why: "imported by the Vitest config",
    })),
    ...setups.map((file) => ({ file, why: "a test project's setup" })),
    ...(vitest.config.forceRerunTriggers ?? []).map((glob) => ({
      glob,
      why: `one of Vitest's rerun triggers (${glob})`,
    })),
    ...INSTALL_TRIGGERS,
  ];
  return {
    triggers,
    related: async (files) => {
      vitest.config.related = files.map((f) => join(root, f));
      const specs = await vitest.specifications.getRelevantTestSpecifications();
      return [...new Set(specs.map((s) => fromRoot(root, s.moduleId)))].sort();
    },
    close: () => vitest.close(),
  };
}

/** The plan in words: what runs, and why. */
export function describePlan(plan, { heavyAbove = HEAVY_ABOVE } = {}) {
  const out = [];
  out.push(
    `affected tests: the change touches ${plan.changed.length} file${plan.changed.length === 1 ? "" : "s"}`,
  );
  if (plan.empty) {
    out.push("the change touches nothing against its base: the scans alone");
  }
  if (plan.full) {
    out.push(`the full suite: ${plan.full.file} is ${plan.full.why}`);
  } else if (plan.files.length === 0) {
    out.push("no test files");
  } else {
    out.push(
      `${plan.files.length} test file${plan.files.length === 1 ? "" : "s"}${plan.heavy ? ` (more than ${heavyAbove} related and input tests: heavy work)` : ""}:`,
    );
    for (const f of plan.files) {
      out.push(`  ${f.file}: ${f.why.join("; ")}`);
    }
  }
  if (plan.data.run) {
    out.push(
      `then the whole npm run test:data (it needs the setup store): ${plan.data.because[0]} is in packages/frames, packages/time, packages/crs or test/data`,
    );
  }
  if (plan.lab.length) {
    out.push("the Lab, not run here (gpu lock; the dyno skill says how):");
    for (const l of plan.lab) {
      const command =
        l.suite === "suite images" ? "dyno suite images" : `dyno lab ${l.suite}`;
      out.push(
        `  ${command}: ${l.because[0]}${l.because.length > 1 ? ` and ${l.because.length - 1} more` : ""}`,
      );
    }
  }
  return out.join("\n");
}

/** How often, and how many times, the gate asks Dyno whether a measurement runs. */
const DYNO_POLL_MS = 30_000;
const DYNO_POLLS = 240;

/** Waits while Dyno measures or waits to (AGENTS.md, "Testing cadence"). */
async function waitForDyno() {
  for (let i = 0; i < DYNO_POLLS; i++) {
    let answer;
    let unreadable = "";
    try {
      answer = JSON.parse(
        execFileSync(
          process.execPath,
          [join(ROOT, "bench", "dyno.mjs"), "status", "--json"],
          { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
        ),
      );
    } catch (error) {
      unreadable =
        error instanceof Error ? error.message.split("\n")[0] : String(error);
    }
    if (dynoLets(answer)) {
      return;
    }
    if (i % 10 === 0) {
      console.log(
        `affected tests: Dyno says ${answer?.state ?? `nothing readable (${unreadable})`}; waiting for its measurement`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, DYNO_POLL_MS));
  }
  throw new Error(
    `Dyno didn't let heavy work start in ${(DYNO_POLLS * DYNO_POLL_MS) / 60_000} minutes; nothing ran`,
  );
}

/** Runs `command` with `args` in the root; resolves to its exit code. */
function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: ROOT, stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
}

/**
 * nice 5 from the start: the graph's build and Vitest's workers inherit
 * it. Only ever lowers the priority: raising it back needs privileges.
 */
function lowerPriority() {
  if (getPriority() < 5) {
    setPriority(5);
  }
}

/**
 * The gate. `deps` stand in for what touches the machine, for the test:
 * `run` starts a process (command, arguments; resolves to its exit code),
 * `graph` is vitestGraph's answer, `wait` is the wait for Dyno and `nice`
 * lowers the process's priority.
 */
export async function main(
  argv = process.argv.slice(2),
  {
    run: start = run,
    graph: makeGraph = () => vitestGraph(ROOT),
    wait = waitForDyno,
    nice = lowerPriority,
  } = {},
) {
  const options = parseArgs(argv);
  if (options.files) {
    checkFiles(ROOT, options.files);
  }
  nice();
  const changed =
    options.files ?? commitChanges(ROOT, options.base ?? mainBranch(ROOT));
  const found = readsRepository(
    testFiles(ROOT),
    readUnder(ROOT),
    kindUnder(ROOT),
  );
  const graph = await makeGraph();
  let plan;
  try {
    plan = await planOf({
      changed,
      related: graph.related,
      triggers: graph.triggers,
      inputs: mergeInputs(INPUTS, foundInputs(found, kindUnder(ROOT))),
      heavyAbove: options.heavyAbove,
    });
  } finally {
    await graph.close();
  }
  console.log(
    options.json ? JSON.stringify(plan, null, 1) : describePlan(plan, options),
  );
  if (
    options.plan ||
    (!plan.full && plan.files.length === 0 && !plan.data.run)
  ) {
    return 0;
  }
  if (plan.heavy || plan.data.run) {
    await wait();
  }
  const vitest = join(ROOT, "node_modules", "vitest", "vitest.mjs");
  const projects = PROJECTS.flatMap((p) => ["--project", p]);
  let code = 0;
  if (plan.full || plan.files.length > 0) {
    code = await start(process.execPath, [
      vitest,
      "run",
      ...projects,
      `--maxWorkers=${options.maxWorkers}`,
      ...options.vitest,
      ...(plan.full ? [] : plan.files.map((f) => f.file)),
    ]);
  }
  if (plan.data.run) {
    const data = await start("npm", [
      "run",
      "test:data",
      "--",
      `--maxWorkers=${options.maxWorkers}`,
    ]);
    code ||= data;
  }
  return code;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      console.error(
        `affected tests: ${error instanceof Error ? error.message : String(error)}`,
      );
      process.exit(error instanceof UsageError ? 2 : 1);
    },
  );
}
