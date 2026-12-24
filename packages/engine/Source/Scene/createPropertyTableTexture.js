// @ts-check

import { PixelDatatype, PixelFormat, oneTimeWarning } from "@cesium/core";
import ContextLimits from "../Renderer/ContextLimits.js";
import Sampler from "../Renderer/Sampler.js";
import Texture from "../Renderer/Texture.js";
import TextureMagnificationFilter from "../Renderer/TextureMagnificationFilter.js";
import TextureMinificationFilter from "../Renderer/TextureMinificationFilter.js";
import TextureWrap from "../Renderer/TextureWrap.js";
import MetadataComponentType from "./MetadataComponentType.js";

/** @import Context from "../Renderer/Context.js"; */
/** @import MetadataClassProperty from "./MetadataClassProperty.js"; */
/** @import PropertyTable from "./PropertyTable.js"; */

// Always use four channels for property table textures.
const NUM_CHANNELS = 4;

/**
 * Creates a texture from the GPU-compatible properties of a property table.
 * Property values are packed linearly in a 2D RGBA8 texture.
 *
 * @param {PropertyTable} propertyTable The property table.
 * @param {Context} context The rendering context.
 * @returns {Texture|undefined} The created texture, or <code>undefined</code> if the table has no GPU-compatible properties or no features, or the texture would exceed the maximum texture size.
 *
 * @private
 */
function createPropertyTableTexture(propertyTable, context) {
  // @ts-expect-error Requires PropertyTable conversion to ES6 class.
  const gpuCompatibleProperties = propertyTable.gpuCompatibleProperties;
  const numGpuCompatibleProperties = gpuCompatibleProperties.length;
  if (numGpuCompatibleProperties === 0) {
    return undefined;
  }

  // @ts-expect-error Requires PropertyTable conversion to ES6 class.
  const numFeatures = propertyTable.count;
  if (numFeatures === 0) {
    return undefined;
  }

  // @ts-expect-error ContextLimits defines its limits with Object.defineProperties.
  const maxTextureSize = ContextLimits.maximumTextureSize;
  const textureWidth = Math.min(numFeatures, maxTextureSize);
  const totalTexels = numGpuCompatibleProperties * numFeatures;
  const textureHeight = Math.ceil(totalTexels / textureWidth);

  if (textureHeight > maxTextureSize) {
    createPropertyTableTexture._oneTimeWarning(
      "PropertyTableTextureExceedsMaximumSize",
      // @ts-expect-error Requires PropertyTable conversion to ES6 class.
      `Cannot create a texture for the property table "${propertyTable.name}" because it exceeds the maximum texture size of ${maxTextureSize}.`,
    );
    return undefined;
  }

  const packedBufferView = packPropertyTablePropertiesIntoRGBA8(
    gpuCompatibleProperties,
    numFeatures,
    textureWidth,
    textureHeight,
  );

  // Create a sampler fit for sampling raw data without mipmapping / filtering etc.
  const sampler = new Sampler({
    wrapS: TextureWrap.CLAMP_TO_EDGE,
    wrapT: TextureWrap.CLAMP_TO_EDGE,
    minificationFilter: TextureMinificationFilter.NEAREST,
    magnificationFilter: TextureMagnificationFilter.NEAREST,
  });

  return Texture.create({
    context: context,
    pixelFormat: PixelFormat.RGBA,
    pixelDatatype: PixelDatatype.UNSIGNED_BYTE,
    sampler: sampler,
    flipY: false,
    source: {
      width: textureWidth,
      height: textureHeight,
      arrayBufferView: packedBufferView,
    },
  });
}

// Make one big buffer view to load into the texture
// Since each texel is always 4 bytes (RGBA8 format), elements less than 4 bytes need to be padded (respecting little-endian order).
// Exception: single-component 64-bit types can be downcast to 32-bit for GPU compatibility (with potential loss of precision / range).
/**
 * @param {Array<{view: Uint8Array, classProperty: MetadataClassProperty}>} propertyInfos
 * @param {number} numFeatures
 * @param {number} textureWidth
 * @param {number} textureHeight
 * @returns {Uint8Array}
 * @private
 */
function packPropertyTablePropertiesIntoRGBA8(
  propertyInfos,
  numFeatures,
  textureWidth,
  textureHeight,
) {
  const numGpuCompatibleProperties = propertyInfos.length;
  const packedBufferView = new Uint8Array(
    textureWidth * textureHeight * NUM_CHANNELS,
  );
  const packedDataView = new DataView(
    packedBufferView.buffer,
    packedBufferView.byteOffset,
    packedBufferView.byteLength,
  );

  for (
    let propertyIndex = 0;
    propertyIndex < numGpuCompatibleProperties;
    propertyIndex++
  ) {
    const propertyInfo = propertyInfos[propertyIndex];
    const classProperty = propertyInfo.classProperty;
    const propertyLinearTexelOffset = propertyIndex * numFeatures;
    // @ts-expect-error Requires MetadataClassProperty conversion to ES6 class.
    const sourceType = classProperty.valueType;
    // @ts-expect-error https://github.com/CesiumGS/cesium/issues/13420
    const packedType = MetadataComponentType.gpuComponentType(sourceType);

    // E.g. When the source component type is INT64, we first downcast each element to INT32 before packing into the GPU buffer.
    if (sourceType !== packedType) {
      downcastAndPackProperty(
        propertyInfo,
        packedDataView,
        propertyLinearTexelOffset,
      );
      continue;
    }

    packProperty(propertyInfo, packedBufferView, propertyLinearTexelOffset);
  }

  return packedBufferView;
}

/**
 * @param {{view: Uint8Array, classProperty: MetadataClassProperty}} propertyInfo
 * @param {Uint8Array} packedBufferView
 * @param {number} propertyLinearTexelOffset
 * @private
 */
function packProperty(
  propertyInfo,
  packedBufferView,
  propertyLinearTexelOffset,
) {
  const bufferView = propertyInfo.view;
  const bytesPerElement = propertyInfo.classProperty.cpuBytesPerElement();
  const numElements = bufferView.length / bytesPerElement;

  for (let elementIndex = 0; elementIndex < numElements; elementIndex++) {
    const sourceOffset = elementIndex * bytesPerElement;
    const destinationOffset =
      (propertyLinearTexelOffset + elementIndex) * NUM_CHANNELS;

    packedBufferView.set(
      bufferView.subarray(sourceOffset, sourceOffset + bytesPerElement),
      destinationOffset,
    );
  }
}

// This is the slow path - rather than doing a straight copy, we need to interpret and downcast each element before packing it into the GPU buffer.
// Note: this function does not handle properties with multiple components per element (or arrays). While not complete, this is OK because
// multi-component properties with 64-bit types - even when downcast to 32 bits - cannot fit into a single RGBA8 texel.
/**
 * @param {{view: Uint8Array, classProperty: MetadataClassProperty}} propertyInfo
 * @param {DataView} packedDataView
 * @param {number} propertyLinearTexelOffset
 * @private
 */
function downcastAndPackProperty(
  propertyInfo,
  packedDataView,
  propertyLinearTexelOffset,
) {
  const classProperty = propertyInfo.classProperty;
  const bufferView = propertyInfo.view;
  // @ts-expect-error Requires MetadataClassProperty conversion to ES6 class.
  const sourceType = classProperty.valueType;
  // @ts-expect-error https://github.com/CesiumGS/cesium/issues/13420
  const packedType = MetadataComponentType.gpuComponentType(sourceType);

  const bytesPerElement = classProperty.cpuBytesPerElement();
  const numElements = bufferView.length / bytesPerElement;

  const sourceDataView = new DataView(
    bufferView.buffer,
    bufferView.byteOffset,
    bufferView.byteLength,
  );
  // @ts-expect-error https://github.com/CesiumGS/cesium/issues/13420
  const sourceAccessors = MetadataComponentType.getDataViewAccessors(
    sourceDataView,
    sourceType,
  );
  // @ts-expect-error https://github.com/CesiumGS/cesium/issues/13420
  const packedAccessors = MetadataComponentType.getDataViewAccessors(
    packedDataView,
    packedType,
  );

  // @ts-expect-error https://github.com/CesiumGS/cesium/issues/13420
  const downcastFunction = MetadataComponentType.downcastFunction(sourceType);

  for (let elementIndex = 0; elementIndex < numElements; elementIndex++) {
    const sourceElementOffset = elementIndex * bytesPerElement;
    const destinationElementOffset =
      (propertyLinearTexelOffset + elementIndex) * NUM_CHANNELS;

    const value = sourceAccessors.get(sourceElementOffset);
    packedAccessors.set(destinationElementOffset, downcastFunction(value));
  }
}

// Exposed for testing
createPropertyTableTexture._oneTimeWarning = oneTimeWarning;

export default createPropertyTableTexture;
