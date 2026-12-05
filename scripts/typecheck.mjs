#!/usr/bin/env node
// The per-package type check for an executor's round (CS-1521): it checks
// what a change reaches, not the whole repository.
//
//   node scripts/typecheck.mjs [--base <ref>] [--files <file>…] [--plan] [--json]
//
// It takes the files changed against the base (the main branch's merge
// base by default, uncommitted and untracked files included, the same as
// the affected-tests gate) and checks, one after another:
//   - each package a changed file is in, and each package that depends on
//     it, directly or not (the `dependencies` in each package.json, the
//     graph test/importBoundary.test.ts reads);
//   - the handbook, through its own project, when a file under handbook/ changed;
//   - the changed files of the root project's own code (bench, lab, demo,
//     parity, spikes, test and the few scripts and vite.config.ts its
//     tsconfig.json includes), as one project of just those files, with the
//     ambient declarations the root project includes.
// It prints each check and why. A package is checked as source, with its
// siblings resolved through the `@cesium/source` condition as the root
// project does, so nothing has to be built first. One check runs at a time:
// the memory of an executor's round is the largest single check, not a sum.
// The whole-repository `tsc --noEmit -p .` and `tsc --build` run in the merge
// train, behind scripts/wholeRepoGate.mjs (AGENTS.md, "Testing cadence").
//
// A change to tsconfig.base.json, the root tsconfig.json or any package's
// tsconfig.json can change every project: it checks all packages (not the
// root project or the handbook). A change to a package's package.json checks
// that package and its dependents only, never all packages. A change it names no project for
// (docs, shaders, work items, scripts the root project leaves out) checks
// nothing and says so. `--plan` prints the plan and runs nothing.
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { getPriority, setPriority } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  checkFiles,
  commitChanges,
  mainBranch,
  UsageError,
} from "./affectedTests.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** Where the generated configs live: inside node_modules, so no commit takes them. */
export const CONFIG_DIR = join("node_modules", ".cache", "cesium-typecheck");

/**
 * A declaration file written beside the config of the root project's
 * changed files. The whole project gets Node's types from the files that
 * import Vite, whose declarations reference them; a few changed files alone
 * don't, and @types/node isn't at the root of the install.
 */
export const NODE_TYPES_SHIM = 'import type {} from "vite";\n';

/** The extensions a type check reads (a package's JSON modules too). */
const TS_FILE = /\.(?:[cm]?ts|tsx)$/;
const PACKAGE_FILE = /\.(?:[cm]?ts|tsx|json)$/;

export const USAGE = `usage: node scripts/typecheck.mjs [--base <ref>] [--files <file>…] [--plan] [--json]`;

/**
 * The packages in `packages/`, from each package.json: name, directory and
 * the sibling packages it depends on (`dependencies`, as the import
 * boundary test reads them).
 */
export function readPackages(
  root,
  { list = (d) => readdirSync(d), read = (p) => readFileSync(p, "utf8") } = {},
) {
  const found = [];
  for (const dir of list(join(root, "packages")).sort()) {
    let json;
    try {
      json = JSON.parse(read(join(root, "packages", dir, "package.json")));
    } catch {
      continue;
    }
    if (typeof json.name === "string") {
      found.push({
        name: json.name,
        dir: `packages/${dir}`,
        dependencies: Object.keys(json.dependencies ?? {}),
      });
    }
  }
  const names = new Set(found.map((p) => p.name));
  return found.map((p) => ({
    ...p,
    dependencies: p.dependencies.filter((d) => names.has(d)),
  }));
}

/** `names` and every package that depends on one of them, directly or not. */
export function withDependents(packages, names) {
  const reached = new Map(names.map((n) => [n, null]));
  for (let grew = true; grew; ) {
    grew = false;
    for (const pkg of packages) {
      if (reached.has(pkg.name)) {
        continue;
      }
      const via = pkg.dependencies.find((d) => reached.has(d));
      if (via !== undefined) {
        reached.set(pkg.name, via);
        grew = true;
      }
    }
  }
  return reached;
}

/** The files a root project's `include` list names, by directory or file. */
function underInclude(file, include) {
  return include.some((entry) => file === entry || file.startsWith(`${entry}/`));
}

/** Inputs that change every project at once. */
const EVERY_PROJECT = [
  { test: (f) => f === "tsconfig.base.json", why: "tsconfig.base.json" },
  { test: (f) => f === "tsconfig.json", why: "the root tsconfig.json" },
  {
    test: (f) => /^packages\/[^/]+\/tsconfig\.json$/.test(f),
    why: "a package's tsconfig.json",
  },
];

/**
 * What to check for the changed files `changed` (paths from the root):
 * `{ checks, skipped, all }`. A check is `{ kind, name, files?, why }`;
 * `skipped` is the changed files no project names, `all` why every
 * package is checked, when it is.
 *
 * @param {object} input
 * @param {string[]} input.changed
 * @param {Array<{name: string, dir: string, dependencies: string[]}>} input.packages
 * @param {string[]} input.rootInclude The root tsconfig.json's `include`.
 * @param {(file: string) => boolean} [input.exists] A changed file that is gone isn't checked.
 */
export function planOf({
  changed,
  packages,
  rootInclude,
  exists = () => true,
}) {
  const touched = new Map();
  const allWhy = new Set();
  const handbook = [];
  const rootFiles = [];
  const skipped = [];
  for (const file of changed) {
    const every = EVERY_PROJECT.find((e) => e.test(file));
    if (every) {
      allWhy.add(every.why);
    }
    const pkg = packages.find((p) => file.startsWith(`${p.dir}/`));
    if (pkg && PACKAGE_FILE.test(file)) {
      touched.set(pkg.name, [...(touched.get(pkg.name) ?? []), file]);
    } else if (file.startsWith("handbook/") && TS_FILE.test(file)) {
      handbook.push(file);
    } else if (
      !pkg &&
      TS_FILE.test(file) &&
      underInclude(file, rootInclude)
    ) {
      if (exists(file)) {
        rootFiles.push(file);
      }
    } else if (!every) {
      skipped.push(file);
    }
  }
  const checks = [];
  const wanted =
    allWhy.size > 0
      ? withDependents(packages, packages.map((p) => p.name))
      : withDependents(packages, [...touched.keys()]);
  for (const pkg of packages) {
    if (!wanted.has(pkg.name)) {
      continue;
    }
    const own = touched.get(pkg.name);
    const via = wanted.get(pkg.name);
    checks.push({
      kind: "package",
      name: pkg.name,
      dir: pkg.dir,
      why:
        allWhy.size > 0 && !own
          ? `${[...allWhy].join(" and ")} changed`
          : own
            ? `changed: ${own.join(", ")}`
            : `depends on ${via}, which is checked`,
    });
  }
  if (handbook.length > 0) {
    checks.push({
      kind: "project",
      name: "handbook",
      project: "handbook/tsconfig.json",
      why: `changed: ${handbook.join(", ")}`,
    });
  }
  if (rootFiles.length > 0) {
    checks.push({
      kind: "files",
      name: "the root project's changed files",
      files: rootFiles,
      declarations: rootInclude.filter((e) => e.endsWith(".d.ts")),
      why: `changed: ${rootFiles.join(", ")}`,
    });
  }
  return { checks, skipped, all: allWhy.size > 0 ? [...allWhy] : [] };
}

/** The Node-types shim's path, one a process. */
export const shimPath = (root) =>
  join(root, CONFIG_DIR, `nodeTypes-${process.pid}.d.ts`);

/**
 * The `lib` a tsconfig.json ends up with, `extends` chain included (the
 * nearest config that sets one wins, as in TypeScript), or `undefined`
 * when none does. `readJson(path)` returns a config's parsed JSON, or
 * `undefined` when it can't be read; `resolveExtends(name, fromDir)` finds
 * an `extends` that isn't a relative path.
 */
export function effectiveLib(file, { readJson, resolveExtends = () => undefined }) {
  const seen = new Set();
  const walk = (path) => {
    if (seen.has(path)) {
      return undefined;
    }
    seen.add(path);
    const json = readJson(path);
    if (!json) {
      return undefined;
    }
    if (Array.isArray(json.compilerOptions?.lib)) {
      return json.compilerOptions.lib;
    }
    // With several `extends`, a later one overrides an earlier one.
    const parents = [json.extends ?? []].flat().reverse();
    for (const parent of parents) {
      const next =
        parent.startsWith(".") || isAbsolute(parent)
          ? resolve(dirname(path), parent)
          : resolveExtends(parent, dirname(path));
      if (next) {
        const found = walk(next.endsWith(".json") ? next : `${next}.json`);
        if (found) {
          return found;
        }
      }
    }
    return undefined;
  };
  return walk(file);
}

/** `effectiveLib` over real files, reading JSON with TypeScript's own parser. */
export function tsLibOf(root) {
  const require = createRequire(join(root, "package.json"));
  const ts = require("typescript");
  const readJson = (path) => {
    const { config, error } = ts.readConfigFile(path, ts.sys.readFile);
    return error ? undefined : config;
  };
  const resolveExtends = (name, from) => {
    try {
      return createRequire(join(from, "x.js")).resolve(name);
    } catch {
      return undefined;
    }
  };
  return (dir) =>
    effectiveLib(join(root, dir, "tsconfig.json"), { readJson, resolveExtends });
}

/** `dir`'s package's dependencies, transitively, as their directories. */
function sourceDirsOf(dir, packages) {
  const byDir = new Map(packages.map((p) => [p.dir, p]));
  const byName = new Map(packages.map((p) => [p.name, p]));
  const found = [];
  const queue = [...(byDir.get(dir)?.dependencies ?? [])];
  while (queue.length > 0) {
    const dep = byName.get(queue.shift());
    if (dep && dep.dir !== dir && !found.includes(dep.dir)) {
      found.push(dep.dir);
      queue.push(...dep.dependencies);
    }
  }
  return found;
}

/**
 * A check's tsconfig, as an object, written under CONFIG_DIR (`root`
 * absolute). `env` is `{ packages, libOf }`: the package graph, and a
 * function from a package directory to its effective `lib` (see tsLibOf);
 * without it a package keeps its own `lib` as is.
 */
export function configFor(check, root, env) {
  const options = {
    composite: false,
    declaration: false,
    emitDeclarationOnly: false,
    incremental: false,
    noEmit: true,
    rootDir: root,
  };
  if (check.kind === "package") {
    // The package's own options and `include`, with its siblings read as
    // source: its `references` are left out, so nothing has to be built.
    // Its other options stay as its real config has them. Its `lib` is its
    // own plus its source dependencies': checked as source, it compiles
    // their files under its options, so a `lib` they need (core's
    // `ESNext.Disposable`) has to be in it, though `tsc --build`, reading
    // their declarations, doesn't ask for it.
    const libs = env
      ? [check.dir, ...sourceDirsOf(check.dir, env.packages)]
          .map((d) => env.libOf(d))
          .filter((l) => l !== undefined)
      : [];
    if (libs.length > 0 && sourceDirsOf(check.dir, env.packages).length > 0) {
      const seen = new Set();
      options.lib = libs
        .flat()
        .filter((l) => !seen.has(l.toLowerCase()) && seen.add(l.toLowerCase()));
    }
    return {
      extends: join(root, check.dir, "tsconfig.json"),
      compilerOptions: options,
      references: [],
    };
  }
  return {
    extends: join(root, "tsconfig.json"),
    compilerOptions: options,
    files: [
      ...[...check.files, ...check.declarations].map((f) => join(root, f)),
      shimPath(root),
    ],
    include: [],
    references: [],
  };
}

const slug = (name) => name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");

/** The tsc arguments for a check (a Node script path, then these). */
export function commandFor(check, root, env) {
  if (check.kind === "project") {
    return { project: join(root, check.project), config: null };
  }
  const file = join(root, CONFIG_DIR, `${slug(check.name)}-${process.pid}.json`);
  return { project: file, config: configFor(check, root, env) };
}

/** The plan as text. */
export function describe(plan) {
  const lines = [];
  if (plan.checks.length === 0) {
    lines.push("type check: nothing to check");
  } else {
    lines.push(`type check: ${plan.checks.length} check(s), one at a time`);
    for (const c of plan.checks) {
      lines.push(`  ${c.name}: ${c.why}`);
    }
  }
  if (plan.skipped.length > 0) {
    lines.push(
      `  no project of its own: ${plan.skipped.join(", ")} (only the merge train's whole-repository check reaches them, if it does)`,
    );
  }
  lines.push(
    "  not checked here: files that import a changed shared test or bench helper, and the root project and the handbook after a tsconfig.base.json change; the merge train's whole-repository `tsc --noEmit -p .` and `tsc --build` check them",
  );
  return lines.join("\n");
}

function parse(argv) {
  const options = { base: undefined, files: undefined, plan: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--plan") {
      options.plan = true;
    } else if (a === "--json") {
      options.json = true;
    } else if (a === "--base") {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) {
        throw new UsageError(`--base takes a value\n${USAGE}`);
      }
      options.base = v;
    } else if (a === "--files") {
      const files = [];
      while (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
        files.push(argv[++i]);
      }
      if (files.length === 0) {
        throw new UsageError(`--files takes files\n${USAGE}`);
      }
      options.files = files;
    } else {
      throw new UsageError(`unknown argument ${a}\n${USAGE}`);
    }
  }
  return options;
}

function runTsc(root, project) {
  const tsc = join(root, "node_modules", "typescript", "bin", "tsc");
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [tsc, "-p", project], {
      cwd: root,
      stdio: "inherit",
    });
    child.on("error", () => resolve(1));
    child.on("close", (code) => resolve(code ?? 1));
  });
}

/**
 * Runs the plan's checks one after another and returns the exit code (the
 * first failure's, after all have run). `run(root, projectPath)` is
 * replaceable, with the config files written and removed around it.
 */
export async function runChecks(
  plan,
  root,
  { run = runTsc, log = console.log, env } = {},
) {
  let code = 0;
  const made = [];
  try {
    for (const check of plan.checks) {
      const { project, config } = commandFor(check, root, env);
      if (config) {
        mkdirSync(join(root, CONFIG_DIR), { recursive: true });
        writeFileSync(project, JSON.stringify(config, null, 1));
        made.push(project);
        if (check.kind === "files") {
          writeFileSync(shimPath(root), NODE_TYPES_SHIM);
          made.push(shimPath(root));
        }
      }
      log(`checking ${check.name}`);
      const result = await run(root, project);
      if (result !== 0) {
        log(`  ${check.name}: type errors`);
        code ||= result;
      }
    }
  } finally {
    for (const file of made) {
      rmSync(file, { force: true });
    }
  }
  return code;
}

function lowerPriority() {
  try {
    if (getPriority() < 5) {
      setPriority(5);
    }
  } catch {
    // A platform that refuses leaves the priority as it is.
  }
}

export async function main(argv = process.argv.slice(2), { root = ROOT } = {}) {
  const options = parse(argv);
  if (options.files) {
    checkFiles(root, options.files);
  }
  const changed =
    options.files ?? commitChanges(root, options.base ?? mainBranch(root));
  const rootConfig = JSON.parse(readFileSync(join(root, "tsconfig.json"), "utf8"));
  const packages = readPackages(root);
  const plan = planOf({
    changed,
    packages,
    rootInclude: rootConfig.include ?? [],
    exists: (f) => existsSync(join(root, f)),
  });
  console.log(options.json ? JSON.stringify(plan, null, 1) : describe(plan));
  if (options.plan || plan.checks.length === 0) {
    return 0;
  }
  lowerPriority();
  return runChecks(plan, root, { env: { packages, libOf: tsLibOf(root) } });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(
        `type check: ${error instanceof Error ? error.message : String(error)}`,
      );
      process.exit(error instanceof UsageError ? 2 : 1);
    },
  );
}
