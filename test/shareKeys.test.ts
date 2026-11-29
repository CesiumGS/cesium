// The Google Maps key and the iTwin share key (CS-359): read only in
// development or pasted, never in a build, and passed to a headless Dyno run
// at run time the way CS-1127 passes the ion token. Every key here is a made
// up marker, never a real one.
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BUILD_SECRET_NAMES,
  SHARE_KEY_NAMES,
} from "../scripts/buildSecretNames.ts";
import { keepEnvSecretsOut } from "../scripts/vitePluginEnvSecrets.ts";
import {
  HIDDEN,
  SHARE_KEYS_MODULE,
  SHARE_KEY_STORAGE,
  copyEnvWithoutToken,
  headlessDevServer,
  headlessKeys,
  keysForTrees,
  secretKinds,
  parseEnv,
  redactor,
  runIon,
  seedToken,
} from "../bench/suite/headlessToken.mjs";
import { buildBench, checkBuildForTokens } from "../bench/suite/frozen.mjs";
import { LabRefusal, main as labMain } from "../bench/suite/commands/lab.mjs";
import {
  GOOGLE_MAPS_KEY_STORAGE,
  ITWIN_SHARE_KEY_STORAGE,
  googleMapsKey,
  itwinShareKey,
  saveShareKey,
} from "../bench/suite/shareKeys.ts";

const scratch = mkdtempSync(join(tmpdir(), "share-keys-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** Markers no real key looks like, long enough for the build guard (16). */
const google = `AIza-marker+${randomBytes(12).toString("hex")}/g=`;
const itwin = `itwin-marker+${randomBytes(12).toString("hex")}/s=`;

/** Every form a key could take in an output. */
const forms = (key: string): string[] => [
  key,
  encodeURIComponent(key),
  Buffer.from(key).toString("base64"),
  Buffer.from(key).toString("base64").replace(/=+$/, ""),
  Buffer.from(key).toString("base64url"),
];
const leaks = (text: string, key: string): string[] =>
  forms(key).filter((f) => text.includes(f));

/** Vitest loads .env.local into process.env: set these aside for the file. */
const NAMES = [...SHARE_KEY_NAMES, "VITE_ION_TOKEN"];
const aside = new Map<string, string>();
for (const name of NAMES) {
  if (Object.hasOwn(process.env, name)) {
    aside.set(name, process.env[name] as string);
    delete process.env[name];
  }
}
afterAll(() => {
  for (const [name, value] of aside) {
    process.env[name] = value;
  }
});

/** A Web Storage over a Map, for Node. */
function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, String(v)),
  };
}

describe("the names no build may hold", () => {
  it("are the ion token and both share keys, in one list", () => {
    expect(BUILD_SECRET_NAMES).toEqual([
      "VITE_ION_TOKEN",
      "VITE_GOOGLE_MAPS_KEY",
      "VITE_ITWIN_SHARE_KEY",
    ]);
  });

  it("keepEnvSecretsOut reads all of them as undefined in builds", () => {
    const plugin = keepEnvSecretsOut();
    const config = (
      plugin.config as () => { define: Record<string, string> }
    )();
    for (const name of BUILD_SECRET_NAMES) {
      expect(config.define[`import.meta.env.${name}`]).toBe("undefined");
    }
  });

  it("only shareKeys.ts reads the share keys in Dyno's sources, and only in dev", () => {
    const root = fileURLToPath(new URL("..", import.meta.url));
    const readers = new Map<string, string>();
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          walk(path);
        } else if (/\.(ts|tsx|mts|mjs)$/.test(name)) {
          const text = readFileSync(path, "utf8");
          if (
            /import\.meta\.env\.VITE_(GOOGLE_MAPS_KEY|ITWIN_SHARE_KEY)|import\.meta\.env\[/.test(
              text,
            )
          ) {
            readers.set(path.slice(root.length), text);
          }
        }
      }
    };
    for (const dir of [
      "bench",
      "parity",
      "examples",
      ...["core", "time", "frames", "crs", "measure", "ui", "cesium"].map(
        (name) => `packages/${name}/src`,
      ),
      "lab",
      "spikes",
      "demo",
    ]) {
      if (existsSync(join(root, dir))) {
        walk(join(root, dir));
      }
    }
    expect([...readers.keys()]).toEqual([
      join("bench", "suite", "shareKeys.ts"),
    ]);
    const source = readers.get(join("bench", "suite", "shareKeys.ts")) ?? "";
    for (const name of SHARE_KEY_NAMES) {
      expect(source).toMatch(
        new RegExp(
          `import\\.meta\\.env\\.DEV\\s*\\?\\s*nonEmpty\\(import\\.meta\\.env\\.${name}`,
        ),
      );
    }
  });
});

describe("a key pasted in the page", () => {
  const real = {
    session: globalThis.sessionStorage,
    local: globalThis.localStorage,
  };
  beforeEach(() => {
    Object.defineProperty(globalThis, "sessionStorage", {
      value: memoryStorage(),
      configurable: true,
    });
    Object.defineProperty(globalThis, "localStorage", {
      value: memoryStorage(),
      configurable: true,
    });
  });
  afterEach(() => {
    Object.defineProperty(globalThis, "sessionStorage", {
      value: real.session,
      configurable: true,
    });
    Object.defineProperty(globalThis, "localStorage", {
      value: real.local,
      configurable: true,
    });
  });

  it("is read from this session's storage, under keys that are not secrets", () => {
    expect(googleMapsKey()).toBeUndefined();
    expect(itwinShareKey()).toBeUndefined();
    sessionStorage.setItem(GOOGLE_MAPS_KEY_STORAGE, ` ${google} `);
    sessionStorage.setItem(ITWIN_SHARE_KEY_STORAGE, itwin);
    expect(googleMapsKey()).toBe(google);
    expect(itwinShareKey()).toBe(itwin);
    // The runner and the page agree on the storage keys.
    expect(SHARE_KEY_STORAGE).toEqual({
      VITE_GOOGLE_MAPS_KEY: GOOGLE_MAPS_KEY_STORAGE,
      VITE_ITWIN_SHARE_KEY: ITWIN_SHARE_KEY_STORAGE,
    });
  });

  it("is kept for the session only, never on the device, and cleared by an empty value", () => {
    saveShareKey(ITWIN_SHARE_KEY_STORAGE, itwin);
    expect(sessionStorage.getItem(ITWIN_SHARE_KEY_STORAGE)).toBe(itwin);
    expect(localStorage.length).toBe(0);
    saveShareKey(ITWIN_SHARE_KEY_STORAGE, "  ");
    expect(itwinShareKey()).toBeUndefined();
  });
});

describe("a headless run's keys", () => {
  it("reads both names as the dev server would: the environment first, then the env files", () => {
    const dir = mkdtempSync(join(scratch, "env-"));
    writeFileSync(
      join(dir, ".env"),
      `VITE_GOOGLE_MAPS_KEY=old-${google}\nVITE_ITWIN_SHARE_KEY="${itwin}"\n`,
    );
    writeFileSync(join(dir, ".env.local"), `VITE_GOOGLE_MAPS_KEY=${google}\n`);
    expect(headlessKeys(dir, {})).toEqual({
      VITE_GOOGLE_MAPS_KEY: google,
      VITE_ITWIN_SHARE_KEY: itwin,
    });
    // Set in the environment, even empty, it decides.
    expect(
      headlessKeys(dir, {
        VITE_GOOGLE_MAPS_KEY: "",
        VITE_ITWIN_SHARE_KEY: "e",
      }),
    ).toEqual({ VITE_ITWIN_SHARE_KEY: "e" });
    expect(headlessKeys(mkdtempSync(join(scratch, "none-")), {})).toEqual({});
  });

  it("runIon carries the keys and hides them and the token in every form", () => {
    const dir = mkdtempSync(join(scratch, "ion-"));
    writeFileSync(
      join(dir, ".env.local"),
      `VITE_GOOGLE_MAPS_KEY=${google}\nVITE_ITWIN_SHARE_KEY=${itwin}\n`,
    );
    const ion = runIon(dir, {
      env: {
        DYNO_STATE: mkdtempSync(join(scratch, "st-")),
        DYNO_TOKEN_KEYCHAIN: "off",
      },
      needed: false,
    });
    expect(ion.keys).toEqual({
      VITE_GOOGLE_MAPS_KEY: google,
      VITE_ITWIN_SHARE_KEY: itwin,
    });
    const text = forms(google).concat(forms(itwin)).join(" | ");
    const hidden = ion.redact(text);
    expect(leaks(hidden, google)).toEqual([]);
    expect(leaks(hidden, itwin)).toEqual([]);
    expect(hidden).toContain(HIDDEN);
    expect(redactor(undefined, [google])(`k=${google}`)).toBe(`k=${HIDDEN}`);
    // The note names where, never a value.
    expect(ion.note).not.toContain(google);
  });

  it("seeds them into sessionStorage under the page's keys, on this machine's pages only", async () => {
    const calls: Array<{ args: unknown[]; fn: unknown }> = [];
    const context = {
      addInitScript: async (fn: unknown, ...args: unknown[]) => {
        calls.push({ fn, args });
      },
    };
    await expect(
      seedToken(context, undefined, ["https://bench.example.com"], {
        keys: { VITE_GOOGLE_MAPS_KEY: google },
      }),
    ).rejects.toThrow(/only to pages served from this machine/);
    expect(calls).toEqual([]);
    // Nothing to seed: no script at all.
    await seedToken(context, undefined, ["http://localhost:5193"], {
      keys: {},
    });
    expect(calls).toEqual([]);
    await seedToken(context, undefined, ["http://localhost:5193"], {
      keys: { VITE_GOOGLE_MAPS_KEY: google, VITE_ITWIN_SHARE_KEY: itwin },
    });
    expect(calls.length).toBe(1);
    const stored = new Map<string, string>();
    const own = "http://localhost:5193";
    Object.defineProperty(globalThis, "location", {
      value: { origin: own },
      configurable: true,
    });
    Object.defineProperty(globalThis, "sessionStorage", {
      value: { setItem: (k: string, v: string) => stored.set(k, v) },
      configurable: true,
    });
    const runAt = (origin: string) => {
      Object.defineProperty(globalThis, "location", {
        value: { origin },
        configurable: true,
      });
      try {
        (calls[0]!.fn as (a: unknown) => void)(calls[0]!.args[0]);
      } finally {
        delete (globalThis as Record<string, unknown>).location;
      }
    };
    try {
      // A frame or a redirect on another origin gets nothing.
      runAt("https://bench.example.com");
      expect(stored.size).toBe(0);
      runAt(own);
    } finally {
      delete (globalThis as Record<string, unknown>).sessionStorage;
    }
    expect(Object.fromEntries(stored)).toEqual({
      [GOOGLE_MAPS_KEY_STORAGE]: google,
      [ITWIN_SHARE_KEY_STORAGE]: itwin,
    });
  });

  it("names what it would send when it refuses a page off this machine", async () => {
    const context = { addInitScript: async () => {} };
    await expect(
      seedToken(context, undefined, ["https://bench.example.com"], {
        keys: { VITE_GOOGLE_MAPS_KEY: google },
      }),
    ).rejects.toThrow(
      /^the Google Maps key goes only to pages served from this machine/,
    );
    await expect(
      seedToken(context, "a-token-of-16-chars", ["https://bench.example.com"], {
        keys: { VITE_GOOGLE_MAPS_KEY: google, VITE_ITWIN_SHARE_KEY: itwin },
      }),
    ).rejects.toThrow(
      /^the ion token, the Google Maps key and the iTwin share key go only to pages served from this machine/,
    );
    expect(secretKinds(undefined, { VITE_ITWIN_SHARE_KEY: itwin })).toBe(
      "the iTwin share key",
    );
  });

  it("lab refuses a server off this machine when it holds only keys, by name and with the flag", async () => {
    const refused = labMain(["precision"], {
      env: {
        DYNO_STATE: mkdtempSync(join(scratch, "lab-state-")),
        DYNO_TOKEN_KEYCHAIN: "off",
        VITE_ION_TOKEN: "",
        VITE_GOOGLE_MAPS_KEY: google,
        VITE_ITWIN_SHARE_KEY: "",
        BENCH_URL: "https://bench.example.com",
      },
    });
    await expect(refused).rejects.toBeInstanceOf(LabRefusal);
    const message = String(await refused.catch((e: Error) => e.message));
    expect(message).toMatch(
      /^the Google Maps key goes only to pages served from this machine.*--allow-remote-token allows it$/,
    );
    expect(leaks(message, google)).toEqual([]);
  });

  it("withholds the Google key from every page when a served tree predates CS-359", () => {
    const trees = [
      { root: "/new", label: "the working tree" },
      { root: "/old", label: "0123456789ab" },
    ];
    const keys = { VITE_GOOGLE_MAPS_KEY: google, VITE_ITWIN_SHARE_KEY: itwin };
    // Every tree reads the keys at run time: both are seeded.
    const all = keysForTrees(keys, trees, { exists: () => true });
    expect(all).toEqual({ keys, withheld: undefined });
    // One tree has no shareKeys.ts: the Google key goes to no page, and
    // the run says which tree and why, without the value.
    const some = keysForTrees(keys, trees, {
      exists: (path: string) => path === join("/new", SHARE_KEYS_MODULE),
    });
    expect(some.keys).toEqual({ VITE_ITWIN_SHARE_KEY: itwin });
    expect(some.withheld).toMatchObject({
      names: ["VITE_GOOGLE_MAPS_KEY"],
      trees: ["0123456789ab"],
    });
    expect(some.withheld?.note).toMatch(
      /^the Google Maps key is withheld from every page: 0123456789ab predates CS-359/,
    );
    expect(leaks(JSON.stringify(some.withheld), google)).toEqual([]);
    // No Google key to withhold: nothing changes, nothing is said.
    expect(
      keysForTrees({ VITE_ITWIN_SHARE_KEY: itwin }, trees, {
        exists: () => false,
      }),
    ).toEqual({ keys: { VITE_ITWIN_SHARE_KEY: itwin }, withheld: undefined });
  });

  it("suite run withholds by keysForTrees over every served tree and records it", () => {
    const source = readFileSync(
      fileURLToPath(
        new URL("../bench/suite/commands/suite.mjs", import.meta.url),
      ),
      "utf8",
    );
    // After the engines resolve (every snapshot served), before any page.
    const resolved = source.indexOf("byspec.set(spec, config.id);");
    const check = source.indexOf("keysForTrees(ion.keys, [");
    const firstPage = source.indexOf("await runOne(");
    expect(resolved).toBeGreaterThan(0);
    expect(check).toBeGreaterThan(resolved);
    expect(firstPage).toBeGreaterThan(check);
    expect(source).toMatch(/\.\.\.\[\.\.\.snapshotServers\.keys\(\)\]/);
    expect(source).toMatch(/ion = \{ \.\.\.ion, keys: shareKeyTrees\.keys \}/);
    // The record holds a plain state, with the trees in a field of their own.
    expect(source).toMatch(
      /shareKeys: \{\s+googleMaps: shareKeyTrees\.withheld\s+\? "withheld"/,
    );
    expect(source).toContain(
      "googleMapsWithheldBy: shareKeyTrees.withheld.trees",
    );
    // Both frozen builds are searched for every key, a withheld one too.
    const served = [
      ...source.matchAll(/await serveBuild\([^)]*?\{([^}]*)\}/gs),
    ];
    expect(served.length).toBe(2);
    for (const [, options] of served) {
      expect(options).toMatch(/^\s*keys,$/m);
      expect(options).not.toMatch(/keys: ion\.keys/);
    }
  });

  it("every dev server a headless command starts goes through headlessDevServer", () => {
    const root = fileURLToPath(new URL("..", import.meta.url));
    for (const file of [
      "bench/suite/commands/suite.mjs",
      "bench/suite/images.mjs",
      "bench/suite/commands/lab.mjs",
      "bench/trace.mjs",
    ]) {
      const source = readFileSync(join(root, file), "utf8");
      expect(source, file).toContain("headlessDevServer(createServer, {");
      expect(source, file).not.toMatch(/await createServer\(\{/);
    }
    // suite run has two: --dev's own server and a snapshot's fallback.
    const suite = readFileSync(
      join(root, "bench/suite/commands/suite.mjs"),
      "utf8",
    );
    expect(suite.split("headlessDevServer(createServer, {").length - 1).toBe(2);
    // coldstart's trees start with no secret name in their environment.
    expect(
      readFileSync(join(root, "bench/suite/coldStart.mjs"), "utf8"),
    ).toMatch(/env: withoutSecrets\(\{ \.\.\.process\.env, \.\.\.env \}\)/);
  });

  it("copies env files into frozen trees without any of the three", () => {
    const dir = mkdtempSync(join(scratch, "copy-"));
    const from = join(dir, "from.env");
    const to = join(dir, "to.env");
    writeFileSync(
      from,
      `VITE_GOOGLE_MAPS_KEY=${google}\nexport VITE_ITWIN_SHARE_KEY = "${itwin}"\nVITE_ION_TOKEN=x\nOTHER=1\n`,
    );
    copyEnvWithoutToken(from, to);
    const copied = readFileSync(to, "utf8");
    expect(leaks(copied, google)).toEqual([]);
    expect(leaks(copied, itwin)).toEqual([]);
    expect(parseEnv(copied)).toEqual({ OTHER: "1" });
  });
});

describe("no frozen build holds either key", () => {
  function oldTree() {
    const root = realpathSync(mkdtempSync(join(scratch, "old-tree-")));
    mkdirSync(join(root, "bench", "suite"), { recursive: true });
    writeFileSync(join(root, "vite.config.ts"), "export default {};\n");
    writeFileSync(
      join(root, "bench", "suite", "suite.html"),
      '<!doctype html><script type="module" src="./main.js"></script>\n',
    );
    // Production code that reads both keys with no guard, and the whole env.
    writeFileSync(
      join(root, "bench", "suite", "main.js"),
      "globalThis.g = import.meta.env.VITE_GOOGLE_MAPS_KEY;\nglobalThis.i = import.meta.env.VITE_ITWIN_SHARE_KEY;\nglobalThis.all = JSON.stringify(import.meta.env);\n",
    );
    return root;
  }
  const filesUnder = (dir: string): Array<[string, string]> => {
    const out: Array<[string, string]> = [];
    const walk = (d: string) => {
      for (const name of readdirSync(d)) {
        const path = join(d, name);
        if (statSync(path).isDirectory()) {
          walk(path);
        } else {
          out.push([path, readFileSync(path).toString("latin1")]);
        }
      }
    };
    walk(dir);
    return out;
  };

  it("a build of old code with both keys in the environment never holds them", async () => {
    const vite = await import("vite");
    const root = oldTree();
    process.env.VITE_GOOGLE_MAPS_KEY = google;
    process.env.VITE_ITWIN_SHARE_KEY = itwin;
    try {
      await buildBench(vite, root, "old-sha", undefined, {
        keys: { VITE_GOOGLE_MAPS_KEY: google, VITE_ITWIN_SHARE_KEY: itwin },
      });
      // The environment is as it was.
      expect(process.env.VITE_GOOGLE_MAPS_KEY).toBe(google);
      expect(process.env.VITE_ITWIN_SHARE_KEY).toBe(itwin);
    } finally {
      delete process.env.VITE_GOOGLE_MAPS_KEY;
      delete process.env.VITE_ITWIN_SHARE_KEY;
    }
    const out = filesUnder(join(root, "dist-bench"));
    expect(out.length).toBeGreaterThan(1);
    for (const key of [google, itwin]) {
      expect(out.filter(([, text]) => leaks(text, key).length)).toEqual([]);
    }
  }, 120_000);

  it("a cached build that holds one is removed, naming the key and never its value", () => {
    const planted: Array<[name: string, value: string]> = [
      ["VITE_GOOGLE_MAPS_KEY", google],
      ["VITE_ITWIN_SHARE_KEY", itwin],
    ];
    for (const [name, value] of planted) {
      const outDir = join(mkdtempSync(join(scratch, "cached-")), "dist-bench");
      mkdirSync(join(outDir, "assets"), { recursive: true });
      writeFileSync(join(outDir, ".sha"), "old-sha");
      writeFileSync(
        join(outDir, "assets", "a.js"),
        `x=${JSON.stringify(Buffer.from(value).toString("base64"))}`,
      );
      let message = "";
      try {
        checkBuildForTokens(outDir, [], { [name]: value });
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toBe(
        `${name} was in the build (assets/a.js); the build was removed`,
      );
      expect(leaks(message, value)).toEqual([]);
      expect(existsSync(outDir)).toBe(false);
    }
  });

  it("a clean build passes, and short or empty keys are not searched for", () => {
    const outDir = join(mkdtempSync(join(scratch, "clean-")), "dist-bench");
    mkdirSync(outDir, { recursive: true });
    // A short value (under 8 characters) would match by chance: it is in
    // the file, and the build still stands.
    writeFileSync(join(outDir, "a.js"), "nothing here but short1");
    checkBuildForTokens(outDir, [], {
      VITE_GOOGLE_MAPS_KEY: google,
      VITE_ITWIN_SHARE_KEY: "short1",
    });
    checkBuildForTokens(outDir, [], { VITE_ITWIN_SHARE_KEY: "" });
    expect(existsSync(join(outDir, "a.js"))).toBe(true);
  });

  it("a production build of shareKeys.ts holds neither key, even without keepEnvSecretsOut", async () => {
    // Vite inlines every VITE_ variable a build reads from the env files;
    // shareKeys.ts reads them only under import.meta.env.DEV, so the
    // production build drops them with their branch.
    const vite = await import("vite");
    const root = realpathSync(mkdtempSync(join(scratch, "prod-")));
    writeFileSync(
      join(root, ".env.local"),
      `VITE_GOOGLE_MAPS_KEY=${google}\nVITE_ITWIN_SHARE_KEY=${itwin}\n`,
    );
    const module = fileURLToPath(
      new URL("../bench/suite/shareKeys.ts", import.meta.url),
    );
    writeFileSync(
      join(root, "main.js"),
      `import { googleMapsKey, itwinShareKey } from ${JSON.stringify(module)};\nglobalThis.k = [googleMapsKey(), itwinShareKey()];\n`,
    );
    writeFileSync(
      join(root, "index.html"),
      '<!doctype html><script type="module" src="./main.js"></script>\n',
    );
    // Vitest sets NODE_ENV=test, and Vite takes a set NODE_ENV over the
    // mode: a real build has NODE_ENV=production, so this one does too.
    const nodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      await vite.build({
        root,
        configFile: false,
        envDir: root,
        logLevel: "error",
        mode: "production",
        build: { outDir: join(root, "dist"), emptyOutDir: true },
      });
    } finally {
      process.env.NODE_ENV = nodeEnv;
    }
    const out = filesUnder(join(root, "dist"));
    expect(out.length).toBeGreaterThan(1);
    for (const key of [google, itwin]) {
      expect(out.filter(([, text]) => leaks(text, key).length)).toEqual([]);
    }
  });
});

describe("the paste field", () => {
  it("is a text input masked with CSS, never a password field, and no form", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { ShareKeyField } =
      await import("../bench/suite/views/ShareKeyField.tsx");
    const html = renderToStaticMarkup(
      createElement(ShareKeyField, {
        label: "iTwin share key",
        onUse: () => {},
      }),
    );
    expect(html).not.toMatch(/<form/i);
    // The browser's password manager looks only at password fields.
    expect(html).not.toMatch(/type="password"/i);
    expect(html).toMatch(/<input[^>]*type="text"/i);
    expect(html).toMatch(/<input[^>]*autocomplete="off"/i);
    expect(html).toMatch(/<input[^>]*spellcheck="false"/i);
    expect(html).toMatch(/<input[^>]*autocapitalize="off"/i);
    // Without CSS.supports (as here), the text is transparent.
    expect(html).toMatch(/<input[^>]*data-masked="transparent"/i);
    // The button submits nothing: it is a plain button.
    expect(html).not.toMatch(/type="submit"/);
    // And the Viewer's iTwin tab uses it, with no form of its own.
    const viewer = readFileSync(
      fileURLToPath(
        new URL("../bench/suite/views/Viewer.tsx", import.meta.url),
      ),
      "utf8",
    );
    expect(viewer).toContain("<ShareKeyField");
    expect(viewer).not.toMatch(/<form/);
    // viewer.css masks both ways.
    const css = readFileSync(
      fileURLToPath(
        new URL("../bench/suite/views/viewer.css", import.meta.url),
      ),
      "utf8",
    );
    expect(css).toMatch(
      /input\[data-masked="text-security"\]\s*\{\s*-webkit-text-security: disc;/,
    );
    expect(css).toMatch(
      /input\[data-masked="transparent"\]\s*\{\s*color: transparent;/,
    );
  });

  it("masks with -webkit-text-security where the browser has it", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { ShareKeyField } =
      await import("../bench/suite/views/ShareKeyField.tsx");
    const had = Object.getOwnPropertyDescriptor(globalThis, "CSS");
    Object.defineProperty(globalThis, "CSS", {
      value: {
        supports: (property: string, value: string) =>
          property === "-webkit-text-security" && value === "disc",
      },
      configurable: true,
    });
    try {
      const html = renderToStaticMarkup(
        createElement(ShareKeyField, { label: "key", onUse: () => {} }),
      );
      expect(html).toMatch(/<input[^>]*data-masked="text-security"/i);
      expect(html).not.toMatch(/type="password"/i);
    } finally {
      if (had) {
        Object.defineProperty(globalThis, "CSS", had);
      } else {
        delete (globalThis as Record<string, unknown>).CSS;
      }
    }
  });
});

describe("a headless run's dev servers", () => {
  /** A tree whose page reads both keys, and the whole env, with no guard. */
  function tree(env: string) {
    const root = realpathSync(mkdtempSync(join(scratch, "dev-tree-")));
    writeFileSync(join(root, ".env.local"), env);
    writeFileSync(
      join(root, "main.js"),
      "globalThis.g = import.meta.env.VITE_GOOGLE_MAPS_KEY;\nglobalThis.i = import.meta.env.VITE_ITWIN_SHARE_KEY;\nglobalThis.all = JSON.stringify(import.meta.env);\n",
    );
    return root;
  }
  const served = async (
    root: string,
    start: typeof import("../bench/suite/headlessToken.mjs").headlessDevServer,
  ) => {
    const vite = await import("vite");
    const server = await start(vite.createServer, {
      root,
      configFile: false,
      logLevel: "error",
      server: { middlewareMode: true, hmr: false, watch: null },
      optimizeDeps: { noDiscovery: true, include: [] },
    });
    try {
      return (await server.transformRequest("/main.js"))?.code ?? "";
    } finally {
      await server.close();
    }
  };

  it("HEAD's page gets no key from .env.local; other settings stay", async () => {
    const root = tree(
      `VITE_GOOGLE_MAPS_KEY=${google}\nVITE_ITWIN_SHARE_KEY=${itwin}\nVITE_OTHER_SETTING=kept-setting\n`,
    );
    const code = await served(root, headlessDevServer);
    expect(leaks(code, google)).toEqual([]);
    expect(leaks(code, itwin)).toEqual([]);
    expect(code).toContain("kept-setting");
    // The tree's own env file is untouched.
    expect(readFileSync(join(root, ".env.local"), "utf8")).toContain(google);
  }, 60_000);

  it("an old tree gets no key from the shell environment either, and the environment comes back", async () => {
    const root = tree("VITE_OTHER_SETTING=kept-setting\n");
    process.env.VITE_GOOGLE_MAPS_KEY = google;
    process.env.VITE_ITWIN_SHARE_KEY = itwin;
    try {
      const code = await served(root, headlessDevServer);
      expect(leaks(code, google)).toEqual([]);
      expect(leaks(code, itwin)).toEqual([]);
      expect(process.env.VITE_GOOGLE_MAPS_KEY).toBe(google);
      expect(process.env.VITE_ITWIN_SHARE_KEY).toBe(itwin);
    } finally {
      delete process.env.VITE_GOOGLE_MAPS_KEY;
      delete process.env.VITE_ITWIN_SHARE_KEY;
    }
  }, 60_000);

  it("each layer holds on its own: the define, the env files and the environment", async () => {
    const root = tree(
      `VITE_GOOGLE_MAPS_KEY=${google}\nVITE_OTHER_SETTING=kept-setting\n`,
    );
    const env: Record<string, string | undefined> = {
      VITE_ITWIN_SHARE_KEY: itwin,
      PATH_LIKE: "kept",
    };
    let seen:
      | {
          config: Record<string, unknown>;
          env: Record<string, string | undefined>;
        }
      | undefined;
    const fake = async (config: Record<string, unknown>) => {
      seen = { config, env: { ...env } };
      return "server";
    };
    const server = await headlessDevServer(
      fake as never,
      { root, define: { __OWN__: "1" } },
      { env },
    );
    expect(server).toBe("server");
    const config = seen!.config as {
      envDir: string;
      define: Record<string, string>;
    };
    // The define: every name undefined, over the caller's own.
    expect(config.define).toMatchObject({
      __OWN__: "1",
      "import.meta.env.VITE_ION_TOKEN": "undefined",
      "import.meta.env.VITE_GOOGLE_MAPS_KEY": "undefined",
      "import.meta.env.VITE_ITWIN_SHARE_KEY": "undefined",
    });
    // The env files: a copy without the names, the other settings kept.
    expect(config.envDir).not.toBe(root);
    const copied = parseEnv(
      readFileSync(join(config.envDir, ".env.local"), "utf8"),
    );
    expect(copied).toEqual({ VITE_OTHER_SETTING: "kept-setting" });
    // The environment: the names out while Vite reads its config, back after.
    expect(seen!.env).toEqual({ PATH_LIKE: "kept" });
    expect(env).toEqual({ VITE_ITWIN_SHARE_KEY: itwin, PATH_LIKE: "kept" });
  });

  it("a plain dev server would serve the key: what the test guards against", async () => {
    const root = tree(`VITE_GOOGLE_MAPS_KEY=${google}\n`);
    const plain = (async (create, config) =>
      create(config)) as typeof headlessDevServer;
    expect(leaks(await served(root, plain), google)).not.toEqual([]);
  }, 60_000);
});
