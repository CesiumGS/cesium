// The engine checks every pin whatever the provider (CS-808): the same
// tampered bytes, served by each kind of provider (in memory, a directory,
// HTTP through the FetchProvider, a host's own object, and a worker's
// bridge to the page), are refused by each pinned consumer (the frames
// store's manifest, the PROJ-data catalog, a decoder's WebAssembly), and
// the right bytes from the same provider are taken. No network.
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import {
  DataResourceError,
  FileDataProvider,
  HttpDataProvider,
  MemoryDataProvider,
  type DataResourceProvider,
} from "../packages/core/src/io/dataResources.ts";
import { readDecoderWasm } from "../packages/core/src/io/decoderWasm.ts";
import { FetchProvider } from "../packages/core/src/io/fetchProvider.ts";
import { sha256Hex } from "../packages/core/src/io/sha256.ts";
import {
  settleWorkerData,
  WorkerDataServer,
  workerDataProvider,
} from "../packages/core/src/io/workerData.ts";
import { gridSource } from "../packages/crs/src/engineering/proj.ts";
import { loadFrameRoles } from "../packages/frames/src/ephemeris/frameRoles.ts";

const encode = (text: string) => new TextEncoder().encode(text);
const roots: string[] = [];

/** Each kind of provider, serving `files` by name. */
function providers(
  files: Record<string, Uint8Array>,
): [string, () => DataResourceProvider][] {
  const memory = () => new MemoryDataProvider(files);
  return [
    ["in memory", memory],
    [
      "a directory",
      () => {
        const root = mkdtempSync(join(tmpdir(), "cesium-pins-"));
        roots.push(root);
        for (const [name, bytes] of Object.entries(files)) {
          mkdirSync(dirname(join(root, name)), { recursive: true });
          writeFileSync(join(root, name), bytes);
        }
        return new FileDataProvider(root);
      },
    ],
    [
      "HTTP, through the FetchProvider",
      () => {
        FetchProvider.default = new FetchProvider({
          transport: async (url) => {
            const bytes = files[String(url).slice("https://data.test/".length)];
            return bytes
              ? new Response(bytes.slice())
              : new Response("", { status: 404 });
          },
        });
        return new HttpDataProvider("https://data.test/");
      },
    ],
    [
      "a host's own object",
      () => ({
        read: async (name: string) => {
          const bytes = files[name];
          if (!bytes) {
            throw new DataResourceError(name, `no ${name}`);
          }
          return bytes.slice();
        },
      }),
    ],
    [
      "a worker's bridge to the page",
      () => {
        // The page's server answers the worker's posts at once.
        const server = new WorkerDataServer({
          postMessage: (reply) => queueMicrotask(() => settleWorkerData(reply)),
        });
        server.open(7, memory());
        vi.stubGlobal("postMessage", (message: never) => server.serve(message));
        return workerDataProvider(7);
      },
    ],
  ];
}

const previous = FetchProvider.default;
afterEach(() => {
  FetchProvider.default = previous;
  vi.unstubAllGlobals();
});
afterAll(() => {
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }
});

const GOOD = encode("41000,0.1,0.2\n");
const TAMPERED = encode("41000,0.1,0.3\n");

// The manifest pins GOOD; framesDataFormatProblem accepts one with only `files`.
const MANIFEST = encode(
  JSON.stringify({
    files: [
      { file: "EOP-All.csv", role: "eop", sha256: await sha256Hex(GOOD) },
    ],
  }),
);
const store = (bytes: Uint8Array) => ({
  "manifest.json": MANIFEST,
  "EOP-All.csv": bytes,
});

const CATALOG = encode('{"type":"FeatureCollection","features":[]}');
const LICENSES = encode("filename,license\n");
const CATALOG_PINS = {
  catalogSha256: await sha256Hex(CATALOG),
  licensesSha256: await sha256Hex(LICENSES),
};

describe("the frames store's manifest pins", () => {
  for (const [label, make] of providers(store(TAMPERED))) {
    it(`refuses a file that isn't its pin, from ${label}`, async () => {
      await expect(loadFrameRoles(make(), ["eop"])).rejects.toThrow(
        /"eop" file does not match its SHA-256/,
      );
    });
  }
  for (const [label, make] of providers(store(GOOD))) {
    it(`takes the pinned file from ${label}`, async () => {
      const { eop } = await loadFrameRoles(make(), ["eop"]);
      expect(new Uint8Array(eop!)).toEqual(GOOD);
    });
  }
});

describe("the PROJ-data catalog's pins", () => {
  const pins = CATALOG_PINS;
  const catalog = CATALOG;
  const files = (geojson: Uint8Array) => ({
    "files.geojson": geojson,
    "copyright_and_licenses.csv": LICENSES,
  });
  const tampered = encode('{"type":"FeatureCollection","features":[ ]}');

  for (const [label, make] of providers(files(tampered))) {
    it(`refuses a catalog that isn't its pin, from ${label}`, async () => {
      await expect(gridSource({ provider: make(), ...pins })).rejects.toThrow(
        /files\.geojson SHA-256 mismatch/,
      );
    });
  }
  for (const [label, make] of providers(files(catalog))) {
    it(`takes the pinned catalog from ${label}`, async () => {
      const source = await gridSource({ provider: make(), ...pins });
      expect(source.catalog.get("none")).toBeUndefined();
    });
  }
});

describe("the decoders' WebAssembly pins", () => {
  const require = createRequire(join(process.cwd(), "packages/core/"));
  const draco = new Uint8Array(
    readFileSync(require.resolve("draco3d/draco_decoder.wasm")),
  );
  const tampered = draco.slice();
  tampered[100]! ^= 0xff;

  for (const [label, make] of providers({ "draco_decoder.wasm": tampered })) {
    it(`refuses a module that isn't its pin, from ${label}`, async () => {
      await expect(
        readDecoderWasm("draco_decoder.wasm", "unused", make()),
      ).rejects.toThrow(/draco_decoder\.wasm doesn't match its pin/);
    });
  }
  for (const [label, make] of providers({ "draco_decoder.wasm": draco })) {
    it(`takes the pinned module from ${label}`, async () => {
      const bytes = await readDecoderWasm(
        "draco_decoder.wasm",
        "unused",
        make(),
      );
      expect(bytes.byteLength).toBe(draco.byteLength);
    });
  }
});

describe("a provider that has no such resource", () => {
  it("fails the read, naming the module", async () => {
    await expect(
      readDecoderWasm(
        "basis_transcoder.wasm",
        "unused",
        new MemoryDataProvider(),
      ),
    ).rejects.toThrow(/basis_transcoder\.wasm/);
  });
});
