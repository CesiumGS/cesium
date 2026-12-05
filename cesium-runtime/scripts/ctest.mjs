// Builds the C interface's static library and runs the C test program
// against it (CS-1781).
//
//   node cesium-runtime/scripts/ctest.mjs
//
// It builds `cesium-runtime-c` with the workspace's `native` profile (which
// unwinds, so each export can catch a panic), asks rustc which system
// libraries the static library needs (`--print native-static-libs`),
// compiles c/test/jobs.c with the header in c/, links, and runs it. It also
// compiles the header alone as C++, since C++ hosts include it too.
//
// On macOS and Linux it uses `cc` and `c++`; with MSVC (`process.platform`
// "win32") it uses `cl`, from a developer command prompt. The Windows path
// has been read and not run.
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const windows = process.platform === "win32";
const OUT = join(workspace, "target", "ctest");
const LIBRARY = join(
  workspace,
  "target",
  "native",
  windows ? "cesium_runtime.lib" : "libcesium_runtime.a",
);
const INCLUDE = join(workspace, "c");
const PROGRAM = join(workspace, "c", "test", "jobs.c");
const HEADER = join(workspace, "c", "cesium_runtime.h");

function fail(message) {
  console.error(`cesium-runtime C test: ${message}`);
  process.exit(1);
}

function run(command, args) {
  const done = spawnSync(command, args, {
    cwd: workspace,
    stdio: "inherit",
  });
  if (done.error) {
    fail(`${command} didn't start: ${done.error.message}`);
  }
  if (done.status !== 0) {
    fail(`${command} exited with ${done.status}`);
  }
}

// rustc prints the system libraries a static library needs as a note on
// standard error; Cargo replays it when the build is already fresh.
const built = spawnSync(
  "cargo",
  [
    "rustc",
    "--profile",
    "native",
    "--offline",
    "--locked",
    "-p",
    "cesium-runtime-c",
    "--crate-type",
    "staticlib",
    "--",
    "--print",
    "native-static-libs",
  ],
  { cwd: workspace, encoding: "utf8", stdio: ["ignore", "inherit", "pipe"] },
);
const notes = built.stderr ?? "";
if (built.status !== 0) {
  process.stderr.write(notes);
  fail("cargo couldn't build the static library");
}
const match = /native-static-libs:\s*(.*)$/m.exec(notes);
if (!match) {
  fail("rustc didn't say which system libraries the static library needs");
}
const systemLibraries = match[1].trim().split(/\s+/).filter(Boolean);

mkdirSync(OUT, { recursive: true });
const executable = join(OUT, windows ? "jobs.exe" : "jobs");
if (windows) {
  run("cl", [
    "/nologo",
    "/W4",
    "/WX",
    // rustc's MSVC static library asks for the dynamic C runtime
    // (`/defaultlib:msvcrt` in native-static-libs), and cl defaults to the
    // static one: without /MD the link warns (LNK4098) and can fail on
    // duplicate symbols. Untested: this path hasn't run on Windows.
    "/MD",
    `/I${INCLUDE}`,
    PROGRAM,
    `/Fe${executable}`,
    `/Fo${join(OUT, "jobs.obj")}`,
    "/link",
    LIBRARY,
    ...systemLibraries,
  ]);
  run("cl", ["/nologo", "/TP", "/Zs", `/I${INCLUDE}`, HEADER]);
} else {
  run("cc", [
    "-std=c99",
    "-Wall",
    "-Wextra",
    "-Werror",
    `-I${INCLUDE}`,
    PROGRAM,
    LIBRARY,
    ...systemLibraries,
    "-o",
    executable,
  ]);
  run("c++", ["-std=c++11", "-Wall", "-Werror", "-fsyntax-only", "-x", "c++", HEADER]);
}
run(executable, []);
