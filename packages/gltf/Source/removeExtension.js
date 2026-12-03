import { defined } from "@cesium/core";
import removeExtensionsUsed from "./removeExtensionsUsed.js";

/** @import { Gltf2 } from "../SchemaTypes/index.js"; */

/**
 * Removes an extension from gltf.extensions, gltf.extensionsUsed, gltf.extensionsRequired, and any other objects in the glTF if it is present.
 *
 * @param {Gltf2} gltf A javascript object containing a glTF asset.
 * @param {string} extension The extension to remove.
 *
 * @returns {unknown} The extension data removed from gltf.extensions.
 *
 * @private
 */
function removeExtension(gltf, extension) {
  removeExtensionsUsed(gltf, extension); // Also removes from extensionsRequired

  return removeExtensionAndTraverse(gltf, extension);
}

/**
 * @param {unknown} object
 * @param {string} extension
 * @returns {unknown}
 *
 * @private
 */
function removeExtensionAndTraverse(object, extension) {
  if (Array.isArray(object)) {
    const length = object.length;
    for (let i = 0; i < length; ++i) {
      removeExtensionAndTraverse(object[i], extension);
    }
  } else if (
    object !== null &&
    typeof object === "object" &&
    object.constructor === Object
  ) {
    const properties = /** @type {Record<string, unknown>} */ (object);
    const extensions = /** @type {Record<string, unknown>|undefined} */ (
      properties.extensions
    );
    let extensionData;
    if (defined(extensions)) {
      extensionData = extensions[extension];
      if (defined(extensionData)) {
        delete extensions[extension];
        if (Object.keys(extensions).length === 0) {
          delete properties.extensions;
        }
      }
    }
    for (const key in properties) {
      if (Object.prototype.hasOwnProperty.call(properties, key)) {
        removeExtensionAndTraverse(properties[key], extension);
      }
    }
    return extensionData;
  }
}

export default removeExtension;
