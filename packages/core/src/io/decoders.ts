/**
 * WASM decoders used by content workers, loaded on first use:
 * - Draco (KHR_draco_mesh_compression), the official `draco3d` build.
 * - Basis Universal (KHR_texture_basisu), Binomial's transcoder.
 */
import { readDecoderWasm } from "./decoderWasm.ts";
import type { DataResourceProvider } from "./dataResources.ts";
import createDracoModule from "draco3d/draco_decoder_nodejs.js";
import dracoWasmUrl from "draco3d/draco_decoder.wasm?url";
import { read as readKtx2 } from "ktx-parse";
// The Basis transcoder has no official npm package. 2.0 keeps its own pinned
// copy in ThirdParty/: Binomial's build (Apache-2.0), byte for byte the one
// 1.x vendored at @cesium/engine 26.5.0, moved here when 1.x left the branch
// (CS-611). CS-811 decides how 2.0 builds its decoders. `?basis-esm` loads
// it as an ES module that generates no code at runtime
// (basisTranscoderEsm.ts), so workers need no 'unsafe-eval' under a Content
// Security Policy.
import createBasisModule from "./ThirdParty/basis_transcoder.js?basis-esm";
import basisWasmUrl from "./ThirdParty/basis_transcoder.wasm?url";
import type { CompressedImage, CompressedFormat } from "./gltfTypes.ts";
import type { TextureTranscodePath } from "../profile/paths.ts";
import {
  ContentBudget,
  LIMITS,
  checkCount,
  checkKtx2,
} from "./contentLimits.ts";

/* eslint-disable @typescript-eslint/no-explicit-any -- Emscripten modules are untyped */

/**
 * Where this thread reads the decoders' WebAssembly: undefined for the
 * engine's own files. A content worker belongs to one engine's pool, which
 * sets it once, before the worker's first job (`useDecoderSource`).
 */
let source: DataResourceProvider | undefined;

/** The modules loaded, by the source they were read from. */
const draco = new Map<DataResourceProvider | undefined, Promise<any>>();
const basis = new Map<DataResourceProvider | undefined, Promise<any>>();

/**
 * @internal Sets where this content worker reads the decoders'
 * WebAssembly: its pool's provider, through the page's bridge (worker.ts).
 */
export function useDecoderSource(
  provider: DataResourceProvider | undefined,
): void {
  source = provider;
}

function dracoModule(): Promise<any> {
  const from = source;
  let module = draco.get(from);
  if (!module) {
    module = readDecoderWasm("draco_decoder.wasm", dracoWasmUrl, from).then(
      (wasmBinary) =>
        (createDracoModule as (options: object) => Promise<any>)({
          wasmBinary,
        }),
    );
    draco.set(from, module);
  }
  return module;
}

function basisModule(): Promise<any> {
  const from = source;
  let module = basis.get(from);
  if (!module) {
    module = (async () => {
      const loaded = await createBasisModule({
        wasmBinary: await readDecoderWasm(
          "basis_transcoder.wasm",
          basisWasmUrl,
          from,
        ),
      });
      loaded.initializeBasis();
      return loaded;
    })();
    basis.set(from, module);
  }
  return module;
}

export interface DracoAttributeRequest {
  /** Draco attribute unique id from the glTF extension. */
  id: number;
  components: number;
  /** Integer component type that must be normalized to [0, 1] / [-1, 1]. */
  normalizeFrom?: number;
}

export interface DracoResult {
  attributes: Map<string, Float32Array>;
  indices: Uint32Array;
}

/**
 * Decodes a Draco-compressed triangle mesh into float streams and uint32
 * indices. The decoded point and face counts are checked against
 * MAX_ACCESSOR_COUNT, and what is copied out charged to `budget`, before
 * anything is allocated for them; the decoder and mesh are freed however
 * it ends.
 */
export async function decodeDraco(
  data: Uint8Array,
  requests: Map<string, DracoAttributeRequest>,
  budget: ContentBudget = new ContentBudget(),
): Promise<DracoResult> {
  const d = await dracoModule();
  const decoder = new d.Decoder();
  const buffer = new d.DecoderBuffer();
  let mesh: any;
  try {
    buffer.Init(data, data.byteLength);
    if (decoder.GetEncodedGeometryType(buffer) !== d.TRIANGULAR_MESH) {
      throw new Error("Draco: only triangle meshes are supported.");
    }
    mesh = new d.Mesh();
    const status = decoder.DecodeBufferToMesh(buffer, mesh);
    if (!status.ok() || mesh.ptr === 0) {
      throw new Error(`Draco: ${status.error_msg()}`);
    }

    const points = checkCount(mesh.num_points(), LIMITS.accessor);
    const faces = checkCount(mesh.num_faces(), LIMITS.accessor);
    const attributes = new Map<string, Float32Array>();
    for (const [name, request] of requests) {
      const attribute = decoder.GetAttributeByUniqueId(mesh, request.id);
      if (!attribute || attribute.ptr === 0) {
        throw new Error(
          "Draco: an attribute the glTF names isn't in the mesh.",
        );
      }
      const count = points * request.components;
      const bytes = count * 4;
      // Twice: once in Draco's heap, once copied out.
      budget.bytes(bytes * 2);
      const ptr = d._malloc(bytes);
      try {
        if (
          !decoder.GetAttributeDataArrayForAllPoints(
            mesh,
            attribute,
            d.DT_FLOAT32,
            bytes,
            ptr,
          )
        ) {
          throw new Error("Draco: an attribute couldn't be read.");
        }
        const values = new Float32Array(d.HEAPF32.buffer, ptr, count).slice();
        if (request.normalizeFrom !== undefined) {
          const max = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[
            request.normalizeFrom as 5120
          ];
          if (max) {
            for (let i = 0; i < values.length; i++) {
              values[i] = Math.max(values[i]! / max, -1);
            }
          }
        }
        attributes.set(name, values);
      } finally {
        d._free(ptr);
      }
    }

    const indexCount = faces * 3;
    const indexBytes = indexCount * 4;
    budget.bytes(indexBytes * 2);
    const indexPtr = d._malloc(indexBytes);
    try {
      decoder.GetTrianglesUInt32Array(mesh, indexBytes, indexPtr);
      const indices = new Uint32Array(
        d.HEAPU32.buffer,
        indexPtr,
        indexCount,
      ).slice();
      return { attributes, indices };
    } finally {
      d._free(indexPtr);
    }
  } finally {
    if (mesh) {
      d.destroy(mesh);
    }
    d.destroy(buffer);
    d.destroy(decoder);
  }
}

/**
 * Transcodes a KTX2 (Basis ETC1S or UASTC) image to `target`, the engine's
 * `textureTranscode` path (src/profile/paths.ts, chosen from the device's
 * block formats). An image that isn't a whole number of 4 × 4 blocks is
 * uncompressed RGBA8 whatever the target.
 */
export async function transcodeKtx2(
  data: Uint8Array,
  target: TextureTranscodePath,
  budget: ContentBudget = new ContentBudget(),
): Promise<CompressedImage> {
  // Its header's size, levels and layers first: ktx-parse and the
  // transcoder size their work from them.
  checkKtx2(data, budget);
  const b = await basisModule();
  const header = readKtx2(data);
  const file = new b.KTX2File(data);
  try {
    if (!file.isValid()) {
      throw new Error("KTX2: invalid file.");
    }
    const width: number = file.getWidth();
    const height: number = file.getHeight();
    const blockAligned = width % 4 === 0 && height % 4 === 0;
    const formats = b.transcoder_texture_format;
    const format: CompressedFormat = blockAligned ? target : "rgba8";
    const transcodeTo = {
      bc7: formats.cTFBC7_RGBA,
      "astc-4x4": formats.cTFASTC_4x4_RGBA,
      "etc2-rgba8": formats.cTFETC2_RGBA,
      rgba8: formats.cTFRGBA32,
    }[format];
    if (!file.startTranscoding()) {
      throw new Error("KTX2: startTranscoding failed.");
    }
    const levels: Uint8Array[] = [];
    for (let level = 0; level < Math.max(1, header.levels.length); level++) {
      const size: number = file.getImageTranscodedSizeInBytes(
        level,
        0,
        0,
        transcodeTo.value,
      );
      const out = new Uint8Array(size);
      if (
        !file.transcodeImage(out, level, 0, 0, transcodeTo.value, 0, -1, -1)
      ) {
        throw new Error(`KTX2: transcoding level ${level} failed.`);
      }
      levels.push(out);
    }
    return { kind: "compressed", format, width, height, levels };
  } finally {
    file.close();
    file.delete();
  }
}
