import {
  Check,
  Frozen,
  Math as CesiumMath,
  PixelFormat,
  defined,
} from "@cesium/core";
import KTX2Transcoder from "../Core/KTX2Transcoder.js";
import Sampler from "../Renderer/Sampler.js";
import Texture from "../Renderer/Texture.js";
import TextureMagnificationFilter from "../Renderer/TextureMagnificationFilter.js";
import TextureMinificationFilter from "../Renderer/TextureMinificationFilter.js";
import TextureWrap from "../Renderer/TextureWrap.js";
import GpuResourceLoader from "./GpuResourceLoader.js";
import GpuResourceLoaderState from "./GpuResourceLoaderState.js";
import JobType from "./JobType.js";
import resizeImageToNextPowerOfTwo from "../Core/resizeImageToNextPowerOfTwo.js";

/**
 * Creates a texture from the image that a {@link GltfImageLoader} holds,
 * transcoding KTX2 files to a compressed format the context supports.
 * <p>
 * Implements the {@link GpuResourceLoader} interface.
 * </p>
 *
 * @private
 */
class GltfTextureLoader extends GpuResourceLoader {
  /**
   * @param {object} options Object with the following properties:
   * @param {ResourceCache} options.resourceCache The {@link ResourceCache} (to avoid circular dependencies).
   * @param {GltfImageLoader} options.imageLoader The cached loader holding the image.
   * @param {ModelComponents.TextureReader} options.textureReader The texture reader, with the sampler values to create the texture with.
   * @param {string} [options.cacheKey] The cache key of the resource.
   * @param {boolean} [options.asynchronous=true] Determines if WebGL resource creation will be spread out over several frames or block until all WebGL resources are created.
   */
  constructor(options) {
    super();

    options = options ?? Frozen.EMPTY_OBJECT;
    const resourceCache = options.resourceCache;
    const imageLoader = options.imageLoader;
    const textureReader = options.textureReader;
    const cacheKey = options.cacheKey;
    const asynchronous = options.asynchronous ?? true;

    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.func("options.resourceCache", resourceCache);
    Check.typeOf.object("options.imageLoader", imageLoader);
    Check.typeOf.object("options.textureReader", textureReader);
    //>>includeEnd('debug');

    this._resourceCache = resourceCache;
    this._imageLoader = resourceCache.get(imageLoader.cacheKey);
    this._textureReader = textureReader;
    this._cacheKey = cacheKey;
    this._asynchronous = asynchronous;
    this._image = undefined;
    this._mipLevels = undefined;
    this._texture = undefined;
    this._transcodePromise = undefined;
    this._state = GpuResourceLoaderState.WAITING_FOR_DATA;
    this._error = undefined;

    loadImage(this);
  }

  /**
   * The cache key of the resource.
   *
   *
   * @type {string}
   * @readonly
   * @private
   */
  get cacheKey() {
    return this._cacheKey;
  }

  /**
   * The texture.
   *
   *
   * @type {Texture}
   * @readonly
   * @private
   */
  get texture() {
    return this._texture;
  }

  /**
   * Creates the texture once the image is loaded, transcoding it first if it's a KTX2 file.
   *
   * @param {FrameState} frameState The frame state.
   * @returns {boolean} <code>true</code> once the texture is ready.
   *
   * @exception {RuntimeError} Failed to load texture.
   * @private
   */
  process(frameState) {
    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object("frameState", frameState);
    //>>includeEnd('debug');

    if (this._state === GpuResourceLoaderState.READY) {
      return true;
    }

    if (this._state === GpuResourceLoaderState.FAILED) {
      throw this.getError("Failed to load texture", this._error);
    }

    if (
      this._state === GpuResourceLoaderState.TRANSCODING &&
      !defined(this._transcodePromise)
    ) {
      this._transcodePromise = transcodeImage(this, frameState.context);
    }

    if (this._state !== GpuResourceLoaderState.UPLOADING) {
      return false;
    }

    let texture;
    if (this._asynchronous) {
      const textureJob = scratchTextureJob;
      textureJob.set(
        this._textureReader,
        this._cacheKey,
        this._image,
        this._mipLevels,
        frameState.context,
      );
      const jobScheduler = frameState.jobScheduler;
      if (!jobScheduler.execute(textureJob, JobType.TEXTURE)) {
        // Job scheduler is full. Try again next frame.
        return false;
      }
      texture = textureJob.texture;
    } else {
      texture = createTexture(
        this._textureReader,
        this._cacheKey,
        this._image,
        this._mipLevels,
        frameState.context,
      );
    }

    // Unload everything except the texture
    this.unload();

    this._texture = texture;
    this._state = GpuResourceLoaderState.READY;
    this._resourceCache.statistics.addTextureLoader(this);
    return true;
  }

  /**
   * Unloads the resource.
   * @private
   */
  unload() {
    if (defined(this._texture)) {
      this._texture.destroy();
    }

    if (defined(this._imageLoader) && !this._imageLoader.isDestroyed()) {
      this._resourceCache.unload(this._imageLoader);
    }

    this._imageLoader = undefined;
    this._image = undefined;
    this._mipLevels = undefined;
    this._texture = undefined;
  }

  /**
   * Create a sampler from the sampler values of a texture reader. Undefined or invalid
   * values default to repeating, linear sampling.
   *
   * @param {object} options Object with the following properties:
   * @param {ModelComponents.TextureReader} options.textureReader The texture reader.
   * @param {boolean} [options.compressedTextureNoMipmap=false] True when the texture is compressed and does not have an embedded mipmap.
   *
   * @returns {Sampler} The sampler.
   * @private
   */
  static createSampler(options) {
    options = options ?? Frozen.EMPTY_OBJECT;
    const { textureReader, compressedTextureNoMipmap = false } = options;

    //>>includeStart('debug', pragmas.debug);
    Check.typeOf.object("options.textureReader", textureReader);
    //>>includeEnd('debug');

    let wrapS = textureReader.wrapS ?? TextureWrap.REPEAT;
    let wrapT = textureReader.wrapT ?? TextureWrap.REPEAT;
    let minFilter = textureReader.minFilter ?? TextureMinificationFilter.LINEAR;
    let magFilter =
      textureReader.magFilter ?? TextureMagnificationFilter.LINEAR;

    if (
      compressedTextureNoMipmap &&
      minFilter !== TextureMinificationFilter.LINEAR &&
      minFilter !== TextureMinificationFilter.NEAREST
    ) {
      if (
        minFilter === TextureMinificationFilter.NEAREST_MIPMAP_NEAREST ||
        minFilter === TextureMinificationFilter.NEAREST_MIPMAP_LINEAR
      ) {
        minFilter = TextureMinificationFilter.NEAREST;
      } else {
        minFilter = TextureMinificationFilter.LINEAR;
      }
    }

    if (!TextureWrap.validate(wrapS)) {
      wrapS = TextureWrap.REPEAT;
    }

    if (!TextureWrap.validate(wrapT)) {
      wrapT = TextureWrap.REPEAT;
    }

    if (!TextureMinificationFilter.validate(minFilter)) {
      minFilter = TextureMinificationFilter.LINEAR;
    }

    if (!TextureMagnificationFilter.validate(magFilter)) {
      magFilter = TextureMagnificationFilter.LINEAR;
    }

    return new Sampler({
      wrapS: wrapS,
      wrapT: wrapT,
      minificationFilter: minFilter,
      magnificationFilter: magFilter,
    });
  }
}

class CreateTextureJob {
  constructor() {
    this.textureReader = undefined;
    this.textureId = undefined;
    this.image = undefined;
    this.context = undefined;
    this.texture = undefined;
  }

  set(textureReader, textureId, image, mipLevels, context) {
    this.textureReader = textureReader;
    this.textureId = textureId;
    this.image = image;
    this.mipLevels = mipLevels;
    this.context = context;
  }

  execute() {
    this.texture = createTexture(
      this.textureReader,
      this.textureId,
      this.image,
      this.mipLevels,
      this.context,
    );
  }
}

function createTexture(textureReader, textureId, image, mipLevels, context) {
  // internalFormat is only defined for CompressedTextureBuffer
  const internalFormat = image.internalFormat;

  let compressedTextureNoMipmap = false;
  if (PixelFormat.isCompressedFormat(internalFormat) && !defined(mipLevels)) {
    compressedTextureNoMipmap = true;
  }

  const sampler = GltfTextureLoader.createSampler({
    textureReader: textureReader,
    compressedTextureNoMipmap: compressedTextureNoMipmap,
  });

  const minFilter = sampler.minificationFilter;
  const wrapS = sampler.wrapS;
  const wrapT = sampler.wrapT;

  const samplerRequiresMipmap =
    minFilter === TextureMinificationFilter.NEAREST_MIPMAP_NEAREST ||
    minFilter === TextureMinificationFilter.NEAREST_MIPMAP_LINEAR ||
    minFilter === TextureMinificationFilter.LINEAR_MIPMAP_NEAREST ||
    minFilter === TextureMinificationFilter.LINEAR_MIPMAP_LINEAR;

  // generateMipmap is disallowed for compressed textures. Compressed textures
  // can have mipmaps but they must come with the KTX2 instead of generated by
  // WebGL. Also note from the KHR_texture_basisu spec:
  //
  //   When a texture refers to a sampler with mipmap minification or when the
  //   sampler is undefined, the KTX2 image SHOULD contain a full mip pyramid.
  //
  const generateMipmap = !defined(internalFormat) && samplerRequiresMipmap;

  // WebGL 1 requires power-of-two texture dimensions for mipmapping and REPEAT/MIRRORED_REPEAT wrap modes.
  const requiresPowerOfTwo =
    generateMipmap ||
    wrapS === TextureWrap.REPEAT ||
    wrapS === TextureWrap.MIRRORED_REPEAT ||
    wrapT === TextureWrap.REPEAT ||
    wrapT === TextureWrap.MIRRORED_REPEAT;

  const nonPowerOfTwo =
    !CesiumMath.isPowerOfTwo(image.width) ||
    !CesiumMath.isPowerOfTwo(image.height);

  const requiresResize = requiresPowerOfTwo && nonPowerOfTwo;

  let texture;
  if (defined(internalFormat)) {
    if (
      !context.webgl2 &&
      PixelFormat.isCompressedFormat(internalFormat) &&
      nonPowerOfTwo &&
      requiresPowerOfTwo
    ) {
      console.warn(
        "Compressed texture uses REPEAT or MIRRORED_REPEAT texture wrap mode and dimensions are not powers of two. The texture may be rendered incorrectly.",
      );
    }

    texture = Texture.create({
      id: textureId,
      context: context,
      source: {
        arrayBufferView: image.bufferView, // Only defined for CompressedTextureBuffer
        mipLevels: mipLevels,
      },
      width: image.width,
      height: image.height,
      pixelFormat: image.internalFormat, // Only defined for CompressedTextureBuffer
      sampler: sampler,
    });
  } else {
    if (requiresResize) {
      image = resizeImageToNextPowerOfTwo(image);
    }
    texture = Texture.create({
      id: textureId,
      context: context,
      source: image,
      sampler: sampler,
      flipY: false,
      skipColorSpaceConversion: true,
    });
  }

  if (generateMipmap) {
    texture.generateMipmap();
  }

  return texture;
}

const scratchTextureJob = new CreateTextureJob();

async function loadImage(textureLoader) {
  try {
    const imageLoader = textureLoader._imageLoader;
    await imageLoader.load();

    if (textureLoader.isDestroyed()) {
      return;
    }

    const image = imageLoader.image;
    if (image instanceof Uint8Array) {
      // The bytes of a KTX2 file, which process() transcodes
      textureLoader._state = GpuResourceLoaderState.TRANSCODING;
      return;
    }

    textureLoader._image = image;
    textureLoader._state = GpuResourceLoaderState.UPLOADING;
  } catch (error) {
    if (textureLoader.isDestroyed()) {
      return;
    }

    textureLoader._error = error;
    textureLoader._state = GpuResourceLoaderState.FAILED;
  }
}

async function transcodeImage(textureLoader, context) {
  const imageLoader = textureLoader._imageLoader;
  const supportedTargetFormats = {
    s3tc: context.s3tc,
    pvrtc: context.pvrtc,
    astc: context.astc,
    etc: context.etc,
    etc1: context.etc1,
    bc7: context.bc7,
  };

  try {
    // The transcoder takes ownership of the bytes it's given, and other
    // texture loaders may use the same image loader, so transcode a copy
    const ktx2Buffer = new Uint8Array(imageLoader.image);
    let image = await KTX2Transcoder.transcode(
      ktx2Buffer,
      supportedTargetFormats,
    );

    if (textureLoader.isDestroyed()) {
      return;
    }

    // Images transcoded from KTX2 can contain multiple mip levels:
    // https://github.com/KhronosGroup/glTF/tree/master/extensions/2.0/Khronos/KHR_texture_basisu
    let mipLevels;
    if (Array.isArray(image)) {
      // highest detail mip should be level 0
      mipLevels = image.slice(1, image.length).map(function (mipLevel) {
        return mipLevel.bufferView;
      });
      image = image[0];
    }

    textureLoader._image = image;
    textureLoader._mipLevels = mipLevels;
    textureLoader._state = GpuResourceLoaderState.UPLOADING;
  } catch (error) {
    if (textureLoader.isDestroyed()) {
      return;
    }

    textureLoader._error = imageLoader.getError(
      imageLoader.errorMessage,
      error,
    );
    textureLoader._state = GpuResourceLoaderState.FAILED;

    // The KTX2 bytes can't be used, so release them
    textureLoader._resourceCache.unload(imageLoader);
    textureLoader._imageLoader = undefined;
  }
}

export default GltfTextureLoader;
