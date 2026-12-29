// @ts-check

import { PixelDatatype, PixelFormat, oneTimeWarning } from "@cesium/core";
import Sampler from "../Renderer/Sampler.js";
import Texture from "../Renderer/Texture.js";
import TextureWrap from "../Renderer/TextureWrap.js";
import TextureMagnificationFilter from "../Renderer/TextureMagnificationFilter.js";
import TextureMinificationFilter from "../Renderer/TextureMinificationFilter.js";
import ContextLimits from "../Renderer/ContextLimits.js";
import MetadataComponentType from "./MetadataComponentType.js";
import MetadataType from "./MetadataType.js";

/** @import Context from "../Renderer/Context.js"; */
/** @import MetadataClassProperty from "./MetadataClassProperty.js"; */
/** @import PropertyTable, { GpuCompatibleProperty } from "./PropertyTable.js"; */

// Always use four channels for property table textures.
const NUM_CHANNELS = 4;

/**
 * Creates a texture from a set of property table properties (those which are GPU compatible).
 * Property values are packed linearly in a 2D RGBA8 texture.
 *
 * @param {PropertyTable} propertyTable The property table.
 * @param {Context} context The rendering context.
 * @returns {Texture|undefined} The created texture, or <code>undefined</code> if no properties are GPU compatible.
 *
 * @private
 */
function createTextureForPropertyTable(propertyTable, context) {
  // @ts-expect-error Requires PropertyTable conversion to ES6 class.
  const { name, count: numFeatures, gpuCompatibleProperties } = propertyTable;

  const numGpuCompatibleProperties = gpuCompatibleProperties.length;

  if (numGpuCompatibleProperties === 0) {
    return undefined;
  }

  if (numFeatures === 0) {
    return undefined;
  }

  // @ts-expect-error Missing types.
  const maxTextureSize = ContextLimits.maximumTextureSize;
  const textureWidth = Math.min(numFeatures, maxTextureSize);
  const totalTexels = numGpuCompatibleProperties * numFeatures;
  const textureHeight = Math.ceil(totalTexels / textureWidth);

  if (textureHeight > maxTextureSize) {
    createTextureForPropertyTable._oneTimeWarning(
      "PropertyTableTextureExceedsMaximumSize",
      `Cannot create a texture for the property table "${name}" because it exceeds the maximum texture size of ${maxTextureSize}.`,
    );
    return undefined;
  }

  let packedBufferView;
  try {
    packedBufferView = packPropertyTablePropertiesIntoRGBA8(
      gpuCompatibleProperties,
      numFeatures,
      textureWidth,
      textureHeight,
    );
  } catch (error) {
    console.warn(
      `Failed to create texture for property table "${name}": ${error.message}`,
    );
    return undefined;
  }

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

/**
 * When a property is part of a tileset class schema but not used in a property table,
 * we create a buffer view filled with the property's noData value.
 *
 * @param {MetadataClassProperty} classProperty The class property definition.
 * @param {number} numFeatures The number of features in the property table.
 *
 * @returns {Uint8Array} A buffer view filled with the property's noData value.
 *
 * @private
 */
function createNoDataBufferView(classProperty, numFeatures) {
  // @ts-expect-error Requires MetadataClassProperty conversion to ES6 class.
  const { type, isArray, arrayLength, enumType, valueType } = classProperty;
  // noData can be a number, an array of numbers (e.g. for vecN types), or a nested array of numbers (e.g. for arrays of vecN types).
  // @ts-expect-error Requires MetadataClassProperty conversion to ES6 class.
  let noData = classProperty.noData;
  // @ts-expect-error https://github.com/CesiumGS/cesium/issues/13420
  const metadataComponentCount = MetadataType.getComponentCount(type);
  const metadataArrayLength = isArray ? arrayLength : 1;

  // Special case: noData enum values are specified as strings, so we need to convert them to numbers here.
  if (type === MetadataType.ENUM) {
    noData = enumType.valuesByName[noData];
  }

  // Wrap noData in an array (up to two times) so we can treat it uniformly in the loop below.
  if (metadataComponentCount === 1) {
    noData = [noData];
  }

  if (metadataArrayLength === 1) {
    noData = [noData];
  }

  const bytesPerElement = classProperty.cpuBytesPerElement();
  // @ts-expect-error https://github.com/CesiumGS/cesium/issues/13420
  const bytesPerComponent = MetadataComponentType.getSizeInBytes(valueType);
  const buffer = new ArrayBuffer(bytesPerElement * numFeatures);
  const view = new DataView(buffer);
  // @ts-expect-error https://github.com/CesiumGS/cesium/issues/13420
  const accessors = MetadataComponentType.getDataViewAccessors(view, valueType);

  for (let i = 0; i < numFeatures; i++) {
    for (let j = 0; j < metadataArrayLength; j++) {
      for (let k = 0; k < metadataComponentCount; k++) {
        const componentIdx = j * metadataComponentCount + k;
        accessors.set(
          bytesPerElement * i + componentIdx * bytesPerComponent,
          noData[j][k],
        );
      }
    }
  }

  return new Uint8Array(buffer);
}

/**
 * Makes one big buffer view to load into the texture.
 * <p>
 * Since each texel is always 4 bytes (RGBA8 format), elements less than 4 bytes need to be padded (respecting little-endian order).
 * Exception: single-component 64-bit types can be downcast to 32-bit for GPU compatibility (with potential loss of precision / range).
 * </p>
 *
 * @param {GpuCompatibleProperty[]} propertyInfos The properties to pack.
 * @param {number} numFeatures The number of features in the property table.
 * @param {number} textureWidth The width of the texture, in texels.
 * @param {number} textureHeight The height of the texture, in texels.
 * @returns {Uint8Array} The packed texels.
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
    const { view, classProperty } = propertyInfos[propertyIndex];
    const propertyInfo = {
      view: view ?? createNoDataBufferView(classProperty, numFeatures),
      classProperty: classProperty,
    };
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
 * Packs a property by copying the bytes of each element into its texel.
 *
 * @param {GpuCompatibleProperty} propertyInfo The property to pack.
 * @param {Uint8Array} packedBufferView The texels to write to.
 * @param {number} propertyLinearTexelOffset The index of the property's first texel.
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

/**
 * Packs a property whose components need to be downcast. This is the slow path: rather than doing a straight copy,
 * we need to interpret and downcast each element before packing it into the GPU buffer.
 * <p>
 * This function does not handle properties with multiple components per element (or arrays). While not complete, this is OK because
 * multi-component properties with 64-bit types - even when downcast to 32 bits - cannot fit into a single RGBA8 texel.
 * </p>
 *
 * @param {GpuCompatibleProperty} propertyInfo The property to pack.
 * @param {DataView} packedDataView The texels to write to.
 * @param {number} propertyLinearTexelOffset The index of the property's first texel.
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
createTextureForPropertyTable._oneTimeWarning = oneTimeWarning;
export default createTextureForPropertyTable;
