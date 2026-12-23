/** @import { Gltf1 } from "../SchemaTypes/index.js"; */
/** @import { Gltf08 } from "./Gltf08.js"; */

/**
 * Returns a copy of a glTF 0.8 material with the technique and values of its
 * instanceTechnique moved onto the material.
 *
 * @param {Gltf08.Material} material
 * @returns {Gltf1.Material}
 *
 * @private
 */
function convert08Material(material) {
  const { instanceTechnique, ...rest } = material;
  return { ...rest, ...instanceTechnique };
}

export default convert08Material;
