import type { ApiRow } from "../apiMap.ts";

// The data-resource provider (CS-808): where the engine's reference data comes from.
export default [
  {
    group: "network",
    next: [
      "DataResourceProvider",
      "HttpDataProvider",
      "FileDataProvider",
      "MemoryDataProvider",
      "loadMoonMap",
    ],
    supporting: [
      "DataReadOptions",
      "DataResourceError",
      "DataBytes",
      "HttpDataProviderOptions",
      "dataResourceNameProblem",
      "isDataResourceProvider",
      "DECODER_WASM_SHA256",
      "DecoderWasmName",
      "frames:FrameDataSource",
    ],
    status: "new",
    note: "Reference data comes through a data-resource provider: an object whose `read(name)` returns the bytes. Frames data, PROJ and its grids, sky packs, the Moon map and (through `EngineOptions.decoders`) the decoders' WebAssembly each take one, so a host can serve them from its own API, signed URLs, IndexedDB or a bundle. A URL stays as shorthand for an `HttpDataProvider`, whose requests go through the `FetchProvider`. The engine checks every name, and checks PROJ's files, its catalog and grids, and the decoders against hashes compiled into it; frames data is checked against the store's own manifest.",
  },
] satisfies readonly ApiRow[];
