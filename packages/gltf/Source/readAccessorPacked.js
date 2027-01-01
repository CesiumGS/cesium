import { defined } from "@cesium/core";
import getAccessorByteStride from "./getAccessorByteStride.js";
import getComponentReader from "./getComponentReader.js";
import numberOfComponentsForType from "./numberOfComponentsForType.js";

/** @import { Gltf2 } from "../SchemaTypes/index.js"; */
/** @import { PipelineBuffer } from "./PipelineBuffer.js"; */

/**
 * Returns the accessor data in a contiguous array.
 *
 * @param {Gltf2} gltf A javascript object containing a glTF asset.
 * @param {Gltf2.Accessor} accessor The accessor.
 * @returns {number[]} The accessor values in a contiguous array.
 *
 * @private
 */
function readAccessorPacked(gltf, accessor) {
  const byteStride = getAccessorByteStride(gltf, accessor);
  const numberOfComponents = numberOfComponentsForType(accessor.type);
  const count = accessor.count;
  const values = new Array(numberOfComponents * count);

  if (!defined(accessor.bufferView)) {
    return values.fill(0);
  }

  const bufferView = gltf.bufferViews[accessor.bufferView];
  const buffer = /** @type {PipelineBuffer} */ (
    gltf.buffers[bufferView.buffer]
  );
  const source = buffer.extras._pipeline.source;
  let byteOffset =
    accessor.byteOffset + bufferView.byteOffset + source.byteOffset;

  const dataView = new DataView(source.buffer);
  const components = new Array(numberOfComponents);
  const componentReader = getComponentReader(accessor.componentType);

  for (let i = 0; i < count; ++i) {
    componentReader(dataView, byteOffset, numberOfComponents, components);
    for (let j = 0; j < numberOfComponents; ++j) {
      values[i * numberOfComponents + j] = components[j];
    }
    byteOffset += byteStride;
  }
  return values;
}

export default readAccessorPacked;
