import { ComponentDatatype, defined } from "@cesium/core";
import numberOfComponentsForType from "./numberOfComponentsForType.js";

/** @import { Gltf2 } from "../SchemaTypes/index.js"; */

/**
 * Returns the byte stride of the provided accessor.
 * If the byteStride is 0, it is calculated based on type and componentType
 *
 * @param {Gltf2} gltf A javascript object containing a glTF asset.
 * @param {Gltf2.Accessor} accessor The accessor.
 * @returns {number} The byte stride of the accessor.
 *
 * @internal
 */
function getAccessorByteStride(gltf, accessor) {
  const bufferViewId = accessor.bufferView;
  if (defined(bufferViewId)) {
    const bufferView = gltf.bufferViews[bufferViewId];
    if (defined(bufferView.byteStride) && bufferView.byteStride > 0) {
      return bufferView.byteStride;
    }
  }
  return (
    // @ts-expect-error https://github.com/CesiumGS/cesium/issues/13420
    ComponentDatatype.getSizeInBytes(accessor.componentType) *
    numberOfComponentsForType(accessor.type)
  );
}

export default getAccessorByteStride;
