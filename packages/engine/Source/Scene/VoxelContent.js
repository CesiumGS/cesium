import {
  AttributeType,
  Check,
  ComponentDatatype,
  DeveloperError,
  defined,
  destroyObject,
} from "@cesium/core";
import GltfLoader from "./GltfLoader.js";
import MetadataComponentType from "./MetadataComponentType.js";
import MetadataType from "./MetadataType.js";

/** @import { TypedArray } from "@cesium/core"; */

/**
 * <div class="notice">
 * To construct a VoxelContent, call {@link VoxelContent.fromMetadataArray} or {@link VoxelContent.fromGltf}. Do not call the constructor directly.
 * </div>
 * An object representing voxel content for a {@link Cesium3DTilesVoxelProvider}.
 *
 * @alias VoxelContent
 * @internalConstructor
 *
 * @privateParam {object} options An object with the following properties:
 * @privateParam {TypedArray[]} options.metadata The metadata for this voxel content.
 *
 * @exception {DeveloperError} metadata must be an array of TypedArrays.
 *
 * @experimental This feature is not final and is subject to change without Cesium's standard deprecation policy.
 */
function VoxelContent(options) {
  //>>includeStart('debug', pragmas.debug);
  Check.typeOf.object("options", options);
  if (!Array.isArray(options.metadata)) {
    throw new DeveloperError("metadata must be an array of TypedArrays.");
  }
  //>>includeEnd('debug');

  this._metadata = options.metadata;
}

Object.defineProperties(VoxelContent.prototype, {
  /**
   * The metadata for this voxel content.
   * The metadata is an array of typed arrays, one for each field.
   * The data for one field is a flattened 3D array ordered by X, then Y, then Z.
   *
   * @memberof VoxelContent.prototype
   * @type {TypedArray[]}
   * @readonly
   */
  metadata: {
    get: function () {
      return this._metadata;
    },
  },
});

/**
 * Constructs a VoxelContent from an array of metadata.
 *
 * @param {TypedArray[]} metadata The metadata to use for this voxel content.
 * @returns {VoxelContent} A VoxelContent containing the specified metadata.
 */
VoxelContent.fromMetadataArray = function (metadata) {
  //>>includeStart('debug', pragmas.debug);
  Check.typeOf.object("metadata", metadata);
  if (!Array.isArray(metadata)) {
    throw new DeveloperError("metadata must be an array of TypedArrays.");
  }
  //>>includeEnd('debug');

  return new VoxelContent({ metadata });
};

/**
 * Constructs a VoxelContent from a glTF resource.
 *
 * @param {Resource} resource A Resource pointing to a glTF containing voxel content.
 * @param {VoxelProvider} provider The provider that the voxel content is for.
 * @returns {Promise<VoxelContent>} A promise that resolves to the voxel content.
 *
 * @private
 */
VoxelContent.fromGltf = async function (resource, provider) {
  //>>includeStart('debug', pragmas.debug);
  Check.typeOf.object("resource", resource);
  Check.typeOf.object("provider", provider);
  //>>includeEnd('debug');

  // Construct the glTF loader
  const loader = new GltfLoader({
    gltfResource: resource,
    releaseGltfJson: false,
  });

  try {
    await loader.load();

    const { structuralMetadata, scene } = loader.components;
    const { attributes } = scene.nodes[0].primitives[0];
    await Promise.all(
      attributes.map((attribute) => attribute.vertexDataLoader?.load()),
    );

    const metadata = processAttributes(
      attributes,
      structuralMetadata,
      provider,
    );
    return new VoxelContent({ metadata });
  } finally {
    loader.destroy();
  }
};

/**
 * Processes the attributes from the glTF loader, reordering them into the order expected by the provider.
 *
 * @param {ModelComponents.Attribute[]} attributes The attributes to process, whose data loaders are loaded
 * @param {StructuralMetadata} structuralMetadata Information from the glTF EXT_structural_metadata extension
 * @param {VoxelProvider} provider The provider that the voxel content is for.
 * @returns {TypedArray[]} An array of typed arrays containing the attribute values
 * @private
 */
function processAttributes(attributes, structuralMetadata, provider) {
  const { className, names, types, componentTypes } = provider;
  const propertyAttribute = structuralMetadata.propertyAttributes.find(
    (p) => p.class.id === className,
  );
  const { properties } = propertyAttribute;
  const data = new Array(names.length);

  for (let i = 0; i < attributes.length; i++) {
    // Find the appropriate glTF attribute based on its name.
    const name = properties[names[i]].attribute;
    const attribute = attributes.find((a) => a.name === name);
    if (!defined(attribute)) {
      continue;
    }

    const componentDatatype = MetadataComponentType.toComponentDatatype(
      componentTypes[i],
    );
    const componentCount = MetadataType.getComponentCount(types[i]);
    const totalCount = attribute.count * componentCount;
    data[i] = getAttributeValues(attribute, componentDatatype, totalCount);
  }

  return data;
}

/**
 * Gets the values of an attribute as a view of the glTF buffer. Values that are
 * interleaved or misaligned can't be viewed, so they are packed into a new array.
 *
 * @param {ModelComponents.Attribute} attribute The attribute, whose data loader is loaded
 * @param {ComponentDatatype} componentDatatype The datatype of the values
 * @param {number} length The number of values
 * @returns {TypedArray} The values
 * @private
 */
function getAttributeValues(attribute, componentDatatype, length) {
  const { vertexDataLoader, byteStride } = attribute;
  const elementByteLength =
    AttributeType.getNumberOfComponents(attribute.type) *
    ComponentDatatype.getSizeInBytes(attribute.componentDatatype);
  const isInterleaved = defined(byteStride) && byteStride !== elementByteLength;

  let values = vertexDataLoader.typedArray;
  let byteOffset = values.byteOffset + attribute.byteOffset;
  const isAligned =
    byteOffset % ComponentDatatype.getSizeInBytes(componentDatatype) === 0;

  if (isInterleaved || !isAligned) {
    values = vertexDataLoader.getPackedTypedArray(attribute);
    byteOffset = values.byteOffset;
  }

  return ComponentDatatype.createArrayBufferView(
    componentDatatype,
    values.buffer,
    byteOffset,
    length,
  );
}

/**
 * Returns true if this object was destroyed; otherwise, false.
 * <br /><br />
 * If this object was destroyed, it should not be used; calling any function other than
 * <code>isDestroyed</code> will result in a {@link DeveloperError} exception.
 *
 * @returns {boolean} <code>true</code> if this object was destroyed; otherwise, <code>false</code>.
 *
 * @see VoxelContent#destroy
 *
 * @private
 */
VoxelContent.prototype.isDestroyed = function () {
  return false;
};

/**
 * Frees the resources used by this object.
 * @private
 */
VoxelContent.prototype.destroy = function () {
  return destroyObject(this);
};

export default VoxelContent;
