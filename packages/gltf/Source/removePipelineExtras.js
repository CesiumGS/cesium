import { defined } from "@cesium/core";
import ForEach from "./ForEach.js";

/** @import { Gltf2 } from "../SchemaTypes/index.js"; */
/** @import { PipelineBuffer } from "./PipelineBuffer.js"; */

/**
 * Iterate through the buffers within the glTF and delete their pipeline extras object.
 *
 * @param {Gltf2} gltf A javascript object containing a glTF asset.
 * @returns {Gltf2} glTF with no pipeline extras.
 *
 * @internal
 */
function removePipelineExtras(gltf) {
  ForEach.buffer(gltf, function (buffer) {
    removeExtras(/** @type {PipelineBuffer} */ (buffer));
  });

  return gltf;
}

/**
 * @param {PipelineBuffer} object
 *
 * @private
 */
function removeExtras(object) {
  if (!defined(object.extras)) {
    return;
  }

  if (defined(object.extras._pipeline)) {
    delete object.extras._pipeline;
  }

  if (Object.keys(object.extras).length === 0) {
    delete object.extras;
  }
}

export default removePipelineExtras;
