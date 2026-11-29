// The decoders' WebAssembly (CS-808): the pins are the files the engine
// builds with, and with no provider set the engine's own file is read
// through the FetchProvider, as kind "engine", and checked.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  DECODER_WASM_SHA256,
  readDecoderWasm,
} from "../packages/core/src/io/decoderWasm.ts";
import { FetchProvider } from "../packages/core/src/io/fetchProvider.ts";
import { MemoryDataProvider } from "../packages/core/src/io/dataResources.ts";
import { sha256Hex } from "../packages/core/src/io/sha256.ts";

const require = createRequire(join(process.cwd(), "packages/core/"));
const FILES = {
  "draco_decoder.wasm": require.resolve("draco3d/draco_decoder.wasm"),
  "basis_transcoder.wasm": join(
    process.cwd(),
    "packages/core/src/io/ThirdParty/basis_transcoder.wasm",
  ),
} as const;

const previous = FetchProvider.default;
afterEach(() => {
  FetchProvider.default = previous;
});

describe("the decoders' WebAssembly", () => {
  it.each(Object.entries(FILES))(
    "pins %s as the file the engine builds with",
    async (name, path) => {
      expect(await sha256Hex(new Uint8Array(readFileSync(path)))).toBe(
        DECODER_WASM_SHA256[name as keyof typeof FILES],
      );
    },
  );

  it("reads the engine's own file through the FetchProvider when no provider is set", async () => {
    const asked: string[] = [];
    FetchProvider.default = new FetchProvider({
      transport: async (url) => {
        asked.push(String(url));
        return new Response(readFileSync(FILES["basis_transcoder.wasm"]));
      },
      onRequest: (request) => {
        asked.push(request.kind);
      },
    });
    const bytes = await readDecoderWasm(
      "basis_transcoder.wasm",
      "https://app.test/assets/basis-1234.wasm",
      undefined,
    );
    expect(bytes.byteLength).toBe(
      readFileSync(FILES["basis_transcoder.wasm"]).byteLength,
    );
    expect(asked).toEqual([
      "engine",
      "https://app.test/assets/basis-1234.wasm",
    ]);
  });

  it("reads from the provider, by name, when one is set", async () => {
    const provider = new MemoryDataProvider({
      "basis_transcoder.wasm": new Uint8Array(
        readFileSync(FILES["basis_transcoder.wasm"]),
      ),
    });
    FetchProvider.default = new FetchProvider({
      transport: async () => {
        throw new Error("no request expected");
      },
    });
    const bytes = await readDecoderWasm(
      "basis_transcoder.wasm",
      "unused",
      provider,
    );
    expect(bytes.byteLength).toBeGreaterThan(0);
  });
});
