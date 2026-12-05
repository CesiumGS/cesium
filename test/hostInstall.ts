// A host application's install of a packed set (CS-1471), offline: the set
// (scripts/packSet.mjs) is copied into a folder beside the host's sources,
// its third-party dependencies come as tarballs packed from the checkout's
// own installed tree, and `npm install --offline` runs with the @cesium
// scope pointed at an address nothing listens on, so a package fetched from
// a registry (where `@cesium/core` and `cesium` are 1.x's) fails the install
// instead of passing. test/packedSet.test.ts proves the install itself; this
// is the host's: what it builds and runs afterwards.
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { packageDirs } from "../scripts/build/declarations.mjs";
import { HOST_FOLDER, packSet, type SetManifest } from "../scripts/packSet.mjs";

export const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Where the host keeps the third-party tarballs, beside the set's folder. */
const THIRD_PARTY_FOLDER = "third-party";

/** The environment for a child npm: npm's own `npm_*` variables out, its cache kept. */
function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("npm_") || key === "npm_config_cache") {
      env[key] = value;
    }
  }
  return env;
}

/** A package's `dependencies`, read from its folder. */
function dependenciesOf(dir: string): Record<string, string> {
  return (
    (
      JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
        dependencies?: Record<string, string>;
      }
    ).dependencies ?? {}
  );
}

/** The folder Node would load `name` from, looking up from `from`. */
function installedFolder(from: string, name: string): string {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules", ...name.split("/"));
    if (existsSync(join(candidate, "package.json"))) {
      return realpathSync(candidate);
    }
    if (dirname(dir) === dir) {
      throw new Error(
        `${name} isn't installed where ${from} would find it: run pnpm install at the repository root`,
      );
    }
  }
}

/**
 * The set's third-party dependencies and theirs, each packed into `out` from
 * the folder the checkout installed, with no lifecycle script. Returns the
 * overrides that pin each one to its tarball in the host's folder. One
 * version per name, since an override pins one.
 */
function packThirdParty(out: string): Record<string, string> {
  mkdirSync(out, { recursive: true });
  const folders = new Map<string, string>();
  const pending = packageDirs();
  while (pending.length > 0) {
    const from = pending.pop()!;
    for (const name of Object.keys(dependenciesOf(from))) {
      if (name.startsWith("@cesium/")) {
        continue;
      }
      const folder = installedFolder(from, name);
      const seen = folders.get(name);
      if (seen !== undefined && seen !== folder) {
        throw new Error(`two versions of ${name}: ${seen} and ${folder}`);
      }
      if (seen === undefined) {
        folders.set(name, folder);
        pending.push(folder);
      }
    }
  }
  const overrides: Record<string, string> = {};
  for (const [name, folder] of [...folders].sort()) {
    const [packed] = JSON.parse(
      execFileSync(
        "npm",
        [
          "pack",
          folder,
          "--pack-destination",
          out,
          "--ignore-scripts",
          "--json",
        ],
        {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
          env: childEnv(),
        },
      ),
    ) as { filename: string }[];
    overrides[name] =
      `file:./${THIRD_PARTY_FOLDER}/${basename(packed!.filename)}`;
  }
  return overrides;
}

export interface Host {
  /** The host's folder: its sources, its `node_modules` and its builds. */
  project: string;
  manifest: SetManifest;
}

/**
 * A host in a new folder outside the checkout: `sources` (a folder of the
 * host's own files) copied in, the packed set at the checked-out commit
 * installed, nothing else. The packages' `dist/` is what is packed (it must
 * be built already: this never builds), from any tree, clean or not.
 */
export function installHost(sources: string): Host {
  // A test never builds or writes into the checkout: a missing build fails with the command to run.
  const unbuilt = packageDirs().filter((dir) => !existsSync(join(dir, "dist")));
  if (unbuilt.length > 0) {
    throw new Error(
      `the packages aren't built (no dist/ in ${unbuilt.map((dir) => basename(dir)).join(", ")}): run \`npm run build\` first`,
    );
  }
  // The real path: on macOS the temporary folder is a link, and Vite names its files by real path.
  const root = realpathSync(mkdtempSync(join(tmpdir(), "cesium-host-")));
  try {
    const setDir = join(root, "set");
    const manifest = packSet({
      out: setDir,
      build: false,
      requireClean: false,
      log: () => {},
    });
    const thirdParty = packThirdParty(join(root, THIRD_PARTY_FOLDER));
    const project = join(root, "host");
    mkdirSync(join(project, HOST_FOLDER), { recursive: true });
    for (const { tarball } of manifest.packages) {
      copyFileSync(join(setDir, tarball), join(project, HOST_FOLDER, tarball));
    }
    mkdirSync(join(project, THIRD_PARTY_FOLDER));
    for (const file of readdirSync(join(root, THIRD_PARTY_FOLDER))) {
      copyFileSync(
        join(root, THIRD_PARTY_FOLDER, file),
        join(project, THIRD_PARTY_FOLDER, file),
      );
    }
    cpSync(sources, project, { recursive: true });
    writeFileSync(
      join(project, "package.json"),
      JSON.stringify(
        {
          name: "host",
          private: true,
          version: "1.0.0",
          type: "module",
          // The host lists only the umbrella; its siblings resolve through the
          // set's overrides, as packedSet.test.ts's single-package installs do.
          dependencies: {
            cesium: manifest.install.dependencies.cesium,
          },
          overrides: { ...thirdParty, ...manifest.install.overrides },
        },
        null,
        2,
      ),
    );
    writeFileSync(
      join(project, ".npmrc"),
      "@cesium:registry=http://127.0.0.1:9/\n",
    );
    execFileSync(
      "npm",
      ["install", "--offline", "--no-audit", "--no-fund", "--ignore-scripts"],
      { cwd: project, encoding: "utf8", stdio: "pipe", env: childEnv() },
    );
    return { project, manifest };
  } catch (error) {
    rmSync(root, { recursive: true, force: true });
    throw error;
  }
}
