// A host that bundles the npm packages with Vite (CS-1696): the fixture app
// (test/fixtures/ionApp) imports `cesium` and `cesium/ion`, and
// its build holds one copy of the request path, credentials and fetch
// provider, so ion's asset token renews in the engine's own requests. The
// packages resolve to their sources (the `@cesium/source` condition), as
// browser.mjs's build does. Content workers are assets of the build, not
// chunks of the page's thread, so they aren't counted (scripts/build/oneCopy.ts).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, defaultClientConditions, type Rolldown } from "vite";
import { basisTranscoderEsm } from "../scripts/build/basisTranscoderEsm.ts";
import { occtGuard } from "../scripts/build/vitePluginOcct.ts";
import { skyPackGuard } from "../scripts/build/vitePluginSkyPack.ts";
import { copyProblems } from "../scripts/build/oneCopy.ts";

const fixture = join(import.meta.dirname, "fixtures", "ionApp");
let outDir = "";
const chunks = new Map<string, string>();

beforeAll(async () => {
  outDir = mkdtempSync(join(tmpdir(), "cesium-ion-app-"));
  const result = await build({
    configFile: false,
    root: fixture,
    base: "./",
    publicDir: false,
    mode: "production",
    logLevel: "silent",
    resolve: { conditions: ["@cesium/source", ...defaultClientConditions] },
    plugins: [basisTranscoderEsm(), skyPackGuard(), occtGuard()],
    build: {
      outDir,
      emptyOutDir: true,
      target: "es2023",
      assetsInlineLimit: 0,
      reportCompressedSize: false,
      rolldownOptions: { input: { app: join(fixture, "main.ts") } },
    },
    worker: {
      format: "es",
      plugins: () => [basisTranscoderEsm(), skyPackGuard(), occtGuard()],
    },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap(
    (r) => (r as Rolldown.RolldownOutput).output,
  );
  for (const output of outputs) {
    if (output.type === "chunk") {
      chunks.set(output.fileName, output.code);
    }
  }
}, 180_000);
afterAll(() => rmSync(outDir, { recursive: true, force: true }));

it("builds the app with the lazy ion import in a chunk of its own", () => {
  expect(chunks.size).toBeGreaterThan(1);
  // ion's resolver, by a message only it throws (packages/ion/src/ion.ts).
  const ionChunks = [...chunks].filter(([, code]) =>
    code.includes("ion: an asset ID is a positive integer."),
  );
  expect(ionChunks).toHaveLength(1);
});

it("holds the request path, credentials and fetch provider once", () => {
  expect(copyProblems(chunks)).toEqual([]);
});

it("fails on a second copy planted in a chunk of the build", () => {
  const planted = new Map(chunks);
  planted.set(
    "assets/ion-copy.js",
    `throw new Error("rootResource: the scope has no root");`,
  );
  expect(copyProblems(planted)).toEqual([
    expect.stringContaining("the request path"),
  ]);
  expect(copyProblems(planted)[0]).toContain("in 2 files");
});
