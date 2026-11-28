/**
 * The `gltf` kind (CS-556): one glTF or GLB file through the content-source
 * seam. `engine.open({ url: "model.glb" })` opens it, and `world.add`
 * places it; `Engine.loadModel` stays as shorthand for a `ModelResource`.
 * The engine registers it (scene/engineSources.ts) by its reserved module
 * URL (`GLTF_KIND_MODULE`).
 */
import type { ResolvedAsset, SourceKind } from "../source/types.ts";
import { GltfSource } from "./GltfSource.ts";
import { GLTF_DECODER_MODULE, GLTF_JOB, GLTF_KIND } from "./modules.ts";

/** The media types glTF's registrations give a file. */
const MEDIA_TYPES = new Set(["model/gltf-binary", "model/gltf+json"]);

/** Whether `asset` is one glTF or GLB file: by its kind, media type or URL. */
export function acceptsGltf(asset: ResolvedAsset): boolean {
  if (asset.kind !== undefined) {
    return asset.kind === GLTF_KIND;
  }
  const media = asset.mediaType?.split(";")[0]?.trim().toLowerCase();
  if (media !== undefined && MEDIA_TYPES.has(media)) {
    return true;
  }
  return /\.(?:glb|gltf)$/i.test(asset.url.pathname);
}

const kind: SourceKind = {
  id: GLTF_KIND,
  accepts: acceptsGltf,
  open: (asset, host) => new GltfSource(asset, host),
  decoders: [{ type: GLTF_JOB, module: GLTF_DECODER_MODULE }],
};

export default kind;
