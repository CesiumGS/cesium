/**
 * Where the decoders' WebAssembly comes from (CS-808): the engine's own
 * build of each (decoders.ts), or a host's `DataResourceProvider`, given as
 * `EngineOptions.decoders`, for a host that serves the engine's files itself
 * (offline, behind its own API, under a strict Content Security Policy).
 * Either way each module is checked against its pin before it runs.
 *
 * The provider belongs to the engine's worker pool (CS-1049's rule 3): the
 * pool tells each worker it starts that its engine has one, and the worker
 * reads through the page's bridge in the pool's decoder scope
 * (workerData.ts). Two engines with two providers each read their own.
 *
 * Without a provider, the engine's own file is fetched through the page, as
 * every worker request is (CS-1626): a content worker reads it through the
 * page's relay (kind `"engine"`, with no content scope: `useBundledFetch`),
 * so the page's rules and hooks see it.
 */

import { engineFetch } from "./requestPath.ts";
import { ownedBytes, type DataResourceProvider } from "./dataResources.ts";
import { sha256Hex } from "./sha256.ts";

/**
 * The SHA-256 of each decoder's WebAssembly, by the name a provider serves
 * it as: draco3d 1.5.7's `draco_decoder.wasm` and the Basis transcoder in
 * ThirdParty/ (test/decoderWasm.test.ts checks both against the files).
 */
export const DECODER_WASM_SHA256 = {
  "draco_decoder.wasm":
    "2516a4e43526d71787bf2f678f951329f7f858f8f15f42d4bc9e370b31a0da3a",
  "basis_transcoder.wasm":
    "96849a2719b431008533806199ad4e513ef5a5f632b87e452fb1eea961d5730e",
} as const;

/** A decoder's WebAssembly, by the name a provider serves it as. */
export type DecoderWasmName = keyof typeof DECODER_WASM_SHA256;

/** The message that tells a content worker its engine has a provider. */
export const DECODER_DATA = "decoderData";

/** How this thread fetches the engine's own files: on the page, directly. */
let bundledFetch: (url: string) => Promise<Response> = (url) =>
  engineFetch(url, { kind: "engine" });

/**
 * @internal Sets how this thread fetches the engine's build of a decoder:
 * in a content worker, the page's relay (worker.ts), so the request is the
 * page's.
 */
export function useBundledFetch(get: (url: string) => Promise<Response>): void {
  bundledFetch = get;
}

/**
 * @internal A decoder's WebAssembly: from `provider` when there is one,
 * else from `bundled` (the engine's build of it, fetched through the page),
 * checked against its pin on bytes only the engine holds.
 */
export async function readDecoderWasm(
  name: DecoderWasmName,
  bundled: string,
  provider: DataResourceProvider | undefined,
): Promise<ArrayBuffer> {
  let bytes: Uint8Array<ArrayBuffer>;
  if (provider) {
    bytes = ownedBytes(await provider.read(name));
  } else {
    const response = await bundledFetch(bundled);
    if (!response.ok) {
      throw new Error(`decoder: ${name} returned ${response.status}`);
    }
    bytes = new Uint8Array(await response.arrayBuffer());
  }
  const expected = DECODER_WASM_SHA256[name];
  const actual = await sha256Hex(bytes);
  if (actual !== expected) {
    throw new Error(
      `decoder: ${name} doesn't match its pin (SHA-256 expected ${expected}, got ${actual})`,
    );
  }
  return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? bytes.buffer
    : bytes.slice().buffer;
}
