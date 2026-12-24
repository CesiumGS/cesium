import { Cartesian2, Check, Frozen, Matrix3, defined } from "@cesium/core";
import ModelComponents from "./ModelComponents.js";

/**
 * glTF loading utilities.
 *
 * @namespace GltfLoaderUtil
 *
 * @private
 */
const GltfLoaderUtil = {};

/**
 * Get the image ID referenced by a texture.
 * <p>
 * When the texture has the EXT_texture_webp extension, the WebP image ID is
 * returned. Otherwise, when it has the KHR_texture_basisu extension, the KTX2
 * image ID is returned.
 * </p>
 *
 * @param {object} options Object with the following properties:
 * @param {object} options.gltf The glTF JSON.
 * @param {number} options.textureId The texture ID.
 *
 * @returns {number} The image ID.
 * @private
 */
GltfLoaderUtil.getImageIdFromTexture = function (options) {
  options = options ?? Frozen.EMPTY_OBJECT;
  const { gltf, textureId } = options;

  //>>includeStart('debug', pragmas.debug);
  Check.typeOf.object("options.gltf", gltf);
  Check.typeOf.number("options.textureId", textureId);
  //>>includeEnd('debug');

  const texture = gltf.textures[textureId];
  const extensions = texture.extensions;
  if (defined(extensions)) {
    if (defined(extensions.EXT_texture_webp)) {
      return extensions.EXT_texture_webp.source;
    } else if (defined(extensions.KHR_texture_basisu)) {
      return extensions.KHR_texture_basisu.source;
    }
  }
  return texture.source;
};

const defaultScale = new Cartesian2(1.0, 1.0);

/**
 * Create a model texture reader.
 *
 * @param {object} options Object with the following properties:
 * @param {object} options.textureInfo The texture info JSON.
 * @param {object} [options.gltf] The glTF JSON. When given, the reader takes the wrap modes and filters of the texture's sampler.
 * @param {string} [options.channels] The texture channels to read from.
 * @param {Texture} [options.texture] The texture object.
 *
 * @returns {ModelComponents.TextureReader} The texture reader for this model.
 */
GltfLoaderUtil.createModelTextureReader = function (options) {
  options = options ?? Frozen.EMPTY_OBJECT;
  const { textureInfo, gltf, channels, texture } = options;

  //>>includeStart('debug', pragmas.debug);
  Check.typeOf.object("options.textureInfo", textureInfo);
  //>>includeEnd('debug');

  let texCoord = textureInfo.texCoord ?? 0;
  let transform;

  const textureTransform = textureInfo.extensions?.KHR_texture_transform;

  if (defined(textureTransform)) {
    texCoord = textureTransform.texCoord ?? texCoord;

    const offset = defined(textureTransform.offset)
      ? Cartesian2.unpack(textureTransform.offset)
      : Cartesian2.ZERO;
    let rotation = textureTransform.rotation ?? 0.0;
    const scale = defined(textureTransform.scale)
      ? Cartesian2.unpack(textureTransform.scale)
      : defaultScale;

    // glTF assumes UV coordinates start with (0, 0) in the top left corner
    // (y-down) unlike WebGL which puts (0, 0) in the bottom left corner (y-up).
    // This means rotations are reversed since the angle from x to y is now
    // clockwise instead of CCW. Translations and scales are not impacted by
    // this.
    rotation = -rotation;

    // prettier-ignore
    transform = new Matrix3(
      Math.cos(rotation) * scale.x, -Math.sin(rotation) * scale.y, offset.x,
      Math.sin(rotation) * scale.x, Math.cos(rotation) * scale.y, offset.y,
      0.0, 0.0, 1.0
    );
  }

  const modelTextureReader = new ModelComponents.TextureReader();
  modelTextureReader.index = textureInfo.index;
  modelTextureReader.texture = texture;
  modelTextureReader.texCoord = texCoord;
  modelTextureReader.scale = textureInfo.scale;
  modelTextureReader.transform = transform;
  modelTextureReader.channels = channels;

  if (defined(gltf)) {
    const samplerId = gltf.textures[textureInfo.index].sampler;
    if (defined(samplerId)) {
      const sampler = gltf.samplers[samplerId];
      modelTextureReader.wrapS = sampler.wrapS;
      modelTextureReader.wrapT = sampler.wrapT;
      modelTextureReader.minFilter = sampler.minFilter;
      modelTextureReader.magFilter = sampler.magFilter;
    }
  }

  // EXT_textureInfo_constant_lod extension
  const constantLodExtension =
    textureInfo.extensions?.EXT_textureInfo_constant_lod;
  if (defined(constantLodExtension)) {
    modelTextureReader.constantLod = {
      repetitions: constantLodExtension.repetitions ?? 1.0,
      offset: defined(constantLodExtension.offset)
        ? Cartesian2.unpack(constantLodExtension.offset)
        : Cartesian2.ZERO,
      minClampDistance: constantLodExtension.minClampDistance ?? 1.0,
      maxClampDistance: constantLodExtension.maxClampDistance ?? 4294967296.0,
    };
  }

  return modelTextureReader;
};

export default GltfLoaderUtil;
