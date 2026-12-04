// How the build starts the tools it runs, so it works on Windows and macOS
// alike. Since Node's April 2024 security releases (CVE-2024-27980), Windows
// starts a `.cmd` file (`npm.cmd`, a `.bin` shim) only through a shell, and a
// shell would parse the arguments. So each tool
// is started as `node <the tool's own script> …`: no shell, no `.cmd`.
//
// It lives in scripts/release/ and imports only Node: the release workflow's
// publish job checks out that folder alone, and its record and publish jobs
// run no `npm ci`.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import process from "node:process";

/**
 * npm's command line script, beside the running Node: `<prefix>/node_modules`
 * on Windows, `<prefix>/lib/node_modules` elsewhere. `env.npm_execpath` is
 * used when it names npm itself (a run through `npm run`), never pnpm's.
 */
export function npmScript({
  node = process.execPath,
  env = process.env,
  platform = process.platform,
  exists = existsSync,
} = {}) {
  const fromEnv = env.npm_execpath;
  if (fromEnv && /npm-cli\.js$/.test(fromEnv) && exists(fromEnv)) {
    return fromEnv;
  }
  const prefix = dirname(node);
  const candidates =
    platform === "win32"
      ? [join(prefix, "node_modules", "npm", "bin", "npm-cli.js")]
      : [
          join(prefix, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"),
          join(prefix, "node_modules", "npm", "bin", "npm-cli.js"),
        ];
  return candidates.find((path) => exists(path));
}

/**
 * `npm <args>` as a program and arguments for execFileSync or spawn: node
 * plus npm's own script, never a shell. Fails, saying what was looked for,
 * where npm's script isn't found.
 */
export function npmCommand(args, options = {}) {
  const { node = process.execPath } = options;
  const script = npmScript(options);
  if (!script) {
    throw new Error(
      `npm's command line script (npm-cli.js) wasn't found beside node (${node}), ` +
        "and npm_execpath doesn't name it. Install npm beside Node, or run the build " +
        "through npm (npm run …), which sets npm_execpath.",
    );
  }
  return { file: node, args: [script, ...args], options: {} };
}

/**
 * A package's command line as `node <its script> …`, found through the
 * package's manifest from `root`. Fails naming the package where it isn't
 * installed.
 */
export function binCommand(root, packageName, binName, args, node = process.execPath) {
  let manifestPath;
  try {
    manifestPath = createRequire(join(root, "package.json")).resolve(
      `${packageName}/package.json`,
    );
  } catch (error) {
    throw new Error(`${packageName} isn't installed here: run pnpm install`, {
      cause: error,
    });
  }
  const { bin } = JSON.parse(readFileSync(manifestPath, "utf8"));
  const script = typeof bin === "string" ? bin : bin?.[binName];
  if (!script) {
    throw new Error(`${packageName} has no ${binName} command`);
  }
  return { file: node, args: [join(dirname(manifestPath), script), ...args] };
}

/**
 * `pnpm <args>` as a program and arguments. pnpm has no fixed place beside
 * node (corepack, a standalone install or npm's global folder), so its
 * script is used where `env.npm_execpath` names it (a run through
 * `pnpm run`). Otherwise, on Windows, where pnpm is `pnpm.cmd` or a corepack
 * shim that only a shell starts, the command runs through a shell, and
 * every argument is a constant of the caller's. Elsewhere it is the bare
 * `pnpm`.
 */
export function pnpmCommand(args, options = {}) {
  const {
    node = process.execPath,
    env = process.env,
    platform = process.platform,
    exists = existsSync,
  } = options;
  const fromEnv = env.npm_execpath;
  if (fromEnv && /pnpm\.(c|m)?js$/.test(fromEnv) && exists(fromEnv)) {
    return { file: node, args: [fromEnv, ...args], options: {} };
  }
  return {
    file: "pnpm",
    args,
    options: platform === "win32" ? { shell: true } : {},
  };
}

/**
 * Runs a command from the builders above with `execFileSync`. `tools` is
 * what a test injects: the builders' `node`, `env`, `platform` and `exists`,
 * and `exec` in place of execFileSync.
 */
export function runCommand(command, spawnOptions = {}, tools = {}) {
  const exec = tools.exec ?? execFileSync;
  return exec(command.file, command.args, { ...spawnOptions, ...command.options });
}

/** `npm <args>`, run as node plus npm's script. */
export function runNpm(args, spawnOptions = {}, tools = {}) {
  return runCommand(npmCommand(args, tools), spawnOptions, tools);
}

/** `pnpm <args>`, run as pnpmCommand builds it. */
export function runPnpm(args, spawnOptions = {}, tools = {}) {
  return runCommand(pnpmCommand(args, tools), spawnOptions, tools);
}

/** A package's command line (`changeset`, `attw`), run as node plus its script. */
export function runBin(root, packageName, binName, args, spawnOptions = {}, tools = {}) {
  return runCommand(
    binCommand(root, packageName, binName, args, tools.node),
    spawnOptions,
    tools,
  );
}
