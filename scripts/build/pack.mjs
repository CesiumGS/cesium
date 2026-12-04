// The checks on the packed result (CS-612): each package packed with
// `npm pack`, unpacked into a scratch folder with its `package.json` as a
// release publishes it, then scripts/checkDeclarations.mjs over every
// package together, and publint and Are the Types Wrong (`attw`) on each
// tarball (CS-892).
//
//   checkPacked(packageDirs)   throws, listing every problem, when a check fails;
//                              returns the private packages' listed-but-missing files,
//                              and with `keep`, the scratch folder and each package
//                              unpacked as it publishes (scripts/release/stage.mjs)
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { publint } from "publint";
import { formatMessage } from "publint/utils";
import { checkDeclarations } from "../checkDeclarations.mjs";
import { binCommand, npmCommand } from "../release/nodeTools.mjs";
import {
  OCCT_RULE,
  occtDependencyProblems,
  occtFilesProblems,
  readPackedFiles,
} from "./vitePluginOcct.ts";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
/** The parts of the API the API review has audited (checkDeclarations --only). */
export const AUDITED = ["crs/engineering", "measure", "ui"];

/**
 * `manifest` as a release publishes it: the `@cesium/source` condition,
 * which points at src/ (not in the tarball), taken out of every export.
 */
export function publishedManifest(manifest) {
  const exports = {};
  for (const [key, target] of Object.entries(manifest.exports ?? {})) {
    if (typeof target === "string") {
      exports[key] = target;
    } else {
      exports[key] = Object.fromEntries(
        Object.entries(target).filter(([condition]) => condition !== "@cesium/source"),
      );
    }
  }
  return { ...manifest, exports };
}

/**
 * Packages whose files a package copies into its dist/ as assets (`?url`)
 * and pins as a devDependency (CS-1324): where the package is in this
 * repository, and the files its tarball must carry, each by its source file
 * and the name the build gives it (`[name]-[hash][extname]`).
 */
export const BUNDLED_PACKAGES = {
  "@cesium/runtime-wasm": {
    dir: "cesium-runtime/wasm",
    files: [
      { source: "cesium_runtime.wasm", packed: /^dist\/assets\/cesium_runtime-[\w-]+\.wasm$/ },
      {
        source: "cesium_runtime_jobs.js",
        packed: /^dist\/assets\/cesium_runtime_jobs-[\w-]+\.js$/,
      },
    ],
  },
};

/**
 * The problems with what a packed package carries of the packages it pins
 * in BUNDLED_PACKAGES: each pin an exact version, the pinned package's;
 * each of its files in the tarball once, byte for byte the pinned one.
 * @param {{ name: string, devDependencies?: Record<string, string> }} manifest the packed package.json
 * @param {readonly string[]} files the tarball's files, relative to its package folder
 * @param {(file: string) => Buffer} readPacked a tarball file's bytes
 * @param {(dir: string, file: string) => Buffer} readSource a pinned package's file's bytes, from the repository
 */
export function bundledProblems(manifest, files, readPacked, readSource) {
  const problems = [];
  for (const [dep, range] of Object.entries(manifest.devDependencies ?? {})) {
    const bundled = BUNDLED_PACKAGES[dep];
    if (!bundled) {
      continue;
    }
    const pinned = JSON.parse(readSource(bundled.dir, "package.json").toString("utf8"));
    if (range !== pinned.version) {
      problems.push(
        `${manifest.name}: pins ${dep} at "${range}", not its version ${pinned.version} exactly`,
      );
    }
    for (const { source, packed } of bundled.files) {
      const found = files.filter((f) => packed.test(f));
      if (found.length !== 1) {
        problems.push(
          `${manifest.name}: the tarball holds ${found.length} copies of ${dep}'s ${source}, not 1`,
        );
        continue;
      }
      if (!readPacked(found[0]).equals(readSource(bundled.dir, source))) {
        problems.push(
          `${manifest.name}: ${found[0]} isn't ${dep}'s ${source} byte for byte`,
        );
      }
    }
  }
  return problems;
}

/** `npm pack`s the packages into `into`; returns each tarball's path, by folder. */
function pack(packageDirs, into) {
  const npm = npmCommand([
    "pack",
    "--json",
    "--ignore-scripts",
    "--pack-destination",
    into,
    ...packageDirs.flatMap((dir) => [
      "--workspace",
      relative(repo, dir).split("\\").join("/"),
    ]),
  ]);
  const out = execFileSync(npm.file, npm.args, {
    cwd: repo,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    ...npm.options,
  });
  // Matched by name: npm's order of the results isn't the order asked.
  const byName = new Map(JSON.parse(out).map((result) => [result.name, result]));
  return packageDirs.map((dir) => {
    const { name } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    const result = byName.get(name);
    if (!result) {
      throw new Error(
        `npm pack gave no result for ${name} (${relative(repo, dir)}); it gave ${[...byName.keys()].join(", ") || "none"}`,
      );
    }
    return {
      folder: basename(dir),
      name,
      files: result.files.map((f) => f.path),
      tarball: join(into, result.filename),
    };
  });
}

/**
 * The entries of a manifest's `files` that match nothing in the tarball's
 * file list (`packed`, paths relative to the package). An entry with a glob
 * character is left to npm.
 */
export function missingFiles(listed, packed) {
  return listed.filter((entry) => {
    const path = entry.replace(/^\.\//, "").replace(/\/$/, "");
    if (/[*?[\]{}!]/.test(path)) {
      return false;
    }
    return !packed.some((f) => f === path || f.startsWith(`${path}/`));
  });
}

/**
 * What a package's listed-but-missing files mean (CS-612's review): nothing
 * when none are missing; a report, not a failure, while the package is
 * `private`, since it can't publish; and a failure once it isn't.
 * @param {{ name: string, private?: boolean }} manifest
 * @param {string[]} missing
 * @returns {{ verdict: "none" } | { verdict: "report" | "fail", line: string }}
 */
export function missingFilesVerdict(manifest, missing) {
  if (missing.length === 0) {
    return { verdict: "none" };
  }
  const line = `${manifest.name}: \`files\` lists ${missing.join(", ")}, not in the package folder, so not in the tarball`;
  return manifest.private
    ? { verdict: "report", line: `${line} (private, so reported, not failed)` }
    : { verdict: "fail", line };
}

/** The attw problems' kinds, as its command line names them, in one line each. */
function attw(tarball) {
  try {
    // Through its own script: `.bin/attw` is a shim a shell-less spawn can't
    // start on Windows.
    const command = binCommand(repo, "@arethetypeswrong/cli", "attw", [
      tarball,
      "--profile",
      "esm-only",
      "--format",
      "ascii",
      "--no-color",
    ]);
    execFileSync(command.file, command.args, {
      cwd: repo,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return [];
  } catch (error) {
    return [`${error.stdout ?? ""}${error.stderr ?? ""}`.trim()];
  }
}

/**
 * Packs and checks every package. Prints one line per package and check;
 * throws when any fails.
 * @param {string[]} packageDirs
 * @param {{ log?: (line: string) => void, keep?: boolean }} [options]
 */
export async function checkPacked(packageDirs, options = {}) {
  const log = options.log ?? console.log;
  const work = mkdtempSync(join(tmpdir(), "cesium-packed-"));
  const problems = [];
  /** Private packages' listed-but-missing files: `{ name, missing }`. */
  const lacking = [];
  /** Each package unpacked as it publishes, and its repacked tarball. */
  const folders = [];
  try {
    const tarballs = pack(packageDirs, work);
    for (const { folder, name, files, tarball } of tarballs) {
      // What a published tarball must and mustn't hold.
      const sources = files.filter((f) => f.startsWith("src/"));
      if (sources.length > 0 || !files.some((f) => f.startsWith("dist/"))) {
        problems.push(
          `${name}: the tarball holds ${sources.length > 0 ? `src/ (${sources.length} files)` : "no dist/"}`,
        );
      }
      const dir = join(work, folder);
      mkdirSync(dir);
      execFileSync("tar", ["-xzf", tarball, "-C", dir, "--strip-components=1"]);
      const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
      // No Open CASCADE in what the tarball holds or declares (CS-617).
      const occt = [
        ...occtDependencyProblems([manifest]),
        ...occtFilesProblems(readPackedFiles(dir)),
      ];
      if (occt.length > 0) {
        problems.push(`${name}: ${occt.join("; ")}: ${OCCT_RULE}`);
      }
      // What `files` lists but the tarball lacks: reported while the
      // package is private, failed once it isn't (missingFilesVerdict).
      // CHANGELOG.md is left out: Changesets writes it in a package's first
      // release record, so a package has none until then.
      const missing = missingFiles(
        (manifest.files ?? []).filter((entry) => entry !== "CHANGELOG.md"),
        files,
      );
      problems.push(
        ...bundledProblems(
          manifest,
          files,
          (file) => readFileSync(join(dir, file)),
          (from, file) => readFileSync(join(repo, from, file)),
        ),
      );
      const verdict = missingFilesVerdict(manifest, missing);
      if (verdict.verdict === "report") {
        lacking.push({ name, missing });
        log(`  ${verdict.line}`);
      } else if (verdict.verdict === "fail") {
        problems.push(verdict.line);
      }
      writeFileSync(
        join(dir, "package.json"),
        `${JSON.stringify(publishedManifest(manifest), null, 2)}\n`,
      );
      // The tarball as a release publishes it, for attw.
      const into = join(work, "published", folder);
      mkdirSync(into, { recursive: true });
      const repack = npmCommand([
        "pack",
        dir,
        "--json",
        "--ignore-scripts",
        "--pack-destination",
        into,
      ]);
      const [repacked] = JSON.parse(
        execFileSync(repack.file, repack.args, {
          cwd: work,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "inherit"],
          ...repack.options,
        }),
      );
      const published = join(into, repacked.filename);
      folders.push({ folder, name, dir, published, files: files.length });
    }

    const declarations = checkDeclarations(
      folders.map((f) => f.dir),
      { only: AUDITED },
    );
    for (const line of declarations.pending) {
      log(
        `  checkDeclarations: pending the owner's call (a public export), not failed on: ${line}`,
      );
    }
    problems.push(...declarations.problems.map((p) => `checkDeclarations: ${p}`));
    log(
      `  checkDeclarations: ${declarations.walked} exports over ${declarations.entries.length} entries, ${declarations.problems.length} problem(s)`,
    );

    for (const { name, dir, published, files } of folders) {
      const lint = await publint({ pkgDir: dir, pack: false, strict: true });
      const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
      const lines = lint.messages.map(
        (m) => `${m.type}: ${formatMessage(m, manifest) ?? m.code}`,
      );
      problems.push(...lines.map((l) => `${name}: publint ${l}`));
      const types = attw(published);
      problems.push(...types.map((t) => `${name}: attw\n${t}`));
      log(
        `  ${name}: ${files} files; publint ${lines.length === 0 ? "clean" : `${lines.length} message(s)`}; attw ${types.length === 0 ? "no problems (esm-only)" : "problems"}`,
      );
    }
  } finally {
    if (options.keep) {
      log(`  packed into ${work}`);
    } else {
      rmSync(work, { recursive: true, force: true });
    }
  }
  if (lacking.length > 0) {
    log(
      `  files listed but missing, for the release (CS-613): ${lacking.map(({ name, missing }) => `${name} lacks ${missing.join(" and ")}`).join("; ")}`,
    );
  }
  if (problems.length > 0) {
    throw new Error(
      `the packed packages fail ${problems.length} check(s):\n  ${problems.join("\n  ")}`,
    );
  }
  return options.keep
    ? {
        lacking,
        work,
        packed: folders.map(({ name, dir, published }) => ({ name, dir, tarball: published })),
      }
    : { lacking };
}
