import type { Gltf2 } from "../SchemaTypes/index.js";

/**
 * A glTF buffer with the pipeline extras added by addPipelineExtras, parseGlb, or addBuffer.
 *
 * @private
 */
export interface PipelineBuffer extends Gltf2.Buffer {
  extras: { _pipeline: { source?: Uint8Array } };
}
