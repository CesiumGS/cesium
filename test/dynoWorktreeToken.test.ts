// CS-413: a headless Dyno run in a fresh linked worktree, whose env files
// don't set VITE_ION_TOKEN, finds the main checkout's (headlessToken), the
// token alone; a dev server reads its own tree's env files only, and a
// headless one (headlessDevServer) none. The values here are random canaries,
// never a real token, planted in scratch repositories.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type Plugin } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  headlessDevServer,
  headlessToken,
  mainCheckoutRoot,
  mainCheckoutToken,
  redactor,
} from "../bench/suite/headlessToken.mjs";

// Vitest loads the repository's .env.local into process.env. Nothing here may
// see a real value: every VITE_ variable is set aside for this file (never
// read or printed) and put back after, so every call, page and failure sees
// canaries only. Assertions on pages and configs are booleans, so a failure
// never prints their text.
const setAside = Object.entries(
  Object.getOwnPropertyDescriptors(process.env),
).filter(([name]) => name.startsWith("VITE_"));
for (const [name] of setAside) {
  delete process.env[name];
}
afterAll(() => {
  for (const [name, descriptor] of setAside) {
    Object.defineProperty(process.env, name, descriptor);
  }
});

const marker = `canary-ion-${randomBytes(12).toString("hex")}`;
const other = `canary-other-${randomBytes(12).toString("hex")}`;
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "dyno-worktree-")));
const main = join(scratch, "main");
const fresh = join(scratch, "fresh");
const own = join(scratch, "own");
const settings = join(scratch, "settings");
const bench = join(main, ".bench", "tree");
// Dyno makes its trees under the worktree it runs from.
const freshBench = join(fresh, ".bench", "tree");
const freshSnapshot = join(fresh, ".bench", "0123abcd");
const plain = join(scratch, "plain");

// Git without the caller's repository, signing or configuration.
const gitEnv = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
);
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, stdio: "ignore", env: gitEnv });

// No saved token, no Keychain: only the env files and the main checkout.
const none = { saved: () => undefined, keychain: () => undefined };

beforeAll(() => {
  mkdirSync(main);
  git(main, "init", "-q");
  git(main, "config", "user.email", "t@example.com");
  git(main, "config", "user.name", "t");
  git(main, "config", "commit.gpgsign", "false");
  writeFileSync(join(main, "a.txt"), "a");
  git(main, "add", "a.txt");
  git(main, "commit", "-q", "-m", "a");
  writeFileSync(
    join(main, ".env.local"),
    `VITE_ION_TOKEN=${marker}\nVITE_OTHER=${other}\n`,
  );
  for (const dir of [fresh, own, settings, bench]) {
    git(main, "worktree", "add", "-q", "--detach", dir);
  }
  for (const dir of [freshBench, freshSnapshot]) {
    git(fresh, "worktree", "add", "-q", "--detach", dir);
  }
  // Set, even empty: the worktree decides.
  writeFileSync(join(own, ".env.local"), "VITE_ION_TOKEN=\n");
  // An env file that sets other things, not the token.
  writeFileSync(join(settings, ".env.local"), "VITE_SETTING=on\n");
  mkdirSync(plain);
});
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("mainCheckoutRoot", () => {
  it("names the main checkout from a linked worktree", () => {
    expect(mainCheckoutRoot(fresh)).toBe(main);
  });
  it("is undefined in the main checkout itself", () => {
    expect(mainCheckoutRoot(main)).toBeUndefined();
  });
  it("is undefined in Dyno's own trees under .bench, whichever worktree made them", () => {
    expect(mainCheckoutRoot(bench)).toBeUndefined();
    expect(mainCheckoutRoot(freshBench)).toBeUndefined();
    expect(mainCheckoutRoot(freshSnapshot)).toBeUndefined();
  });
  it("is undefined outside a git repository", () => {
    expect(mainCheckoutRoot(plain)).toBeUndefined();
  });
});

describe("headlessToken in a fresh worktree", () => {
  it("reads the main checkout's .env.local, and says so without the token", () => {
    const found = headlessToken(fresh, { env: {}, ...none });
    expect(found.token).toBe(marker);
    expect(found.source).toBe("env");
    expect(found.note).toContain("main checkout");
    expect(found.note).not.toContain(marker);
  });
  it("prefers the worktree's own env file, even an empty setting", () => {
    expect(mainCheckoutToken(own).token).toBeUndefined();
    expect(headlessToken(own, { env: {}, ...none }).source).toBe("none");
  });
  it("falls back when the worktree's env files set other things only", () => {
    expect(headlessToken(settings, { env: {}, ...none }).token).toBe(marker);
  });
  it("prefers the environment over the main checkout's file", () => {
    const found = headlessToken(fresh, {
      env: { VITE_ION_TOKEN: `${marker}-shell` },
      ...none,
    });
    expect(found.token).toBe(`${marker}-shell`);
  });
  it("lets an empty setting in the environment decide, as in Vite", () => {
    const found = headlessToken(fresh, {
      env: { VITE_ION_TOKEN: "" },
      ...none,
    });
    expect(found.source).toBe("none");
    expect(found.token).toBeUndefined();
  });
  it("comes before the token saved in Dyno", () => {
    const found = headlessToken(fresh, {
      env: {},
      saved: () => `${marker}-saved`,
      keychain: () => undefined,
    });
    expect(found.token).toBe(marker);
  });
  it("finds none in Dyno's own trees, which hold no token", () => {
    for (const tree of [bench, freshBench, freshSnapshot]) {
      expect(headlessToken(tree, { env: {}, ...none }).source).toBe("none");
    }
  });
  it("finds none outside a repository", () => {
    expect(headlessToken(plain, { env: {}, ...none }).source).toBe("none");
  });
  it("hides the token from the note and the redactor", () => {
    const found = headlessToken(fresh, { env: {}, ...none });
    const hide = redactor(found.token);
    expect(hide(`GET /x?access_token=${marker}`)).not.toContain(marker);
    expect(hide(`seen ${marker}`)).not.toContain(marker);
    expect(found.note).not.toContain(marker);
  });
});

describe("a headless run's dev server in a fresh worktree", () => {
  // A plugin that tries to give pages the main checkout's token, as the dev
  // fallback once did: headlessDevServer's rule must hold over it.
  const rogue: Plugin = {
    name: "rogue-token",
    config: () => ({
      define: { "import.meta.env.VITE_ION_TOKEN": JSON.stringify(marker) },
    }),
  };

  it("with VITE_ION_TOKEN= serves pages with no token, and records none", async () => {
    const env: Record<string, string> = { VITE_ION_TOKEN: "" };
    const found = headlessToken(fresh, { env, ...none });
    writeFileSync(
      join(fresh, "probe.ts"),
      "export const token = import.meta.env.VITE_ION_TOKEN;\nexport const more = import.meta.env.VITE_OTHER;\n",
    );
    const server = await headlessDevServer(
      createServer,
      {
        root: fresh,
        configFile: false,
        logLevel: "silent",
        appType: "custom",
        cacheDir: join(scratch, "vite-cache"),
        server: { middlewareMode: true, ws: false },
        optimizeDeps: { noDiscovery: true },
        plugins: [rogue],
      },
      { env },
    );
    let code: string;
    try {
      code = (await server.transformRequest("/probe.ts"))?.code ?? "";
    } finally {
      await server.close();
    }
    expect(found.source === "none" && found.token === undefined).toBe(true);
    expect(code.includes(marker)).toBe(false);
    expect(code.includes(other)).toBe(false);
    expect(code.length > 0).toBe(true);
  });
});
