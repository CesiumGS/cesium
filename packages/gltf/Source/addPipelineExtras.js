import ForEach from "./ForEach.js";

/** @import { Gltf1, Gltf2 } from "../SchemaTypes/index.js"; */
/** @import { Gltf08 } from "./Gltf08.js"; */

/**
 * Adds extras._pipeline to each buffer in the glTF asset, to hold the buffer's data.
 * This stage runs before updateVersion and handles both glTF 1.0 and glTF 2.0 assets.
 *
 * @param {Gltf08 | Gltf1 | Gltf2} gltf A javascript object containing a glTF asset.
 * @returns {Gltf08 | Gltf1 | Gltf2} The glTF asset with the added pipeline extras.
 *
 * @internal
 */
function addPipelineExtras(gltf) {
  ForEach.buffer(gltf, function (buffer) {
    addExtras(buffer);
  });

  return gltf;
}

/**
 * @param {Gltf1.Buffer | Gltf2.Buffer} buffer
 *
 * @private
 */
function addExtras(buffer) {
  const extras = /** @type {Object<string, unknown>} */ (buffer.extras ?? {});
  extras._pipeline = extras._pipeline ?? {};
  buffer.extras = extras;
}

export default addPipelineExtras;
