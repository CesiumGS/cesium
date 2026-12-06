// cesium-runtime's tileset decode (CS-1437) in this process, for tests
// whose engines have no workers that answer (`fakeEngine`): the real
// WebAssembly module, imported (Vite's `?init`, so a test that loads a
// tileset is related to the module it runs), called as the job type calls
// it (`cesium-runtime/wasm/cesium_runtime_jobs.js`, its
// `tileset-decode`): the JSON copied in, the table copied out into a fresh
// buffer, the result released. So every tileset a test loads goes through
// the runtime's parser and the engine's table reader, as on a page.
import init from "../cesium-runtime/wasm/cesium_runtime.wasm?init";
import type { TilesetDecode } from "../packages/core/src/streaming/DrawSink.ts";
import {
  readTileTable,
  type TileTable,
} from "../packages/core/src/streaming/tileTable.ts";

interface RuntimeExports {
  readonly memory: WebAssembly.Memory;
  cesium_runtime_alloc(bytes: number): number;
  cesium_runtime_free(ptr: number, bytes: number): void;
  cesium_runtime_tileset_decode(ptr: number, length: number): number;
  cesium_runtime_result_status(result: number): number;
  cesium_runtime_result_data(result: number): number;
  cesium_runtime_result_bytes(result: number): number;
  cesium_runtime_result_release(result: number): void;
}

let runtime: RuntimeExports | undefined;
let loading: Promise<void> | undefined;

/** Instantiates the module, once: before the first `decodeTilesetInProcess`. */
export function loadRuntime(): Promise<void> {
  loading ??= init({}).then((instance) => {
    runtime = instance.exports as unknown as RuntimeExports;
  });
  return loading;
}

function exports(): RuntimeExports {
  if (runtime === undefined) {
    throw new Error("runtimeTilesets: await loadRuntime() first");
  }
  return runtime;
}

/**
 * Tileset JSON's bytes flattened into a tile table by the runtime, or an
 * error with its refusal, named as the job names it (after `loadRuntime`).
 */
export function decodeTilesetInProcess(
  json: ArrayBuffer | Uint8Array,
): ArrayBuffer {
  const e = exports();
  const bytes = json instanceof Uint8Array ? json : new Uint8Array(json);
  const ptr =
    bytes.length === 0 ? 0 : e.cesium_runtime_alloc(bytes.length) >>> 0;
  if (bytes.length > 0 && ptr === 0) {
    throw new RangeError(
      "cesium-runtime:tileset-decode: no memory for its input",
    );
  }
  try {
    new Uint8Array(e.memory.buffer, ptr, bytes.length).set(bytes);
    const result = e.cesium_runtime_tileset_decode(ptr, bytes.length);
    try {
      const data = e.cesium_runtime_result_data(result) >>> 0;
      const length = e.cesium_runtime_result_bytes(result) >>> 0;
      if (e.cesium_runtime_result_status(result) !== 0) {
        throw new Error(
          `cesium-runtime:tileset-decode: ${new TextDecoder().decode(
            new Uint8Array(e.memory.buffer, data, length),
          )}`,
        );
      }
      return e.memory.buffer.slice(data, data + length);
    } finally {
      e.cesium_runtime_result_release(result);
    }
  } finally {
    if (bytes.length > 0) {
      e.cesium_runtime_free(ptr, bytes.length);
    }
  }
}

/** A tileset JSON object's tile table, through the runtime. */
export function tableOf(json: unknown): TileTable {
  return readTileTable(
    decodeTilesetInProcess(new TextEncoder().encode(JSON.stringify(json))),
  );
}

/**
 * Points `engine.decodeTileset` at the runtime in this process: as the job
 * does, it answers after the caller's turn, and a canceled decode rejects.
 */
export function tilesetsInProcess<
  E extends {
    decodeTileset(
      json: ArrayBuffer,
      options?: TilesetDecode,
    ): Promise<TileTable>;
  },
>(engine: E): E {
  engine.decodeTileset = async (json, options) => {
    await loadRuntime();
    options?.signal?.throwIfAborted();
    return readTileTable(decodeTilesetInProcess(json));
  };
  return engine;
}
