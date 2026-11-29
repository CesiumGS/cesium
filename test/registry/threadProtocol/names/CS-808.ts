import type { NameFragment } from "../types.ts";

// The data-resource provider's exports (CS-808).
export default {
  ".": {
    type: `
      DataBytes DataReadOptions DecoderWasmName HttpDataProviderOptions
    `,
    local: `
      DECODER_WASM_SHA256 DataResourceError dataResourceNameProblem
      isDataResourceProvider loadMoonMap
    `,
    engine: `
      DataResourceProvider FileDataProvider HttpDataProvider MemoryDataProvider
    `,
  },
  frames: {
    type: `
      FrameDataSource
    `,
  },
  crs: {
    type: `
      ProjDataOptions
    `,
  },
} satisfies NameFragment;
