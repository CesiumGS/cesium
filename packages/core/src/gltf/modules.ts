/**
 * The glTF kind's module references (CS-556). The engine registers the kind
 * by these reserved URLs, and maps each to a module bundled with it: the
 * kind on the engine's thread (scene/engineSources.ts), the decoder in the
 * content worker (io/worker.ts). A reserved URL is never fetched, so the
 * kind bundles with the library as any of its modules does. The engine
 * takes the kind ID and the job type when its sources start, so an
 * application can't register another module as "gltf" or "gltf:file".
 */

/** The `gltf` kind's ID: one glTF or GLB file, a `whole` source. */
export const GLTF_KIND = "gltf";

/** Its module's reserved URL (`KindRef.module`). */
export const GLTF_KIND_MODULE = "cesium:kinds/gltf";

/** Its decoder's job type: fetch and parse one file. */
export const GLTF_JOB = "gltf:file";

/** Its decoder's reserved URL (`DecoderRef.module`). */
export const GLTF_DECODER_MODULE = "cesium:decoders/gltf";
