import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { describe, expect, it } from "vitest";
import { commandFor, hitldCheckCommand } from "../bench/suite/docsExport.mjs";
import {
  binCommand,
  npmCommand,
  npmScript,
} from "../scripts/release/nodeTools.mjs";

// How the Docs export and the build start their tools (CS-1705). Since Node's
// April 2024 security releases (CVE-2024-27980), Node refuses to start a
// `.cmd` file (`npx.cmd`, `npm.cmd`, a `.bin` shim) on Windows without a
// shell, and a shell would parse the arguments. So each
// tool starts as `node <its own script> …`, on Windows and macOS alike.

const repo = join(import.meta.dirname, "..");
const page = join("handbook", "dist", "staging", "page.html");

describe("the export's privacy check", () => {
  it("runs hitld's own script under node, with no npx and no .cmd, on every platform", () => {
    const command = hitldCheckCommand(page, { root: repo });
    expect(command.file).toBe(process.execPath);
    const [script, ...rest] = command.args as [string, ...string[]];
    expect(rest).toEqual(["publish", "check", "--file", page]);
    expect(isAbsolute(script)).toBe(true);
    expect(script).toMatch(/human-in-the-lead.*hitld\.mjs$/);
    expect(existsSync(script)).toBe(true);
    for (const part of [command.file, ...command.args]) {
      expect(part).not.toMatch(/\bnpx\b|\.cmd$/);
    }
  });

  it("names the missing package where hitld isn't installed", () => {
    expect(() =>
      hitldCheckCommand(page, { root: join(repo, "bench", "suite") }),
    ).not.toThrow(); // resolved upward from the folder, as Node does
    expect(() => hitldCheckCommand(page, { root: "/nowhere/at/all" })).toThrow(
      /human-in-the-lead isn't installed here/,
    );
  });

  it("starts a build step under nice -n 5 where there is a nice, and plain on Windows", () => {
    const node = "node";
    const args = ["script.mjs", "--flag"];
    for (const platform of ["darwin", "linux"] as const) {
      expect(commandFor(node, args, { nice: true, platform })).toEqual({
        file: "nice",
        args: ["-n", "5", node, ...args],
      });
    }
    expect(commandFor(node, args, { nice: true, platform: "win32" })).toEqual({
      file: node,
      args,
    });
    expect(commandFor(node, args, { nice: false, platform: "darwin" })).toEqual(
      { file: node, args },
    );
  });
});

describe("the build's npm and attw", () => {
  const exists = (known: string[]) => (path: string) =>
    known.some((k) => path.replaceAll("\\", "/") === k);

  it("finds npm's script beside node, per platform", () => {
    expect(
      npmScript({
        node: "/usr/local/bin/node",
        env: {},
        platform: "darwin",
        exists: exists(["/usr/local/lib/node_modules/npm/bin/npm-cli.js"]),
      })?.replaceAll("\\", "/"),
    ).toBe("/usr/local/lib/node_modules/npm/bin/npm-cli.js");
    expect(
      npmScript({
        node: "C:/Program Files/nodejs/node.exe",
        env: {},
        platform: "win32",
        exists: exists([
          "C:/Program Files/nodejs/node_modules/npm/bin/npm-cli.js",
        ]),
      }),
    ).toMatch(/nodejs.node_modules.npm.bin.npm-cli\.js$/);
  });

  it("starts npm as node plus its script, never `npm` or npm.cmd, and never pnpm's script", () => {
    const script = "/n/lib/node_modules/npm/bin/npm-cli.js";
    const found = npmCommand(["pack", "--json"], {
      node: "/n/bin/node",
      env: { npm_execpath: script },
      platform: "win32",
      exists: exists([script]),
    });
    expect(found).toEqual({
      file: "/n/bin/node",
      args: [script, "pack", "--json"],
      options: {},
    });
  });

  it("fails, saying what it looked for, where npm's script isn't found: no shell, no bare npm", () => {
    // pnpm's script isn't npm's; with no npm beside node, it throws.
    for (const platform of ["win32", "darwin"] as const) {
      expect(() =>
        npmCommand(["pack", "--json"], {
          node: "/n/bin/node",
          env: { npm_execpath: "/p/pnpm.cjs" },
          platform,
          exists: exists(["/p/pnpm.cjs"]),
        }),
      ).toThrow(
        /npm-cli\.js.*wasn't found beside node \(\/n\/bin\/node\).*npm_execpath/s,
      );
    }
  });

  it("starts attw as node plus its script", () => {
    const command = binCommand(repo, "@arethetypeswrong/cli", "attw", [
      "a.tgz",
      "--no-color",
    ]);
    expect(command.file).toBe(process.execPath);
    expect(command.args.slice(1)).toEqual(["a.tgz", "--no-color"]);
    expect(existsSync(command.args[0]!)).toBe(true);
    expect(dirname(command.args[0]!)).toMatch(/arethetypeswrong/);
    expect(() => binCommand(repo, "no-such-package-here", "x", [])).toThrow(
      /isn't installed here/,
    );
  });

  it("leaves no bare npm or .bin spawn in the packed checks", () => {
    const source = readFileSync(join(repo, "scripts/build/pack.mjs"), "utf8");
    expect(source).not.toMatch(/execFileSync\(\s*"npm"/);
    expect(source).not.toMatch(/"\.bin"/);
    expect(source).toMatch(/npmCommand\(/);
    expect(source).toMatch(/binCommand\(/);
  });
});
