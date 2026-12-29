// @ts-check

import { Check, Frozen, destroyObject } from "@cesium/core";

/** @import Texture from "../../Renderer/Texture.js"; */
/** @import { Components, TextureReader } from "../ModelComponents.js"; */
/** @import PropertyTable from "../PropertyTable.js"; */

/**
 * The GPU resources of a model, and the component tree that describes them.
 * The model's pipeline stages read textures through lookups keyed by the
 * description objects of the component tree.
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
