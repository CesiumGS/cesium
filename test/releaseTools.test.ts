import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { npmStep } from "../scripts/packSet.mjs";
import { onNpm } from "../scripts/release/record.mjs";
import { pnpmCommand } from "../scripts/release/nodeTools.mjs";
import { publishedLatest } from "../scripts/release/stage.mjs";
import { runNpm, stageArgs } from "../scripts/release/stageTarballs.mjs";
import { planRelease, refreshLockfile } from "../scripts/release/version.mjs";

// How packSet and the release scripts start npm and pnpm (CS-1707), through
// the builders of scripts/release/nodeTools.mjs (CS-1705) with a platform,
// the paths that exist and the starting function all injected: nothing here
// starts npm. Node refuses to start `npm.cmd` on Windows without a shell
// (CVE-2024-27980), so npm runs as `node <npm's script>`, pnpm through its
// script or, on Windows, a shell with fixed arguments.

const repo = join(import.meta.dirname, "..");
const read = (file: string) => readFileSync(join(repo, file), "utf8");

type Call = { file: string; args: string[]; options: Record<string, unknown> };

/** A machine of one platform: where node is, where npm's script is, and a recorder. */
function machine(platform: "win32" | "darwin" | "linux", env = {}) {
  const node = {
    win32: "C:/Program Files/nodejs/node.exe",
    darwin: "/usr/local/bin/node",
    linux: "/opt/node/bin/node",
  }[platform];
  const npm = {
    win32: "C:/Program Files/nodejs/node_modules/npm/bin/npm-cli.js",
    darwin: "/usr/local/lib/node_modules/npm/bin/npm-cli.js",
    linux: "/opt/node/lib/node_modules/npm/bin/npm-cli.js",
  }[platform];
  const calls: Call[] = [];
  const answers: (string | Error)[] = [];
  const tools = {
    node,
    env,
    platform,
    exists: (path: string) => path.replaceAll("\\", "/") === npm,
    exec: (file: string, args: string[], options: Record<string, unknown>) => {
      calls.push({
        file,
        args: args.map((a) => a.replaceAll("\\", "/")),
        options,
      });
      const answer = answers.shift() ?? "";
      if (answer instanceof Error) {
        throw answer;
      }
      return answer;
    },
  };
  return { node, npm, calls, answers, tools };
}

const PLATFORMS = ["win32", "darwin", "linux"] as const;

describe("pnpm", () => {
  const pnpmScript = "/home/me/.local/share/pnpm/pnpm.cjs";
  it("runs as node plus its script where npm_execpath names it, on every platform", () => {
    for (const platform of PLATFORMS) {
      expect(
        pnpmCommand(["install", "--lockfile-only"], {
          node: "/n/node",
          platform,
          env: { npm_execpath: pnpmScript },
          exists: (path) => path === pnpmScript,
        }),
      ).toEqual({
        file: "/n/node",
        args: [pnpmScript, "install", "--lockfile-only"],
        options: {},
      });
    }
  });

  it("takes a shell, with its fixed arguments, only on Windows, and never npm's script", () => {
    const npmScript = "/usr/lib/node_modules/npm/bin/npm-cli.js";
    for (const env of [{}, { npm_execpath: npmScript }]) {
      const options = { env, exists: () => true };
      expect(
        pnpmCommand(["install"], { ...options, platform: "win32" }),
      ).toEqual({
        file: "pnpm",
        args: ["install"],
        options: { shell: true },
      });
      for (const platform of ["darwin", "linux"] as const) {
        expect(pnpmCommand(["install"], { ...options, platform })).toEqual({
          file: "pnpm",
          args: ["install"],
          options: {},
        });
      }
    }
  });
});

describe("the release scripts' npm", () => {
  it("npm view in the staging check: node plus npm's script, per platform", () => {
    for (const platform of PLATFORMS) {
      const m = machine(platform);
      m.answers.push("2.0.0\n");
      expect(publishedLatest("@cesium/core", m.tools)).toBe("2.0.0");
      expect(m.calls).toHaveLength(1);
      expect(m.calls[0]!.file).toBe(m.node);
      expect(m.calls[0]!.args).toEqual([
        m.npm,
        "view",
        "@cesium/core",
        "dist-tags.latest",
      ]);
      expect(m.calls[0]!.options).not.toHaveProperty("shell");
    }
  });

  it("a name npm doesn't have (E404) is undefined; any other failure is thrown", () => {
    const m = machine("win32");
    m.answers.push(
      Object.assign(new Error("npm"), { stderr: "npm error code E404" }),
    );
    expect(publishedLatest("@cesium/new", m.tools)).toBeUndefined();
    const broken = Object.assign(new Error("npm"), { stderr: "ENOTFOUND" });
    m.answers.push(broken);
    expect(() => publishedLatest("@cesium/new", m.tools)).toThrow(broken);
  });

  it("npm view in the record check: node plus npm's script, per platform", () => {
    for (const platform of PLATFORMS) {
      const m = machine(platform);
      m.answers.push("2.1.0\n", "");
      expect(onNpm("@cesium/core", "2.1.0", m.tools)).toBe(true);
      expect(onNpm("@cesium/core", "2.2.0", m.tools)).toBe(false);
      expect(m.calls.map((c) => [c.file, ...c.args])).toEqual([
        [m.node, m.npm, "view", "@cesium/core@2.1.0", "version"],
        [m.node, m.npm, "view", "@cesium/core@2.2.0", "version"],
      ]);
    }
  });

  it("npm stage publish: node plus npm's script, in the tarballs' folder, per platform", () => {
    for (const platform of PLATFORMS) {
      const m = machine(platform);
      runNpm(stageArgs("core-2.1.0.tgz", "latest", true), "/work/npm", m.tools);
      expect(m.calls).toEqual([
        {
          file: m.node,
          args: [
            m.npm,
            "stage",
            "publish",
            "./core-2.1.0.tgz",
            "--tag",
            "latest",
            "--access",
            "public",
            "--ignore-scripts",
            "--dry-run",
          ],
          options: { cwd: "/work/npm", stdio: "inherit" },
        },
      ]);
    }
  });

  it("refreshes pnpm's lockfile through pnpm, and npm's through npm's script", () => {
    const root = mkdtempSync(join(tmpdir(), "cesium-lockfile-"));
    try {
      writeFileSync(join(root, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
      const pnpmArgs = ["install", "--lockfile-only", "--ignore-scripts"];
      const pnpmScript = "/p/pnpm.cjs";
      for (const platform of PLATFORMS) {
        const own = machine(platform, { npm_execpath: pnpmScript });
        own.tools.exists = (path) => path === pnpmScript;
        refreshLockfile(root, own.tools);
        expect(own.calls).toEqual([
          {
            file: own.node,
            args: [pnpmScript, ...pnpmArgs],
            options: { cwd: root, stdio: "inherit" },
          },
        ]);
        const found = machine(platform);
        refreshLockfile(root, found.tools);
        expect(found.calls).toEqual([
          {
            file: "pnpm",
            args: pnpmArgs,
            options: {
              cwd: root,
              stdio: "inherit",
              ...(platform === "win32" ? { shell: true } : {}),
            },
          },
        ]);
      }
      rmSync(join(root, "pnpm-lock.yaml"));
      for (const platform of PLATFORMS) {
        const m = machine(platform);
        refreshLockfile(root, m.tools);
        expect(m.calls).toEqual([
          {
            file: m.node,
            args: [
              m.npm,
              "install",
              "--package-lock-only",
              "--ignore-scripts",
              "--no-audit",
              "--no-fund",
            ],
            options: { cwd: root, stdio: "inherit" },
          },
        ]);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  describe("changeset version", () => {
    const roots: string[] = [];
    afterEach(() => {
      for (const root of roots.splice(0)) {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it("runs as node plus @changesets/cli's script, in a scratch copy, never a .bin shim", () => {
      const root = mkdtempSync(join(tmpdir(), "cesium-plan-"));
      roots.push(root);
      const write = (path: string, value: unknown) => {
        mkdirSync(join(root, path, ".."), { recursive: true });
        writeFileSync(join(root, path), `${JSON.stringify(value)}\n`);
      };
      write("package.json", {
        name: "ws",
        private: true,
        workspaces: ["packages/*"],
      });
      write("packages/cesium/package.json", {
        name: "@x/next",
        version: "2.0.0",
      });
      write(".changeset/config.json", { fixed: [["@x/next"]] });
      symlinkSync(
        join(repo, "node_modules"),
        join(root, "node_modules"),
        "dir",
      );
      for (const platform of PLATFORMS) {
        const m = machine(platform);
        expect(planRelease(root, m.tools)).toEqual({
          before: "2.0.0",
          after: "2.0.0",
        });
        expect(m.calls).toHaveLength(1);
        const [call] = m.calls as [Call];
        expect(call.file).toBe(m.node);
        expect(call.args).toHaveLength(2);
        expect(call.args[0]).toMatch(/node_modules\/@changesets\/cli\/.*\.js$/);
        expect(call.args[0]).not.toMatch(/\.bin/);
        expect(call.args[1]).toBe("version");
        expect(call.options).not.toHaveProperty("shell");
        expect(call.options.cwd).not.toBe(root);
        expect(call.options.env).toMatchObject({
          pnpm_config_verify_deps_before_run: "false",
        });
      }
    });
  });
});

describe("packSet's npm", () => {
  it("npm run build, npm --version and npm pack: node plus npm's script, in the folder given, per platform", () => {
    for (const platform of PLATFORMS) {
      const m = machine(platform);
      m.answers.push("", "11.15.0\n", "[]");
      npmStep(["run", "build"], "/repo", "inherit", m.tools);
      expect(npmStep(["--version"], "/repo", undefined, m.tools)).toBe(
        "11.15.0\n",
      );
      npmStep(
        [
          "pack",
          "/repo/packages/core",
          "--json",
          "--ignore-scripts",
          "--pack-destination",
          "/w",
        ],
        "/w",
        undefined,
        m.tools,
      );
      expect(m.calls.map((c) => [c.file, ...c.args, c.options.cwd])).toEqual([
        [m.node, m.npm, "run", "build", "/repo"],
        [m.node, m.npm, "--version", "/repo"],
        [
          m.node,
          m.npm,
          "pack",
          "/repo/packages/core",
          "--json",
          "--ignore-scripts",
          "--pack-destination",
          "/w",
          "/w",
        ],
      ]);
      expect(m.calls[0]!.options.stdio).toBe("inherit");
      expect(m.calls[1]!.options.stdio).toEqual(["ignore", "pipe", "inherit"]);
      expect(m.calls.every((c) => !("shell" in c.options))).toBe(true);
    }
  });

  it("fails, saying what it looked for, where npm's script isn't found: no shell, no bare npm", () => {
    const m = machine("win32");
    m.tools.exists = () => false;
    expect(() => npmStep(["--version"], "/repo", undefined, m.tools)).toThrow(
      /npm-cli\.js.*wasn't found beside node/s,
    );
    expect(m.calls).toEqual([]);
  });
});

describe("the sources", () => {
  const FILES = [
    "scripts/packSet.mjs",
    "scripts/release/record.mjs",
    "scripts/release/stage.mjs",
    "scripts/release/stageTarballs.mjs",
    "scripts/release/version.mjs",
  ];

  it("start no bare npm, pnpm, npx or .bin shim", () => {
    for (const file of FILES) {
      const source = read(file);
      expect(source, file).not.toMatch(
        /(execFileSync|execSync|spawnSync|spawn|execFile|run)\(\s*["'`](npm|pnpm|npx)\b/,
      );
      expect(source, file).not.toMatch(/node_modules["',\s]+\.bin|\.bin["',]/);
    }
  });

  it("the release folder's helper and the two jobs that run no npm ci import only Node and the folder", () => {
    for (const file of [
      "scripts/release/nodeTools.mjs",
      "scripts/release/record.mjs",
      "scripts/release/stageTarballs.mjs",
    ]) {
      const imports = [
        ...read(file).matchAll(/^import .* from "([^"]+)";$/gm),
      ].map((m) => m[1]!);
      expect(imports.length).toBeGreaterThan(0);
      for (const from of imports) {
        expect(from, file).toMatch(/^node:|^\.\/[\w.]+\.mjs$/);
      }
    }
  });
});
