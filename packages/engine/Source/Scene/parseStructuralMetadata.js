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
import MetadataComponentType from "./MetadataComponentType.js";
import MetadataType from "./MetadataType.js";

/**
 * Parse the <code>EXT_structural_metadata</code> glTF extension to create a
 * structural metadata object.
 *
 * @param {object} options Object with the following properties:
 * @param {object} options.extension The extension JSON object.
 * @param {MetadataSchema} options.schema The parsed schema.
 * @param {Object<string, Uint8Array>} [options.bufferViews] An object mapping bufferView IDs to Uint8Array objects.
 * @param {Object<string, ModelComponents.TextureReader>} [options.textureReaders] An object mapping glTF texture IDs to the texture readers of those textures.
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
          textureReaders: options.textureReaders,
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
 * Gets the property views of a property table's GPU-compatible properties, which
 * are packed into a texture when one is created for the table.
 *
 * @param {object} propertyTable The property table JSON.
 * @param {Object<string, Uint8Array>} bufferViews An object mapping bufferView IDs to Uint8Array objects for the given property table.
 * @param {MetadataClass} classDefinition Class defined in the schema
 * @returns {Array<{view: Uint8Array, classProperty: MetadataClassProperty}>} The views of the GPU-compatible properties, which are empty if they can't be collected.
 *
 * @private
 */
function getGpuCompatibleProperties(
  propertyTable,
  bufferViews,
  classDefinition,
) {
  const properties = propertyTable.properties;
  if (!defined(properties)) {
    return [];
  }

  try {
    return collectGpuCompatiblePropertyInfo(
      properties,
      bufferViews,
      classDefinition,
      propertyTable.count,
    );
  } catch (error) {
    console.warn(
      `Failed to create texture for property table "${propertyTable.name}": ${error.message}`,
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
    let bufferView = defined(property)
      ? bufferViews[property.values]
      : createNoDataBufferView(classProperty, numFeatures);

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
  // noData can be a number, an array of numbers (e.g. for vecN types), or a nested array of numbers (e.g. for arrays of vecN types).
  let noData = classProperty.noData;
  const metadataComponentCount = MetadataType.getComponentCount(
    classProperty.type,
  );
  const metadataArrayLength = classProperty.isArray
    ? classProperty.arrayLength
    : 1;

  // Special case: noData enum values are specified as strings, so we need to convert them to numbers here.
  if (classProperty.type === MetadataType.ENUM) {
    const enumDefinition = classProperty.enumType;
    noData = enumDefinition.valuesByName[noData];
  }

  // Wrap noData in an array (up to two times) so we can treat it uniformly in the loop below.
  if (metadataComponentCount === 1) {
    noData = [noData];
  }

  if (metadataArrayLength === 1) {
    noData = [noData];
  }

  const bytesPerElement = classProperty.cpuBytesPerElement();
  const bytesPerComponent = MetadataComponentType.getSizeInBytes(
    classProperty.valueType,
  );
  const buffer = new ArrayBuffer(bytesPerElement * numFeatures);
  const view = new DataView(buffer);
  const accessors = MetadataComponentType.getDataViewAccessors(
    view,
    classProperty.valueType,
  );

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

// Exposed for testing
parseStructuralMetadata._oneTimeWarning = oneTimeWarning;
export default parseStructuralMetadata;
