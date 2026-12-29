// @ts-check

import { Check, Frozen, destroyObject } from "@cesium/core";

/** @import { TypedArray } from "@cesium/core"; */
/** @import Buffer from "../../Renderer/Buffer.js"; */
/** @import Texture from "../../Renderer/Texture.js"; */
/** @import { Attribute, Components, Indices, TextureReader } from "../ModelComponents.js"; */
/** @import PropertyTable from "../PropertyTable.js"; */

/**
 * The GPU resources of a model, and the component tree that describes them.
 * The model's pipeline stages read buffers, textures, and typed arrays kept in
 * memory through lookups keyed by the description objects of the component
 * tree.
 *
 * @private
 */
class ModelGpuResources {
  /**
   * @param {object} options Object with the following properties:
   * @param {{components: Components}} options.modelSource The loader that produced the component tree.
   */
  constructor(options) {
    options = options ?? Frozen.EMPTY_OBJECT;
    const { modelSource } = options;

    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object("options.modelSource", modelSource);
    //>>includeEnd('debug');

    /** @type {Components} */
    this._components = modelSource.components;
  }

  /**
   * The component tree describing the model.
   *
   * @type {Components}
   * @readonly
   * @ignore
   */
  get components() {
    return this._components;
  }

  /**
   * Gets the vertex buffer of an attribute.
   *
   * @param {Attribute} attribute The attribute.
   * @returns {Buffer|undefined} The vertex buffer, or <code>undefined</code> if the attribute has none.
   * @ignore
   */
  getVertexBuffer(attribute) {
    // The attribute still holds the buffer for now. It will move into this class.
    return attribute.buffer;
  }

  /**
   * Gets the index buffer of indices.
   *
   * @param {Indices} indices The indices.
   * @returns {Buffer|undefined} The index buffer, or <code>undefined</code> if the indices have none.
   * @ignore
   */
  getIndexBuffer(indices) {
    // The indices still hold the buffer for now. It will move into this class.
    return indices.buffer;
  }

  /**
   * Gets the texture of a texture reader.
   *
   * @param {TextureReader} textureReader The texture reader.
   * @returns {Texture|undefined} The texture, or <code>undefined</code> if it isn't loaded.
   * @ignore
   */
  getTexture(textureReader) {
    // The texture reader still holds the texture for now. It will move into this class.
    return textureReader.texture;
  }

  /**
   * Gets the texture that packs the GPU-compatible properties of a property table.
   *
   * @param {PropertyTable} propertyTable The property table.
   * @returns {Texture|undefined} The texture, or <code>undefined</code> if the table has none.
   * @ignore
   */
  getPropertyTableTexture(propertyTable) {
    // The property table still holds the texture for now. It will move into this class.
    // @ts-expect-error Requires PropertyTable conversion to ES6 class.
    return propertyTable.texture;
  }

  /**
   * Gets the values kept in memory for an attribute or indices.
   *
   * @param {Attribute|Indices} attributeOrIndices The attribute or indices.
   * @returns {TypedArray|undefined} The values, or <code>undefined</code> if none are kept.
   * @ignore
   */
  getTypedArray(attributeOrIndices) {
    // The attribute or indices still hold the values for now. They will move into this class.
    return attributeOrIndices.typedArray;
  }

  /**
   * Replaces the values kept in memory for an attribute. Other attributes that
   * share the previous values keep them.
   *
   * @param {Attribute} attribute The attribute.
   * @param {Uint8Array|Int8Array|Uint16Array|Int16Array|Uint32Array|Int32Array|Float32Array} typedArray The new values.
   * @ignore
   */
  setTypedArray(attribute, typedArray) {
    attribute.typedArray = typedArray;
  }

  /**
   * Releases the values kept in memory for an attribute or indices, once
   * they're no longer needed. Other attributes or indices that share the
   * values keep them.
   *
   * @param {Attribute|Indices} attributeOrIndices The attribute or indices.
   * @ignore
   */
  releaseTypedArray(attributeOrIndices) {
    attributeOrIndices.typedArray = undefined;
  }

  /**
   * Returns true if this object was destroyed; otherwise, false.
   *
   * @returns {boolean} <code>true</code> if this object was destroyed; otherwise, <code>false</code>.
   * @ignore
   */
  isDestroyed() {
    return false;
  }

  /**
   * Destroys the GPU resources.
   *
   * @ignore
   */
  destroy() {
    return destroyObject(this);
  }
}

export default ModelGpuResources;
