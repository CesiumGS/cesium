// cargo-deny's checks for the runtime's crates (CS-2005): RustSec advisories,
// licenses (no MPL in what ships, links or is vendored), banned crates and
// allowed sources, at one pinned cargo-deny version.
//
//   node cesium-runtime/scripts/deny.mjs             the checks, on the workspace's lock
//                                                     (deny.toml) and the header
//                                                     generator's build-only lock
//                                                     (tools/cbindgen/deny.toml)
//   node cesium-runtime/scripts/deny.mjs --fixtures  the self-test: a planted advisory
//                                                     (and an unsound one on a transitive
//                                                     crate) and an MPL crate must each fail
//   node cesium-runtime/scripts/deny.mjs --version   prints the pinned version
//
// The tool is installed by `cargo install --locked cargo-deny@<DENY_VERSION>`
// (CI does; the `runtime` job reads this file's pin). The checks fetch the
// RustSec advisory database from https://github.com/rustsec/advisory-db at run
// time (cargo-deny's own clone, into ~/.cargo/advisory-dbs). `--fixtures` is
// offline: it points cargo-deny at the one-advisory database in
// deny-fixtures/advisory-db, copied into a temporary Git repository.
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The one cargo-deny version, as `cargo install --locked cargo-deny@…` takes it. */
export const DENY_VERSION = "0.22.0";

const RUNTIME = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES = join(RUNTIME, "deny-fixtures");
// A name cargo-deny keeps the planted database under; it never fetches it.
const PLANTED_URL = "https://planted.invalid/advisory-db";

/** Runs `cargo deny` with `args`, returning its status and output. */
function deny(args, cwd = RUNTIME) {
  const run = spawnSync("cargo", ["deny", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (run.error) {
    throw run.error;
  }
  return { status: run.status, output: `${run.stdout}${run.stderr}` };
}

/** Fails unless the installed cargo-deny is exactly the pinned one. */
function checkVersion() {
  const { status, output } = deny(["--version"]);
  if (status !== 0 || output.trim() !== `cargo-deny ${DENY_VERSION}`) {
    throw new Error(
      `cargo-deny ${DENY_VERSION} is required: cargo install --locked cargo-deny@${DENY_VERSION} (found: ${output.trim() || "none"})`,
    );
  }
}

/** The checks on the two locks, as CI runs them. */
function runChecks() {
  let failed = false;
  for (const [label, manifest, config] of [
    ["workspace", "Cargo.toml", "deny.toml"],
    ["cbindgen (build only)", "tools/cbindgen/Cargo.toml", "tools/cbindgen/deny.toml"],
  ]) {
    console.log(`cargo deny: ${label}`);
    // Stderr carries the report; stdio inherits so a failure prints in full.
    const run = spawnSync(
      "cargo",
      ["deny", "--locked", "--manifest-path", manifest, "--config", config, "check"],
      { cwd: RUNTIME, stdio: "inherit" },
    );
    failed ||= run.status !== 0;
  }
  if (failed) {
    throw new Error("cargo deny failed");
  }
}

/** A Git repository at `dir`, with everything in it committed. */
function commitAll(dir) {
  const git = (...args) =>
    execFileSync("git", ["-c", "user.name=deny-fixtures", "-c", "user.email=deny@example.invalid", ...args], {
      cwd: dir,
      stdio: "ignore",
    });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-q", "-m", "fixture");
}

/** The database folder cargo-deny wants under `root` for `PLANTED_URL`. */
function plantedDbName(config) {
  // The folder's name is a hash of the URL, so ask cargo-deny for it: an empty
  // root makes its failure name the folder it looked for.
  const { output } = deny(["--locked", "--offline", "--config", config, "check", "advisories"]);
  const name = /advisory-db-[0-9a-f]{8,}/.exec(output)?.[0];
  if (!name) {
    throw new Error(`could not learn cargo-deny's database folder name from:\n${output}`);
  }
  return name;
}

/** The planted-advisory test: fails with the advisory, passes without it. */
function advisoryTest(work) {
  const root = join(work, "dbroot");
  mkdirSync(root);
  const config = join(work, "advisory-deny.toml");
  const policy = readFileSync(join(RUNTIME, "deny.toml"), "utf8");
  if (!/^db-urls = .*$/m.test(policy)) {
    throw new Error("deny.toml has no db-urls line");
  }
  writeFileSync(
    config,
    policy.replace(
      /^db-urls = .*$/m,
      `db-path = ${JSON.stringify(root)}\ndb-urls = [${JSON.stringify(PLANTED_URL)}]`,
    ),
  );
  const name = plantedDbName(config);
  const db = join(root, name);
  const check = () => deny(["--locked", "--offline", "--config", config, "check", "advisories"]);

  // Control: the same advisory naming a crate that isn't in the lock leaves
  // the workspace passing, so the failure below is the advisory's doing.
  const text = readFileSync(join(FIXTURES, "advisory-db", "crates", "adler2", "RUSTSEC-2099-0001.md"), "utf8");
  mkdirSync(join(db, "crates", "not-in-the-lock"), { recursive: true });
  writeFileSync(
    join(db, "crates", "not-in-the-lock", "RUSTSEC-2099-0001.md"),
    text.replace('package = "adler2"', 'package = "not-in-the-lock"'),
  );
  commitAll(db);
  const clean = check();
  if (clean.status !== 0) {
    throw new Error(`the workspace fails the advisory check against a database that names none of its crates:\n${clean.output}`);
  }

  // With the invented advisory it fails, naming it.
  rmSync(db, { recursive: true, force: true });
  cpSync(join(FIXTURES, "advisory-db"), db, { recursive: true });
  commitAll(db);
  const planted = check();
  if (planted.status === 0 || !planted.output.includes("RUSTSEC-2099-0001")) {
    throw new Error(`the planted advisory did not fail the check:\n${planted.output}`);
  }
  console.log("planted advisory: fails, as it must");

  // An unsound advisory on a transitive crate fails too. cargo-deny's default
  // scope ("workspace") would check only the workspace's direct dependencies,
  // so first make sure adler2 is not one of those.
  const direct = directDependencies();
  if (direct.has("adler2")) {
    throw new Error("adler2 is now a direct dependency of a workspace crate; plant the unsound advisory on a transitive crate instead");
  }
  rmSync(db, { recursive: true, force: true });
  cpSync(join(FIXTURES, "unsound-advisory-db"), db, { recursive: true });
  commitAll(db);
  const unsound = check();
  if (
    unsound.status === 0 ||
    !unsound.output.includes("RUSTSEC-2099-0002") ||
    !unsound.output.includes("error[unsound]")
  ) {
    throw new Error(`the planted unsound advisory on a transitive crate did not fail the check:\n${unsound.output}`);
  }
  console.log("planted unsound advisory on a transitive crate: fails, as it must");
}

/** The names of the crates the workspace's own crates depend on directly. */
function directDependencies() {
  const metadata = JSON.parse(
    execFileSync("cargo", ["metadata", "--locked", "--offline", "--format-version", "1"], {
      cwd: RUNTIME,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
      maxBuffer: 64 * 1024 * 1024,
    }),
  );
  const members = new Set(metadata.workspace_members);
  const names = new Set();
  for (const pkg of metadata.packages) {
    if (members.has(pkg.id)) {
      for (const dep of pkg.dependencies) {
        names.add(dep.name);
      }
    }
  }
  return names;
}

/** The MPL test: the fixture fails both policies' license checks. */
function mplTest() {
  const manifest = join(FIXTURES, "mpl-crate", "Cargo.toml");
  for (const config of ["deny.toml", "tools/cbindgen/deny.toml"]) {
    const run = deny(
      ["--locked", "--offline", "--manifest-path", manifest, "--config", join(RUNTIME, config), "check", "licenses"],
      FIXTURES,
    );
    // The failure must be the license rejection on mpl-lib, not a parse error
    // or a warning that merely quotes "MPL-2.0" (cbindgen's exception does).
    if (run.status === 0 || !/error\[rejected\]/.test(run.output) || !run.output.includes("mpl-lib")) {
      throw new Error(`an MPL-2.0 crate did not fail the license check under ${config}:\n${run.output}`);
    }
  }
  console.log("MPL-2.0 crate: fails, as it must");
}

function runFixtures() {
  for (const path of ["advisory-db", "unsound-advisory-db", "mpl-crate"]) {
    if (!existsSync(join(FIXTURES, path))) {
      throw new Error(`missing fixture ${path}`);
    }
  }
  const work = mkdtempSync(join(tmpdir(), "cesium-deny-"));
  try {
    advisoryTest(work);
    mplTest();
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const flag = process.argv[2];
  if (flag === "--version") {
    console.log(DENY_VERSION);
  } else if (flag === undefined || flag === "--fixtures") {
    checkVersion();
    if (flag === "--fixtures") {
      runFixtures();
    } else {
      runChecks();
    }
  } else {
    console.error("usage: deny.mjs [--fixtures | --version]");
    process.exit(2);
  }
}
