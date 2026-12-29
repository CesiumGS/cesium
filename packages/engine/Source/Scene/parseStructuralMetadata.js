import {
  Check,
  Frozen,
  RuntimeError,
  defined,
  oneTimeWarning,
} from "@cesium/core";
import PropertyTable from "./PropertyTable.js";
import PropertyTexture from "./PropertyTexture.js";
import PropertyAttribute from "./PropertyAttribute.js";
import StructuralMetadata from "./StructuralMetadata.js";
import MetadataTable from "./MetadataTable.js";
import createTextureForPropertyTable from "./createTextureForPropertyTable.js";

/**
 * Parse the <code>EXT_structural_metadata</code> glTF extension to create a
 * structural metadata object.
 *
 * @param {object} options Object with the following properties:
 * @param {object} options.extension The extension JSON object.
 * @param {MetadataSchema} options.schema The parsed schema.
 * @param {Object<string, Uint8Array>} [options.bufferViews] An object mapping bufferView IDs to Uint8Array objects.
 * @param {Object<string, Texture>} [options.textures] An object mapping texture IDs to {@link Texture} objects.
 * @param {Context} [options.context] The current rendering context.
 * @return {StructuralMetadata} A structural metadata object
 * @private
 * @experimental This feature is using part of the 3D Tiles spec that is not final and is subject to change without Cesium's standard deprecation policy.
 */
function parseStructuralMetadata(options) {
  options = options ?? Frozen.EMPTY_OBJECT;
  const extension = options.extension;

  // The calling code is responsible for loading the schema.
  // This keeps metadata parsing synchronous.
  const schema = options.schema;

  //>>includeStart('debug', pragmas.debug);
  Check.typeOf.object("options.extension", extension);
  Check.typeOf.object("options.schema", schema);
  //>>includeEnd('debug');

  const propertyTables = [];
  if (defined(extension.propertyTables)) {
    for (let i = 0; i < extension.propertyTables.length; i++) {
      const propertyTable = extension.propertyTables[i];
      const classDefinition = schema.classes[propertyTable.class];
      const gpuCompatibleProperties = getGpuCompatibleProperties(
        propertyTable,
        options.bufferViews,
        classDefinition,
      );

      const metadataTable = new MetadataTable({
        count: propertyTable.count,
        properties: propertyTable.properties,
        class: classDefinition,
        bufferViews: options.bufferViews,
      });

      propertyTables.push(
        new PropertyTable({
          id: i,
          name: propertyTable.name,
          count: propertyTable.count,
          metadataTable: metadataTable,
          extras: propertyTable.extras,
          extensions: propertyTable.extensions,
          gpuCompatibleProperties: gpuCompatibleProperties,
        }),
      );
    }

    for (const propertyTable of propertyTables) {
      propertyTable.texture = createTextureForPropertyTable(
        propertyTable,
        options.context,
      );
    }
  }

  const propertyTextures = [];
  if (defined(extension.propertyTextures)) {
    for (let i = 0; i < extension.propertyTextures.length; i++) {
      const propertyTexture = extension.propertyTextures[i];
      propertyTextures.push(
        new PropertyTexture({
          id: i,
          name: propertyTexture.name,
          propertyTexture: propertyTexture,
          class: schema.classes[propertyTexture.class],
          textures: options.textures,
        }),
      );
    }
  }

  const propertyAttributes = [];
  if (defined(extension.propertyAttributes)) {
    for (let i = 0; i < extension.propertyAttributes.length; i++) {
      const propertyAttribute = extension.propertyAttributes[i];
      propertyAttributes.push(
        new PropertyAttribute({
          id: i,
          name: propertyAttribute.name,
          class: schema.classes[propertyAttribute.class],
          propertyAttribute: propertyAttribute,
        }),
      );
    }
  }

  return new StructuralMetadata({
    schema: schema,
    propertyTables: propertyTables,
    propertyTextures: propertyTextures,
    propertyAttributes: propertyAttributes,
    statistics: extension.statistics,
    extras: extension.extras,
    extensions: extension.extensions,
  });
}

// Always use four channels for property table textures.
const NUM_CHANNELS = 4;

/**
 * Gets the properties of a property table that can be packed into a texture.
 *
 * @param {object} propertyTable The property table JSON.
 * @param {Object<string, Uint8Array>} bufferViews An object mapping bufferView IDs to Uint8Array objects for the given property table.
 * @param {MetadataClass} classDefinition Class defined in the schema
 * @returns {GpuCompatibleProperty[]} The GPU-compatible properties. Empty if there are none, or if the values of one are invalid.
 *
 * @private
 */
function getGpuCompatibleProperties(
  propertyTable,
  bufferViews,
  classDefinition,
) {
  const { name, count, properties } = propertyTable;
  if (!defined(properties)) {
    return [];
  }

  try {
    return collectGpuCompatiblePropertyInfo(
      properties,
      bufferViews,
      classDefinition,
      count,
    );
  } catch (error) {
    console.warn(
      `Failed to create texture for property table "${name}": ${error.message}`,
    );
    return [];
  }
}

function collectGpuCompatiblePropertyInfo(
  properties,
  bufferViews,
  classDefinition,
  numFeatures,
) {
  const propertyInfos = [];
  const classProperties = classDefinition.properties;

  // It's possible for a primitive in a tileset to only use a subset of the class properties defined in the schema.
  // For instance, the Design Tiler merges classes together by default, and omits properties in primitives that aren't used.
  // To make the default values available to the GPU, and to avoid compiling different versions of the shader for each primitive,
  // we iterate over _all_ class properties here - not just the properties in the property table.
  for (const [propertyId, classProperty] of Object.entries(classProperties)) {
    // Certain properties like strings, dynamic-sized arrays, and 64-bit types cannot be represented natively on the GPU.
    if (!classProperty.isGpuCompatible(NUM_CHANNELS)) {
      continue;
    }

    const property = properties[propertyId];
    if (!defined(property)) {
      // The property is packed with its noData value
      propertyInfos.push({
        view: undefined,
        classProperty: classProperty,
      });
      continue;
    }

    let bufferView = bufferViews[property.values];

    const bytesPerElement = classProperty.cpuBytesPerElement();
    const requiredByteLength = numFeatures * bytesPerElement;
    if (bufferView.length < requiredByteLength) {
      throw new RuntimeError(
        `Property with ID: "${propertyId}" has (${bufferView.length / bytesPerElement}), which does not match number of features in the property table: (${numFeatures}).`,
      );
    }
    // Ignore trailing bytes, as MetadataTableProperty does on the CPU.
    if (bufferView.length > requiredByteLength) {
      parseStructuralMetadata._oneTimeWarning(
        "PropertyTableBufferViewHasExcessBytes",
        `Property "${propertyId}" buffer view has byteLength ${bufferView.length}, which exceeds the required ${requiredByteLength} bytes for ${numFeatures} features. Ignoring trailing bytes.`,
      );
      bufferView = bufferView.subarray(0, requiredByteLength);
    }

    propertyInfos.push({
      view: bufferView,
      classProperty: classProperty,
    });
  }

  return propertyInfos;
}

// Exposed for testing
parseStructuralMetadata._oneTimeWarning = oneTimeWarning;
export default parseStructuralMetadata;
