// `cesium/ion` in the browser build (CS-1696): the build's entry
// points share core's chunks, so a host that loads the engine and imports
// `resolveIonAsset` from `cesium-ion.mjs` has one request path, one
// credential class and one fetch provider, and ion's asset token renews in
// the engine's own tile requests.
//
// No network and no real token: every response is a fake transport's, the
// clock is faked, and the tokens are canaries.
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { build, defaultClientConditions } from "vite";
import { BROWSER_ENTRIES, buildBrowser } from "../scripts/build/browser.mjs";
import {
  ONE_COPY,
  browserBuildProblems,
  moduleFiles,
  reachableFrom,
} from "../scripts/build/oneCopy.ts";
import {
  installFakeNavigator,
  installGpuGlobals,
  fakeDevice,
} from "./fakeGpu.ts";
import {
  renewalScenario,
  type EngineModule,
  type IonModule,
} from "./ionRenewal.ts";

const repo = join(import.meta.dirname, "..");
let outDir = "";
let apart = "";

beforeAll(async () => {
  outDir = mkdtempSync(join(tmpdir(), "cesium-ion-"));
  await buildBrowser({ outDir, logLevel: "silent" });
  // What a host had before: the ion entry built by itself, so with a copy of
  // core of its own (a lazy chunk of its own bundle).
  apart = mkdtempSync(join(tmpdir(), "cesium-ion-apart-"));
  await build({
    configFile: false,
    root: join(repo, "packages", "cesium"),
    base: "./",
    publicDir: false,
    mode: "production",
    logLevel: "silent",
    resolve: { conditions: ["@cesium/source", ...defaultClientConditions] },
    build: {
      outDir: apart,
      emptyOutDir: true,
      target: "es2023",
      reportCompressedSize: false,
      rolldownOptions: {
        input: { "cesium-ion": BROWSER_ENTRIES["cesium-ion"]! },
        preserveEntrySignatures: "strict",
        output: {
          entryFileNames: "[name].mjs",
          chunkFileNames: "assets/[name]-[hash].mjs",
        },
      },
    },
  });
}, 180_000);
afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
  rmSync(apart, { recursive: true, force: true });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("one copy of the request path", () => {
  it("builds the ion entry beside the others", () => {
    expect(Object.keys(BROWSER_ENTRIES)).toContain("cesium-ion");
    expect(moduleFiles(outDir)).toContain("cesium-ion.mjs");
  });

  it("holds the request path, credentials and fetch provider in exactly one file the entries reach", () => {
    expect(browserBuildProblems(outDir)).toEqual([]);
  });

  it("fails on a planted second copy in any entry", () => {
    const entries = Object.keys(BROWSER_ENTRIES).map((name) => `${name}.mjs`);
    expect(entries).toHaveLength(13);
    for (const entry of entries) {
      const planted = mkdtempSync(join(tmpdir(), "cesium-planted-"));
      try {
        mkdirSync(join(planted, "assets"));
        for (const file of moduleFiles(outDir)) {
          copyFileSync(join(outDir, file), join(planted, file));
        }
        expect(browserBuildProblems(planted)).toEqual([]);
        // The entry grows a copy of what the shared chunk holds.
        appendFileSync(
          join(planted, entry),
          `;throw new TypeError("Credential: not a credential the engine made.");`,
        );
        const problems = browserBuildProblems(planted);
        expect(problems, entry).toHaveLength(1);
        expect(problems[0], entry).toContain("in 2 files");
        expect(problems[0], entry).toContain(entry);
      } finally {
        rmSync(planted, { recursive: true, force: true });
      }
    }
  });
});

describe("the one-copy check counts occurrences and follows imports", () => {
  const MARKER = "Credential: not a credential the engine made.";
  const plant = (change: (dir: string, shared: string[]) => string) => {
    const planted = mkdtempSync(join(tmpdir(), "cesium-planted-"));
    try {
      mkdirSync(join(planted, "assets"));
      for (const file of moduleFiles(outDir)) {
        copyFileSync(join(outDir, file), join(planted, file));
      }
      const entries = Object.keys(BROWSER_ENTRIES).map((n) => `${n}.mjs`);
      const shared = reachableFrom(planted, entries).filter(
        (f) => !entries.includes(f),
      );
      const file = change(planted, shared);
      return { problems: browserBuildProblems(planted), file };
    } finally {
      rmSync(planted, { recursive: true, force: true });
    }
  };

  it("fails on two copies in one shared chunk", () => {
    const { problems, file } = plant((dir, shared) => {
      const holder = shared.find((f) =>
        readFileSync(join(dir, f), "utf8").includes(MARKER),
      )!;
      appendFileSync(join(dir, holder), `;throw new TypeError("${MARKER}");`);
      return holder;
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("2 copies in 1 files");
    expect(problems[0]).toContain(file);
  });

  it("fails on a copy in a chunk reached only through an import, not an entry", () => {
    const { problems, file } = plant((dir, shared) => {
      const other = shared.find(
        (f) => !readFileSync(join(dir, f), "utf8").includes(MARKER),
      )!;
      appendFileSync(join(dir, other), `;throw new TypeError("${MARKER}");`);
      return other;
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("in 2 files");
    expect(problems[0]).toContain(file);
  });
});

describe("ion's asset token renews in the engine's tile requests", () => {
  const load = async (
    dir: string,
    entries: { engine: string; ion: string },
  ) => {
    installGpuGlobals();
    installFakeNavigator(fakeDevice({}));
    const url = (name: string) => pathToFileURL(join(dir, name)).href;
    const engine = (await import(
      /* @vite-ignore */ url(entries.engine)
    )) as EngineModule;
    const ion = (await import(
      /* @vite-ignore */ url(entries.ion)
    )) as IonModule;
    return { engine, ion };
  };

  it("from the build's own entries: the old token never reappears after the renewal", async () => {
    const { engine, ion } = await load(outDir, {
      engine: "cesium.mjs",
      ion: "cesium-ion.mjs",
    });
    const run = await renewalScenario(engine, ion);
    expect(run.renewed).toBe(true);
    expect(run.afterRenewal.length).toBeGreaterThan(0);
    expect(run.tokensAfterRenewal).toEqual([run.newToken]);
    expect(run.oldTokenAfterRenewal).toBe(false);
    expect(run.retriedAfter401).toBe(true);
  });

  it("not from an ion entry built apart, which carries a second copy of the engine and never renews", async () => {
    // Why docs/hosts/ion.md says never to mix the two: the apart entry's
    // credential class isn't the engine's, so the engine sends its headers
    // as they were and a 401 stands.
    const apartCode = moduleFiles(apart).map((f) =>
      readFileSync(join(apart, f), "utf8"),
    );
    for (const marker of Object.values(ONE_COPY)) {
      expect(
        apartCode.some((c) => c.includes(marker)),
        marker,
      ).toBe(true);
    }
    const { engine } = await load(outDir, {
      engine: "cesium.mjs",
      ion: "cesium-ion.mjs",
    });
    const ion = (await import(
      /* @vite-ignore */ pathToFileURL(join(apart, "cesium-ion.mjs")).href
    )) as IonModule;
    const run = await renewalScenario(engine, ion);
    expect(run.renewed).toBe(false);
    expect(run.loadedAll).toBe(false);
    expect(run.retriedAfter401).toBe(false);
    expect(run.assetRequests.some((r) => r.token === run.oldToken)).toBe(true);
    expect(run.assetRequests.every((r) => r.token === run.oldToken)).toBe(true);
  });
});
