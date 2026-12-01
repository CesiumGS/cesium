// How the build starts the tools it runs, so it works on Windows and macOS
// alike. Since Node's April 2024 security releases (CVE-2024-27980), Windows
// starts a `.cmd` file (`npm.cmd`, a `.bin` shim) only through a shell, and a
// shell would parse the arguments. So each tool
// is started as `node <the tool's own script> …`: no shell, no `.cmd`.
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
