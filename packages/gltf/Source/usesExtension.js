import { defined } from "@cesium/core";

/** @import { Gltf1, Gltf2 } from "../SchemaTypes/index.js"; */
/** @import { Gltf08 } from "./Gltf08.js"; */

/**
 * Checks whether the glTF uses the given extension.
 *
 * @param {Gltf08 | Gltf1 | Gltf2} gltf A javascript object containing a glTF asset.
 * @param {string} extension The name of the extension.
 * @returns {boolean} Whether the glTF uses the given extension.
 *
 * @internal
 */
function usesExtension(gltf, extension) {
  return (
    defined(gltf.extensionsUsed) && gltf.extensionsUsed.indexOf(extension) >= 0
  );
}

export default usesExtension;
