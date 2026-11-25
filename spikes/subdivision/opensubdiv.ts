// CS-577's OpenSubdiv route, from JavaScript: the WebAssembly build of
// osd/bindings.cpp (osd/build.sh makes it outside the repository), loaded
// from wherever it is served, a fresh instance per conversion so each one's
// linear memory is its own.

import type { BezierPatches } from "./catmark.ts";
import type { ControlMesh } from "./models.ts";
import type { Samples } from "./patches.ts";

/** The bindings' exports, as Emscripten names them. */
interface OsdModule {
  HEAPU8: Uint8Array;
  _malloc(bytes: number): number;
  _free(pointer: number): void;
  _osd_convert(
    vertexCount: number,
    faceCount: number,
    counts: number,
    indices: number,
    positions: number,
    level: number,
    endCap: number,
  ): number;
  _osd_patch_count(handle: number): number;
  _osd_bezier(handle: number): number;
  _osd_params(handle: number): number;
  _osd_times(handle: number): number;
  _osd_table_patches(handle: number): number;
  _osd_levels(handle: number): number;
  _osd_point_count(handle: number): number;
  _osd_evaluate(
    handle: number,
    count: number,
    faces: number,
    uv: number,
    out: number,
  ): number;
  _osd_heap_in_use(): number;
  _osd_heap_peak(): number;
  _osd_memory_bytes(): number;
  _osd_free(handle: number): void;
}

type Factory = (options?: {
  wasmBinary?: ArrayBuffer;
  instantiateWasm?: (
    imports: WebAssembly.Imports,
    receive: (
      instance: WebAssembly.Instance,
      module: WebAssembly.Module,
    ) => void,
  ) => object;
}) => Promise<OsdModule>;

/** A compiled build: instantiate it per conversion. */
export interface OpenSubdiv {
  /** Bytes of the WebAssembly and of its JavaScript loader, as fetched. */
  readonly wasmBytes: number;
  readonly loaderBytes: number;
  /** Fetching and compiling the WebAssembly, ms. */
  readonly compileMs: number;
  instance(): Promise<OsdModule>;
}

/** Loads a build from `base` (a URL ending in "/", or a file URL in Node) holding opensubdiv.mjs and opensubdiv.wasm. */
export async function loadOpenSubdiv(
  base: string,
  read: (url: string) => Promise<ArrayBuffer> = async (url) =>
    (await fetch(url)).arrayBuffer(),
  load: (url: string) => Promise<{ default: Factory }> = (url) =>
    import(/* @vite-ignore */ url) as Promise<{ default: Factory }>,
): Promise<OpenSubdiv> {
  const loaderUrl = `${base}opensubdiv.mjs`;
  const start = performance.now();
  const [binary, loader] = await Promise.all([
    read(`${base}opensubdiv.wasm`),
    read(loaderUrl),
  ]);
  const module = await WebAssembly.compile(binary);
  const compileMs = performance.now() - start;
  const factory = (await load(loaderUrl)).default;
  return {
    wasmBytes: binary.byteLength,
    loaderBytes: loader.byteLength,
    compileMs,
    instance: () =>
      factory({
        instantiateWasm(imports, receive) {
          void WebAssembly.instantiate(module, imports).then((instance) =>
            receive(instance, module),
          );
          return {};
        },
      }),
  };
}

/** Milliseconds per stage of OpenSubdiv's conversion. */
export interface OsdTimes {
  readonly topology: number;
  readonly refine: number;
  readonly patchTable: number;
  readonly points: number;
  readonly bezier: number;
}

/** What one conversion gave. */
export interface OsdConversion {
  readonly patches: BezierPatches;
  readonly times: OsdTimes;
  /** Refinement levels Far made, the cage included. */
  readonly levels: number;
  /** Refined vertices and local points. */
  readonly points: number;
  /** Bytes malloc held with the conversion alive (its tables, points and output), less what it held before. */
  readonly heapBytes: number;
  /** The most bytes malloc took from the system during the conversion, less its footprint before. */
  readonly peakBytes: number;
  /** The instance's linear memory after the conversion: its high-water mark. */
  readonly memoryBytes: number;
  /** For a reference conversion: evaluation at samples (9 per sample: P, Pu, Pv). */
  evaluate(samples: Samples): Float64Array;
  free(): void;
}

function copyIn(m: OsdModule, data: Int32Array | Float64Array): number {
  const pointer = m._malloc(data.byteLength);
  m.HEAPU8.set(
    new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    pointer,
  );
  return pointer;
}

/**
 * Converts a mesh in instance `m`. `endCap` 0 gives Bézier patches (B-spline
 * end caps); 1 builds Gregory end caps for evaluation only (the reference).
 */
export function convert(
  m: OsdModule,
  mesh: ControlMesh,
  level: number,
  endCap: 0 | 1,
): OsdConversion {
  const faceCount = mesh.indices.length / 4;
  const heapBefore = m._osd_heap_in_use();
  const peakBefore = m._osd_heap_peak();
  const counts = copyIn(m, new Int32Array(faceCount).fill(4));
  const indices = copyIn(m, mesh.indices);
  const positions = copyIn(m, mesh.positions);
  const handle = m._osd_convert(
    mesh.positions.length / 3,
    faceCount,
    counts,
    indices,
    positions,
    level,
    endCap,
  );
  m._free(counts);
  m._free(indices);
  m._free(positions);
  if (!handle) {
    throw new Error(`OpenSubdiv refused ${mesh.name}`);
  }
  const count = m._osd_patch_count(handle);
  const f64 = (pointer: number, length: number) =>
    new Float64Array(m.HEAPU8.buffer, pointer, length).slice();
  const i32 = (pointer: number, length: number) =>
    new Int32Array(m.HEAPU8.buffer, pointer, length).slice();
  const t = f64(m._osd_times(handle), 5);
  const result: OsdConversion = {
    patches: {
      count,
      points: count
        ? f64(m._osd_bezier(handle), count * 48)
        : new Float64Array(),
      params: count ? i32(m._osd_params(handle), count * 4) : new Int32Array(),
    },
    times: {
      topology: t[0]!,
      refine: t[1]!,
      patchTable: t[2]!,
      points: t[3]!,
      bezier: t[4]!,
    },
    levels: m._osd_levels(handle),
    points: m._osd_point_count(handle),
    heapBytes: m._osd_heap_in_use() - heapBefore,
    peakBytes: m._osd_heap_peak() - peakBefore,
    memoryBytes: m._osd_memory_bytes(),
    evaluate(samples) {
      const n = samples.faces.length;
      const faces = copyIn(m, samples.faces);
      const uv = copyIn(m, samples.uv);
      const out = m._malloc(n * 9 * 8);
      const found = m._osd_evaluate(handle, n, faces, uv, out);
      const values = f64(out, n * 9);
      m._free(faces);
      m._free(uv);
      m._free(out);
      if (found !== n) {
        throw new Error(`OpenSubdiv evaluated ${found} of ${n} samples`);
      }
      return values;
    },
    free() {
      m._osd_free(handle);
    },
  };
  return result;
}
