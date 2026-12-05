// A host-shaped fixture (CS-1471): the packed set (scripts/packSet.mjs)
// installed into a small host application outside the workspace, its code
// bundled under Vite and under esbuild, and run: create an engine, load a
// tileset, pick, destroy.
//
// Everything is offline and hermetic. The set installs from tarballs with
// the @cesium scope pointed at an address nothing listens on
// (test/hostInstall.ts). The bundlers are the repository's own, run on the
// host's folder, so the host needs none. The run is in Node on the fake GPU
// (test/fakeGpu.ts) with content decode standing in for the browser's
// workers, so it needs no browser; a browser run of the same host
// (`test/hostFixture/page.js`) is the part this test can't make.
import { build as esbuild } from "esbuild";
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build as vite } from "vite";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  contentThroughLoadGltf,
  fakeDevice,
  installFakeNavigator,
  installGpuGlobals,
} from "./fakeGpu.ts";
import {
  answerPicks,
  hostAsset,
  hostFetch,
  partKey,
  R,
  tileOf,
  type HostCorpus,
} from "./hostCorpus.ts";
import { installHost, repo, type Host } from "./hostInstall.ts";

/** What the host's `main.js` exports (it is plain JavaScript, a host's own file). */
interface HostMain {
  createHost(options: {
    url: string;
    identity: { scope: string; property: string };
    onEngine?: (engine: Engine) => void | Promise<void>;
    placeCamera?: (view: View) => void;
  }): Promise<{
    engine: Engine;
    world: World;
    view: View;
    tileset: Awaited<ReturnType<Engine["loadTileset"]>>;
    loaded(): number;
    pick(x: number, y: number): Promise<{ key: unknown } | undefined>;
    destroy(): void;
  }>;
}

const corpus: HostCorpus = {
  url: "https://tiles.test/fixture/tileset.json",
  tiles: 1,
  primitives: 64,
  rows: 2000,
};

let host: Host;

beforeAll(() => {
  host = installHost(resolve(repo, "test/hostFixture"));
}, 300_000);

afterAll(() => {
  if (host) {
    rmSync(dirname(host.project), { recursive: true, force: true });
  }
});

/** Every file under `dir`, relative to it. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name).slice(dir.length + 1))
    .sort();
}

describe("a host application with the packed set installed", () => {
  it("resolves the umbrella and its siblings to the set, not to 1.x", () => {
    const version = (name: string) =>
      (
        JSON.parse(
          readFileSync(
            join(
              host.project,
              "node_modules",
              ...name.split("/"),
              "package.json",
            ),
            "utf8",
          ),
        ) as { version: string }
      ).version;
    for (const p of host.manifest.packages) {
      expect(version(p.name)).toBe(p.version);
    }
    expect(version("@cesium/core")).toMatch(/^2\./);
  });

  it("builds under Vite, with the engine's worker and wasm assets in the output", async () => {
    const outDir = join(host.project, "dist-vite");
    await vite({
      root: host.project,
      configFile: false,
      logLevel: "silent",
      build: { outDir, emptyOutDir: true, chunkSizeWarningLimit: 100_000 },
    });
    const files = filesUnder(outDir);
    expect(files).toContain("index.html");
    // The workers' scripts are emitted: the browser build's content worker is
    // `worker-<version>-<hash>.mjs` (`.js` in the node-style build).
    expect(files.some((f) => /^assets\/worker-.*\.m?js$/.test(f))).toBe(true);
    // The bundler doesn't emit the wasm a worker fetches beside itself, so the
    // host serves `cesium`'s own `dist/browser/assets`: it holds the wasm and
    // the versioned worker (docs/hosts/core-name-clash.md).
    const cesiumAssets = join(
      host.project,
      "node_modules",
      "cesium",
      "dist",
      "browser",
      "assets",
    );
    const shipped = filesUnder(cesiumAssets);
    expect(shipped.some((f) => f.endsWith(".wasm"))).toBe(true);
    expect(shipped.some((f) => /^worker-.*\.mjs$/.test(f))).toBe(true);
    // Every `new URL("...", import.meta.url)` of a worker names a file that was emitted.
    const scripts = files.filter((f) => /\.m?js$/.test(f));
    let referenced = 0;
    for (const file of scripts) {
      const text = readFileSync(join(outDir, file), "utf8");
      for (const [, name] of text.matchAll(/assets\/(worker-[\w.-]+\.m?js)/g)) {
        referenced++;
        expect(files).toContain(`assets/${name}`);
      }
    }
    expect(referenced).toBeGreaterThan(0);
    // The source condition (`@cesium/source`) didn't leak in: nothing imports a TypeScript file.
    for (const file of scripts) {
      const text = readFileSync(join(outDir, file), "utf8");
      expect(text).not.toMatch(/(?:from|import\()\s*["'][^"']+\.ts["']/);
      expect(text).not.toContain("@cesium/source");
    }
  }, 120_000);

  it("bundles under esbuild without a warning", async () => {
    const outdir = join(host.project, "dist-esbuild");
    const result = await esbuild({
      entryPoints: [join(host.project, "page.js")],
      bundle: true,
      format: "esm",
      platform: "browser",
      target: "es2022",
      outdir,
      logLevel: "silent",
      write: true,
    });
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(existsSync(join(outdir, "page.js"))).toBe(true);
  }, 120_000);
});

describe("the host's code, run from the installed set", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("creates an engine, loads a tileset, picks and destroys", async () => {
    installGpuGlobals();
    installFakeNavigator(fakeDevice({}));
    vi.stubGlobal("fetch", hostFetch(corpus));
    const main = (await import(
      /* @vite-ignore */ pathToFileURL(join(host.project, "main.js")).href
    )) as HostMain;
    const created = await main.createHost({
      url: corpus.url,
      identity: { scope: "global", property: "PartKey" },
      onEngine: async (engine: Engine) => {
        engine.loadGltf = async (url: unknown) => {
          const tile = tileOf(corpus, String(url));
          if (tile === undefined) {
            throw new Error(`not a tile of the corpus: ${String(url)}`);
          }
          return hostAsset(corpus, tile);
        };
        contentThroughLoadGltf(engine);
        engine.ctx.pipelines.startLater();
        await engine.ctx.pipelines.laterSettled();
      },
      placeCamera: (view: View) => {
        view.camera.position.set([R + 2, 0, 0]);
        view.camera.direction.set([0, 0, 1]);
        view.camera.orient(Float64Array.of(1, 0, 0));
        view.camera.version++;
      },
    });
    expect(created.loaded()).toBe(1);
    const k = 17;
    const draws = created.tileset.root.children[0]!.placement!.draws;
    const slot = created.world.scene.drawFeatureFirst[draws[k]!.index]! + k;
    const restore = answerPicks(created.engine, created.view, slot);
    const picked = created.pick(32, 24);
    for (let i = 0; i < 3; i++) {
      created.engine.renderFrame();
      await new Promise((resolve) => setImmediate(resolve));
    }
    restore();
    const pick = (await picked)!;
    expect(pick.key).toMatchObject({
      kind: "named",
      name: String(partKey(corpus, 0, k)),
    });
    created.destroy();
  }, 60_000);
});
