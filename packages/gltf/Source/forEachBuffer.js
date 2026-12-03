import ForEach from "./ForEach.js";

/** @import { Gltf1, Gltf2 } from "../SchemaTypes/index.js"; */
/** @import { Gltf08 } from "./Gltf08.js"; */
/** @import { ForEachElementHandler } from "./ForEachElementHandler.js"; */

/**
 * Calls the handler with each buffer in a glTF.
 *
 * @param {Gltf08 | Gltf1 | Gltf2} gltf A javascript object containing a glTF asset.
 * @param {ForEachElementHandler} handler Called with each buffer.
 * @returns {*} The first defined value returned by the handler.
 *
 * @internal
 */
function forEachBuffer(gltf, handler) {
  return ForEach.buffer(gltf, handler);
}

export default forEachBuffer;
