/**
 * The `gltf` kind's decoder (CS-556): fetches and parses one glTF or GLB
 * file on a content worker, with the parser 3D Tiles content uses
 * (`parseGltf`), and hands its arrays and images over. Its requests go
 * through the page's provider (`DecoderContext.fetch`), so the worker never
 * holds a credential.
 */
import { parseGltf } from "../io/gltfParse.ts";
import type { TextureTranscodePath } from "../profile/paths.ts";
import type { Decoder } from "../source/types.ts";

const TARGETS: ReadonlySet<string> = new Set<TextureTranscodePath>([
  "bc7",
  "astc-4x4",
  "etc2-rgba8",
  "rgba8",
]);

/** Decodes `{ url, textureTarget }`: a `GltfAsset`. */
const decodeGltf: Decoder = async (payload, context) => {
  const { url, textureTarget } = payload;
  if (typeof url !== "string" || url.length === 0) {
    throw new TypeError("gltf:file: the payload's url is a non-empty string.");
  }
  if (typeof textureTarget !== "string" || !TARGETS.has(textureTarget)) {
    throw new TypeError(
      "gltf:file: the payload's textureTarget is one of the engine's transcode paths.",
    );
  }
  const fetch = context.fetch;
  if (!fetch) {
    throw new Error("gltf:file: this worker has no page to fetch through.");
  }
  const { asset, transfer } = await parseGltf(
    url,
    textureTarget as TextureTranscodePath,
    // The job context's fetch takes no parent: a source kind's glTF names
    // its parts against its own address, under the job's resource.
    (target) => fetch(target),
    context.signal,
  );
  return { result: asset, transfer };
};

export default decodeGltf;
