// The repository states its toolchain and the install checks it (CS-1700,
// CS-1726). The root package.json names Node 24.15 and pnpm 11.12.0 or later
// in `engines`, the packages agree on Node 24, and `packageManager` names a
// pnpm the range allows. An older pnpm stops the install (pnpm does that by
// itself); an older Node only warns, because pnpm's `engineStrict` would also
// hold every dependency to its own Node range and refuse Node 25. The docs say
// the same versions. The mismatch tests plant a version no machine has in a
// scratch project with the real `engines` shape and run the real pnpm: nothing
// here installs an old pnpm or Node.
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";

// A hang guard, not a budget: pnpm starts a process and reads no network.
const HANG_GUARD_MS = 120_000;
vi.setConfig({ testTimeout: HANG_GUARD_MS, hookTimeout: HANG_GUARD_MS });

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string): string =>
  readFileSync(resolve(root, path), "utf8");
const readJson = (path: string) =>
  JSON.parse(read(path)) as {
    engines?: Record<string, string>;
    packageManager?: string;
  };

/** The three numbers of "x.y.z", or of the "x" in ">=x". */
const numbers = (version: string): [number, number, number] => {
  const m = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(version);
  if (m === null) {
    throw new Error(`no version in ${version}`);
  }
  return [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)];
};
/** Whether `version` is at least the floor of a ">=x.y.z" range. */
const atLeast = (version: string, range: string): boolean => {
  const have = numbers(version);
  const want = numbers(range.replace(/^>=/, ""));
  for (let i = 0; i < 3; i++) {
    if (have[i] !== want[i]) {
      return have[i]! > want[i]!;
    }
  }
  return true;
};

/** Runs the real pnpm, which is `pnpm.cmd` (found through a shell) on Windows. */
const pnpm = (cwd: string, args: string[]) =>
  spawnSync("pnpm", args, {
    cwd,
    encoding: "utf8",
    shell: process.platform === "win32",
    env: { ...process.env, CI: "true", npm_config_update_notifier: "false" },
  });

const rootManifest = readJson("package.json");
const workspaceYaml = read("pnpm-workspace.yaml");
// The workspace file's settings, without its comments.
const workspaceSettings = workspaceYaml
  .split("\n")
  .filter((l) => !l.trimStart().startsWith("#"))
  .join("\n");

describe("the root manifest states the toolchain", () => {
  it("names Node 24.15 and pnpm 11.12.0 or later", () => {
    expect(rootManifest.engines).toEqual({
      node: ">=24.15",
      pnpm: ">=11.12.0",
    });
  });

  it("pins a pnpm that its own range allows, with a hash", () => {
    const pin = /^pnpm@(\d+\.\d+\.\d+)\+sha512\.[0-9a-f]+$/.exec(
      rootManifest.packageManager ?? "",
    );
    expect(pin).not.toBeNull();
    expect(atLeast(pin![1]!, rootManifest.engines!.pnpm!)).toBe(true);
  });

  it("is satisfied by the Node this suite runs on, and admits Node 25", () => {
    expect(atLeast(process.version, rootManifest.engines!.node!)).toBe(true);
    expect(atLeast("25.0.0", rootManifest.engines!.node!)).toBe(true);
  });

  it("is satisfied by the pnpm this suite runs on", () => {
    const run = pnpm(root, ["--version"]);
    expect(run.error).toBeUndefined();
    expect(atLeast(run.stdout.trim(), rootManifest.engines!.pnpm!)).toBe(true);
  });

  it("leaves engineStrict off, so an older Node warns and Node 25 installs", () => {
    expect(workspaceSettings).not.toMatch(/engine-?strict/i);
  });

  it("is matched by every package's own Node range, which stays at 24", () => {
    const folders = readdirSync(resolve(root, "packages"), {
      withFileTypes: true,
    }).filter((d) => d.isDirectory());
    const checked: string[] = [];
    for (const dir of folders) {
      const file = `packages/${dir.name}/package.json`;
      const engines = readJson(file).engines;
      if (engines === undefined) {
        continue;
      }
      // A host's install reads this: only Node 24 itself is needed at run
      // time, so it stays below the repository's own 24.15 floor.
      expect([file, engines.node]).toEqual([file, ">=24"]);
      expect(
        atLeast(numbers(rootManifest.engines!.node!).join("."), ">=24"),
      ).toBe(true);
      checked.push(file);
    }
    expect(checked.length).toBeGreaterThan(0);
  });
});

describe("the docs say the same versions", () => {
  const pnpmFloor = rootManifest.engines!.pnpm!.replace(/^>=/, "");
  const nodeFloor = rootManifest.engines!.node!.replace(/^>=/, "");

  it("AGENTS.md's toolchain line", () => {
    const line = read("AGENTS.md")
      .split("\n")
      .find((l) => l.startsWith("- Node ") && l.includes("pnpm"));
    expect(line).toBeDefined();
    expect(line).toContain(`Node ${nodeFloor} or later (`);
    expect(line).toContain(`pnpm ${pnpmFloor} or later`);
    expect(line).toContain(`npm install --global pnpm@${pnpmFloor}`);
  });

  it("the README's quick start", () => {
    const readme = read("README.md");
    expect(readme).toContain(`Node ${nodeFloor} or later`);
    expect(readme).toContain(`npm install --global pnpm@${pnpmFloor}`);
  });

  it("the packed-builds guide", () => {
    const guide = read("docs/hosts/packed-builds.md");
    expect(guide).toContain(`Node ${nodeFloor} or later`);
    expect(guide).toContain("corepack enable pnpm");
    expect(guide).toContain(`npm install --global pnpm@${pnpmFloor}`);
  });
});

describe("an install on the wrong toolchain", () => {
  const scratch = mkdtempSync(join(tmpdir(), "cesium-engines-"));
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  // The root's `engines` shape, with one range raised past any release. An
  // empty workspace needs no network. The workspace file is the plain
  // `packages: []`, which the real one matches in having no `engineStrict`.
  const install = (name: string, raise: "node" | "pnpm") => {
    const dir = join(scratch, name);
    const engines = { ...rootManifest.engines!, [raise]: ">=999.0.0" };
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name, version: "0.0.0", private: true, engines }),
    );
    writeFileSync(join(dir, "pnpm-workspace.yaml"), "packages: []\n");
    return pnpm(dir, ["install"]);
  };

  it("on an older pnpm stops, with the version it needs", () => {
    const run = install("old-pnpm", "pnpm");
    expect(run.error).toBeUndefined();
    expect(run.status).not.toBe(0);
    const out = `${run.stdout}${run.stderr}`;
    expect(out).toContain("ERR_PNPM_UNSUPPORTED_ENGINE");
    expect(out).toContain("engines.pnpm");
    expect(out).toContain(">=999.0.0");
  });

  it("on an older Node warns, with the version it needs, and installs", () => {
    const run = install("old-node", "node");
    expect(run.error).toBeUndefined();
    expect(run.status).toBe(0);
    const out = `${run.stdout}${run.stderr}`;
    expect(out).toContain("Unsupported engine");
    expect(out).toContain(">=999.0.0");
    expect(out).not.toContain("ERR_PNPM_UNSUPPORTED_ENGINE");
  });
});
