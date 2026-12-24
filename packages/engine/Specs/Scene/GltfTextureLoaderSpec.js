import { RuntimeError, clone } from "@cesium/core";
import {
  GltfImageLoader,
  GltfTextureLoader,
  GltfLoaderUtil,
  JobScheduler,
  KTX2Transcoder,
  Resource,
  ResourceCache,
  Texture,
  TextureMagnificationFilter,
  TextureMinificationFilter,
  TextureWrap,
} from "../../index.js";
import createScene from "../../../../Specs/createScene.js";
import loaderProcess from "../../../../Specs/loaderProcess.js";
import waitForLoaderProcess from "../../../../Specs/waitForLoaderProcess.js";

describe(
  "Scene/GltfTextureLoader",
  function () {
    const image = new Image();
    image.src =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";

    const imageNpot = new Image();
    imageNpot.src =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAACAQMAAACnuvRZAAAAA3NCSVQICAjb4U/gAAAABlBMVEUAAAD///+l2Z/dAAAAAnRSTlP/AOW3MEoAAAAJcEhZcwAACxIAAAsSAdLdfvwAAAAcdEVYdFNvZnR3YXJlAEFkb2JlIEZpcmV3b3JrcyBDUzQGstOgAAAAFnRFWHRDcmVhdGlvbiBUaW1lADAxLzA0LzE0Kb6O2wAAAAxJREFUCJljeMDwAAADhAHBgGgjpQAAAABJRU5ErkJggg==";

    const gltfUri = "https://example.com/model.glb";
    const gltfResource = new Resource({
      url: gltfUri,
    });

    const gltf = {
      images: [
        {
          uri: "image.png",
        },
      ],
      textures: [
        {
          source: 0,
        },
        {
          source: 0,
          sampler: 0,
        },
        {
          source: 0,
          sampler: 1,
        },
      ],
      materials: [
        {
          emissiveTexture: {
            index: 0,
          },
          occlusionTexture: {
            index: 1,
          },
          normalTexture: {
            index: 2,
          },
        },
      ],
      samplers: [
        {
          magFilter: 9728, // NEAREST
          minFilter: 9984, // NEAREST_MIPMAP_NEAREST
          wrapS: 10497, // REPEAT
          wrapT: 10497, // REPEAT
        },
        {
          magFilter: 9728, // NEAREST
          minFilter: 9728, // NEAREST
          wrapS: 33071, // CLAMP_TO_EDGE
          wrapT: 33071, // CLAMP_TO_EDGE
        },
      ],
    };

    const gltfKtx2BaseResource = new Resource({
      url: "./Data/Images/",
    });

    const gltfKtx2 = {
      images: [
        {
          uri: "image.png",
        },
        {
          uri: "Green4x4_ETC1S.ktx2",
        },
        {
          uri: "Green4x4Mipmap_ETC1S.ktx2",
        },
      ],
      textures: [
        {
          source: 0,
          sampler: 0,
          extensions: {
            KHR_texture_basisu: {
              source: 1,
            },
          },
        },
        {
          source: 0,
          sampler: 1,
          extensions: {
            KHR_texture_basisu: {
              source: 2,
            },
          },
        },
      ],
      materials: [
        {
          emissiveTexture: {
            index: 0,
          },
          occlusionTexture: {
            index: 1,
          },
        },
      ],
      samplers: [
        {
          magFilter: 9728, // NEAREST
          minFilter: 9728, // NEAREST
          wrapS: 10497, // REPEAT
          wrapT: 10497, // REPEAT
        },
        {
          magFilter: 9728, // NEAREST
          minFilter: 9984, // NEAREST_MIPMAP_NEAREST
          wrapS: 33071, // CLAMP_TO_EDGE
          wrapT: 33071, // CLAMP_TO_EDGE
        },
      ],
    };

    let scene;

    beforeAll(function () {
      scene = createScene();
    });

    afterAll(function () {
      scene.destroyForSpecs();
    });

    afterEach(function () {
      ResourceCache.clearForSpecs();
    });

    function createTextureReader(gltf, textureInfo) {
      return GltfLoaderUtil.createModelTextureReader({
        gltf: gltf,
        textureInfo: textureInfo,
      });
    }

    function getImageLoader(gltf, textureInfo, baseResource) {
      const imageId = GltfLoaderUtil.getImageIdFromTexture({
        gltf: gltf,
        textureId: textureInfo.index,
      });
      return ResourceCache.getImageLoader({
        gltf: gltf,
        imageId: imageId,
        gltfResource: gltfResource,
        baseResource: baseResource ?? gltfResource,
      });
    }

    function createTextureLoader(options) {
      const { gltf, textureInfo, baseResource, asynchronous } = options;
      const imageLoader = getImageLoader(gltf, textureInfo, baseResource);
      const textureLoader = new GltfTextureLoader({
        resourceCache: ResourceCache,
        imageLoader: imageLoader,
        textureReader: createTextureReader(gltf, textureInfo),
        asynchronous: asynchronous,
      });

      // The texture loader holds its own reference to the image loader
      ResourceCache.unload(imageLoader);
      return textureLoader;
    }

    it("throws if resourceCache is undefined", function () {
      const textureInfo = gltf.materials[0].emissiveTexture;
      expect(function () {
        return new GltfTextureLoader({
          resourceCache: undefined,
          imageLoader: getImageLoader(gltf, textureInfo),
          textureReader: createTextureReader(gltf, textureInfo),
        });
      }).toThrowDeveloperError();
    });

    it("throws if imageLoader is undefined", function () {
      const textureInfo = gltf.materials[0].emissiveTexture;
      expect(function () {
        return new GltfTextureLoader({
          resourceCache: ResourceCache,
          imageLoader: undefined,
          textureReader: createTextureReader(gltf, textureInfo),
        });
      }).toThrowDeveloperError();
    });

    it("throws if textureReader is undefined", function () {
      const textureInfo = gltf.materials[0].emissiveTexture;
      expect(function () {
        return new GltfTextureLoader({
          resourceCache: ResourceCache,
          imageLoader: getImageLoader(gltf, textureInfo),
          textureReader: undefined,
        });
      }).toThrowDeveloperError();
    });

    it("process throws if image fails to load", async function () {
      spyOn(Resource.prototype, "fetchImage").and.callFake(() =>
        Promise.reject(new Error("404 Not Found")),
      );

      const textureLoader = createTextureLoader({
        gltf: gltf,
        textureInfo: gltf.materials[0].emissiveTexture,
      });

      await expectAsync(
        waitForLoaderProcess(textureLoader, scene),
      ).toBeRejectedWithError(
        RuntimeError,
        "Failed to load texture\nFailed to load image: image.png\n404 Not Found",
      );
    });

    it("loads texture", async function () {
      spyOn(Resource.prototype, "fetchImage").and.returnValue(
        Promise.resolve(image),
      );

      // Simulate JobScheduler not being ready for a few frames
      const processCallsTotal = 3;
      let processCallsCount = 0;
      const jobScheduler = scene.frameState.jobScheduler;
      const originalJobSchedulerExecute = jobScheduler.execute;
      spyOn(JobScheduler.prototype, "execute").and.callFake(
        function (job, jobType) {
          if (processCallsCount++ >= processCallsTotal) {
            return originalJobSchedulerExecute.call(jobScheduler, job, jobType);
          }
          return false;
        },
      );

      const textureLoader = createTextureLoader({
        gltf: gltf,
        textureInfo: gltf.materials[0].emissiveTexture,
      });

      expect(() => loaderProcess(textureLoader, scene)).not.toThrowError();

      await waitForLoaderProcess(textureLoader, scene);

      expect(() => loaderProcess(textureLoader, scene)).not.toThrowError();
      expect(textureLoader.texture.width).toBe(1);
      expect(textureLoader.texture.height).toBe(1);
      expect(ResourceCache.statistics.texturesByteLength).toBe(
        textureLoader.texture.sizeInBytes,
      );
    });

    it("creates texture synchronously", async function () {
      spyOn(Resource.prototype, "fetchImage").and.returnValue(
        Promise.resolve(image),
      );

      const textureLoader = createTextureLoader({
        gltf: gltf,
        textureInfo: gltf.materials[0].emissiveTexture,
        asynchronous: false,
      });

      await waitForLoaderProcess(textureLoader, scene);

      expect(() => loaderProcess(textureLoader, scene)).not.toThrowError();
      expect(textureLoader.texture.width).toBe(1);
      expect(textureLoader.texture.height).toBe(1);
    });

    it("releases the image loader once the texture is created", async function () {
      spyOn(Resource.prototype, "fetchImage").and.returnValue(
        Promise.resolve(image),
      );

      const textureInfo = gltf.materials[0].emissiveTexture;
      const imageLoader = getImageLoader(gltf, textureInfo);
      const textureLoader = new GltfTextureLoader({
        resourceCache: ResourceCache,
        imageLoader: imageLoader,
        textureReader: createTextureReader(gltf, textureInfo),
      });
      const cacheEntry = ResourceCache.cacheEntries[imageLoader.cacheKey];
      expect(cacheEntry.referenceCount).toBe(2);

      await waitForLoaderProcess(textureLoader, scene);
      expect(cacheEntry.referenceCount).toBe(1);

      ResourceCache.unload(imageLoader);
      expect(imageLoader.isDestroyed()).toBe(true);
      expect(textureLoader.texture.isDestroyed()).toBe(false);
      textureLoader.destroy();
    });

    it("loads KTX2/Basis texture", async function () {
      if (!scene.context.supportsBasis) {
        return;
      }

      const gl = scene.context._gl;
      spyOn(gl, "compressedTexImage2D").and.callThrough();

      const textureLoader = createTextureLoader({
        gltf: gltfKtx2,
        textureInfo: gltf.materials[0].emissiveTexture,
        baseResource: gltfKtx2BaseResource,
      });

      await waitForLoaderProcess(textureLoader, scene);

      expect(textureLoader.texture.width).toBe(4);
      expect(textureLoader.texture.height).toBe(4);
      expect(gl.compressedTexImage2D.calls.count()).toEqual(1);
    });

    it("loads KTX2/Basis texture with mipmap", async function () {
      if (!scene.context.supportsBasis) {
        return;
      }

      const gl = scene.context._gl;
      spyOn(gl, "compressedTexImage2D").and.callThrough();

      const textureLoader = createTextureLoader({
        gltf: gltfKtx2,
        textureInfo: gltf.materials[0].occlusionTexture,
        baseResource: gltfKtx2BaseResource,
      });

      await waitForLoaderProcess(textureLoader, scene);

      expect(textureLoader.texture.width).toBe(4);
      expect(textureLoader.texture.height).toBe(4);
      expect(gl.compressedTexImage2D.calls.count()).toEqual(3);
    });

    it("loads KTX2/Basis texture with incompatible mipmap sampler", async function () {
      if (!scene.context.supportsBasis) {
        return;
      }

      spyOn(GltfTextureLoader, "createSampler").and.callThrough();

      const gltfKtx2MissingMipmap = clone(gltfKtx2, true);
      gltfKtx2MissingMipmap.samplers[0].minFilter =
        TextureMinificationFilter.NEAREST_MIPMAP_NEAREST;

      const textureLoader = createTextureLoader({
        gltf: gltfKtx2MissingMipmap,
        textureInfo: gltfKtx2MissingMipmap.materials[0].emissiveTexture,
        baseResource: gltfKtx2BaseResource,
        asynchronous: false,
      });

      await waitForLoaderProcess(textureLoader, scene);

      expect(GltfTextureLoader.createSampler).toHaveBeenCalledWith({
        textureReader: jasmine.any(Object),
        compressedTextureNoMipmap: true,
      });
      expect(textureLoader.texture.sampler.minificationFilter).toBe(
        TextureMinificationFilter.NEAREST,
      );
    });

    it("process throws and releases the image loader if KTX2 transcoding fails", async function () {
      spyOn(KTX2Transcoder, "transcode").and.callFake(() =>
        Promise.reject(new RuntimeError("Transcoding failed")),
      );

      const textureInfo = gltfKtx2.materials[0].emissiveTexture;
      const imageLoader = getImageLoader(
        gltfKtx2,
        textureInfo,
        gltfKtx2BaseResource,
      );
      const textureLoader = new GltfTextureLoader({
        resourceCache: ResourceCache,
        imageLoader: imageLoader,
        textureReader: createTextureReader(gltfKtx2, textureInfo),
      });
      const cacheEntry = ResourceCache.cacheEntries[imageLoader.cacheKey];
      expect(cacheEntry.referenceCount).toBe(2);

      await expectAsync(
        waitForLoaderProcess(textureLoader, scene),
      ).toBeRejectedWithError(
        RuntimeError,
        "Failed to load texture\nFailed to load image: Green4x4_ETC1S.ktx2\nTranscoding failed",
      );
      expect(cacheEntry.referenceCount).toBe(1);

      ResourceCache.unload(imageLoader);
      textureLoader.destroy();
    });

    it("generates mipmap if sampler requires it", async function () {
      spyOn(Resource.prototype, "fetchImage").and.returnValue(
        Promise.resolve(image),
      );

      const generateMipmap = spyOn(
        Texture.prototype,
        "generateMipmap",
      ).and.callThrough();

      const textureLoader = createTextureLoader({
        gltf: gltf,
        textureInfo: gltf.materials[0].occlusionTexture, // This texture has a sampler that require a mipmap
      });

      await waitForLoaderProcess(textureLoader, scene);

      expect(textureLoader.texture.width).toBe(1);
      expect(textureLoader.texture.height).toBe(1);
      expect(generateMipmap).toHaveBeenCalled();
    });

    it("generates power-of-two texture if sampler requires it", async function () {
      spyOn(Resource.prototype, "fetchImage").and.returnValue(
        Promise.resolve(imageNpot),
      );

      const textureLoader = createTextureLoader({
        gltf: gltf,
        textureInfo: gltf.materials[0].occlusionTexture, // This texture has a sampler that require power-of-two texture
      });

      await waitForLoaderProcess(textureLoader, scene);

      expect(textureLoader.texture.width).toBe(4);
      expect(textureLoader.texture.height).toBe(2);
    });

    it("does not generate power-of-two texture if sampler does not require it", async function () {
      spyOn(Resource.prototype, "fetchImage").and.returnValue(
        Promise.resolve(imageNpot),
      );

      const textureLoader = createTextureLoader({
        gltf: gltf,
        textureInfo: gltf.materials[0].normalTexture, // This texture has a sampler that does not require power-of-two texture
      });

      await waitForLoaderProcess(textureLoader, scene);

      expect(textureLoader.texture.width).toBe(3);
      expect(textureLoader.texture.height).toBe(2);
    });

    it("createSampler throws if textureReader is undefined", function () {
      expect(function () {
        GltfTextureLoader.createSampler({
          textureReader: undefined,
        });
      }).toThrowDeveloperError();
    });

    it("createSampler gets default sampler when texture does not have a sampler", function () {
      const sampler = GltfTextureLoader.createSampler({
        textureReader: GltfLoaderUtil.createModelTextureReader({
          gltf: {
            textures: [
              {
                source: 0,
              },
            ],
          },
          textureInfo: {
            index: 0,
          },
        }),
      });
      expect(sampler.wrapS).toBe(TextureWrap.REPEAT);
      expect(sampler.wrapT).toBe(TextureWrap.REPEAT);
      expect(sampler.minificationFilter).toBe(TextureMinificationFilter.LINEAR);
      expect(sampler.magnificationFilter).toBe(
        TextureMagnificationFilter.LINEAR,
      );
    });

    it("createSampler uses NEAREST when compressedTextureNoMipmap is true and the minFilter uses nearest mipmap filtering", function () {
      const sampler = GltfTextureLoader.createSampler({
        textureReader: GltfLoaderUtil.createModelTextureReader({
          gltf: {
            textures: [
              {
                source: 0,
                sampler: 0,
              },
            ],
            samplers: [
              {
                magFilter: 9729,
                minFilter: 9986,
                wrapS: 10497,
                wrapT: 10497,
              },
            ],
          },
          textureInfo: {
            index: 0,
          },
        }),
        compressedTextureNoMipmap: true,
      });
      expect(sampler.wrapS).toBe(TextureWrap.REPEAT);
      expect(sampler.wrapT).toBe(TextureWrap.REPEAT);
      expect(sampler.minificationFilter).toBe(
        TextureMinificationFilter.NEAREST,
      );
      expect(sampler.magnificationFilter).toBe(
        TextureMagnificationFilter.LINEAR,
      );
    });

    it("createSampler uses LINEAR when compressedTextureNoMipmap is true and the minFilter uses linear mipmap filtering", function () {
      const sampler = GltfTextureLoader.createSampler({
        textureReader: GltfLoaderUtil.createModelTextureReader({
          gltf: {
            textures: [
              {
                source: 0,
                sampler: 0,
              },
            ],
            samplers: [
              {
                magFilter: 9729,
                minFilter: 9987,
                wrapS: 10497,
                wrapT: 10497,
              },
            ],
          },
          textureInfo: {
            index: 0,
          },
        }),
        compressedTextureNoMipmap: true,
      });
      expect(sampler.wrapS).toBe(TextureWrap.REPEAT);
      expect(sampler.wrapT).toBe(TextureWrap.REPEAT);
      expect(sampler.minificationFilter).toBe(TextureMinificationFilter.LINEAR);
      expect(sampler.magnificationFilter).toBe(
        TextureMagnificationFilter.LINEAR,
      );
    });

    function createSampler(options) {
      const gltf = {
        textures: [
          {
            source: 0,
            sampler: 0,
          },
        ],
        samplers: [
          {
            minFilter: options.minFilter,
            magFilter: options.magFilter,
            wrapS: options.wrapS,
            wrapT: options.wrapT,
          },
        ],
      };

      const textureInfo = {
        index: 0,
      };

      if (options.useTextureTransform) {
        textureInfo.extensions = {
          KHR_texture_transform: {},
        };
      }

      return GltfTextureLoader.createSampler({
        textureReader: GltfLoaderUtil.createModelTextureReader({
          gltf: gltf,
          textureInfo: textureInfo,
        }),
      });
    }

    it("createSampler fills in undefined sampler properties", function () {
      const sampler = createSampler({
        wrapS: TextureWrap.CLAMP_TO_EDGE,
      });

      expect(sampler.wrapS).toBe(TextureWrap.CLAMP_TO_EDGE);
      expect(sampler.wrapT).toBe(TextureWrap.REPEAT);
      expect(sampler.minificationFilter).toBe(TextureMinificationFilter.LINEAR);
      expect(sampler.magnificationFilter).toBe(
        TextureMagnificationFilter.LINEAR,
      );
    });

    it("createSampler falls back to REPEAT for invalid wrap modes", function () {
      const sampler = createSampler({
        wrapS: -1,
        wrapT: -1,
      });

      expect(sampler.wrapS).toBe(TextureWrap.REPEAT);
      expect(sampler.wrapT).toBe(TextureWrap.REPEAT);
    });

    it("createSampler falls back to LINEAR for invalid minFilter", function () {
      const sampler = createSampler({
        minFilter: -1,
      });

      expect(sampler.minificationFilter).toBe(TextureMinificationFilter.LINEAR);
    });

    it("createSampler falls back to LINEAR for invalid magFilter", function () {
      const sampler = createSampler({
        magFilter: -1,
      });

      expect(sampler.magnificationFilter).toBe(
        TextureMagnificationFilter.LINEAR,
      );
    });

    it("destroys texture loader", async function () {
      spyOn(Resource.prototype, "fetchImage").and.returnValue(
        Promise.resolve(image),
      );

      const unloadImage = spyOn(
        GltfImageLoader.prototype,
        "unload",
      ).and.callThrough();

      const destroyTexture = spyOn(
        Texture.prototype,
        "destroy",
      ).and.callThrough();

      const textureLoader = createTextureLoader({
        gltf: gltf,
        textureInfo: gltf.materials[0].emissiveTexture,
      });

      expect(textureLoader.texture).not.toBeDefined();

      await waitForLoaderProcess(textureLoader, scene);
      expect(textureLoader.texture).toBeDefined();
      expect(textureLoader.isDestroyed()).toBe(false);

      textureLoader.destroy();

      expect(textureLoader.texture).not.toBeDefined();
      expect(textureLoader.isDestroyed()).toBe(true);
      expect(unloadImage).toHaveBeenCalled();
      expect(destroyTexture).toHaveBeenCalled();
    });

    async function resolveImageAfterDestroy(rejectPromise) {
      spyOn(Resource.prototype, "fetchImage").and.callFake(
        () =>
          new Promise(function (resolve, reject) {
            if (rejectPromise) {
              reject(new Error());
            } else {
              resolve(image);
            }
          }),
      );

      const textureInfo = gltf.materials[0].emissiveTexture;
      const imageLoader = getImageLoader(gltf, textureInfo);
      const textureLoader = new GltfTextureLoader({
        resourceCache: ResourceCache,
        imageLoader: imageLoader,
        textureReader: createTextureReader(gltf, textureInfo),
      });

      expect(textureLoader.texture).not.toBeDefined();

      textureLoader.destroy();
      await imageLoader.load().catch(function () {});

      expect(textureLoader.texture).not.toBeDefined();
      expect(textureLoader.isDestroyed()).toBe(true);
    }

    it("handles resolving image after destroy", function () {
      return resolveImageAfterDestroy(false);
    });

    it("handles rejecting image after destroy", function () {
      return resolveImageAfterDestroy(true);
    });
  },
  "WebGL",
);
