import { Matrix3, PixelDatatype, PixelFormat } from "@cesium/core";
import {
  GltfLoaderUtil,
  Texture,
  TextureWrap,
  TextureMagnificationFilter,
  TextureMinificationFilter,
} from "../../index.js";
import createContext from "../../../../Specs/createContext.js";

describe(
  "Scene/GltfLoaderUtil",
  function () {
    const gltfWithTextures = {
      images: [
        {
          uri: "image.png",
        },
        {
          mimeType: "image/jpeg",
          bufferView: 0,
        },
        {
          uri: "image.webp",
        },
        {
          uri: "image.ktx2",
        },
      ],
      textures: [
        {
          source: 0,
        },
        {
          source: 0,
          extensions: {
            EXT_texture_webp: {
              source: 2,
            },
          },
        },
        {
          source: 0,
          extensions: {
            KHR_texture_basisu: {
              source: 3,
            },
          },
        },
        {
          source: 0,
          extensions: {
            KHR_texture_basisu: {
              source: 3,
            },
            EXT_texture_webp: {
              source: 2,
            },
          },
        },
      ],
    };

    it("getImageIdFromTexture throws if gltf is undefined", function () {
      expect(function () {
        GltfLoaderUtil.getImageIdFromTexture({
          gltf: undefined,
          textureId: 0,
        });
      }).toThrowDeveloperError();
    });

    it("getImageIdFromTexture throws if textureId is undefined", function () {
      expect(function () {
        GltfLoaderUtil.getImageIdFromTexture({
          gltf: gltfWithTextures,
          textureId: undefined,
        });
      }).toThrowDeveloperError();
    });

    it("getImageIdFromTexture gets image id", function () {
      const imageId = GltfLoaderUtil.getImageIdFromTexture({
        gltf: gltfWithTextures,
        textureId: 0,
      });
      expect(imageId).toBe(0);
    });

    it("getImageIdFromTexture gets WebP image when the texture has the EXT_texture_webp extension", function () {
      const imageId = GltfLoaderUtil.getImageIdFromTexture({
        gltf: gltfWithTextures,
        textureId: 1,
      });
      expect(imageId).toBe(2);
    });

    it("getImageIdFromTexture gets KTX2 image when the texture has the KHR_texture_basisu extension", function () {
      const imageId = GltfLoaderUtil.getImageIdFromTexture({
        gltf: gltfWithTextures,
        textureId: 2,
      });
      expect(imageId).toBe(3);
    });

    it("getImageIdFromTexture prefers the WebP image when the texture has both extensions", function () {
      const imageId = GltfLoaderUtil.getImageIdFromTexture({
        gltf: gltfWithTextures,
        textureId: 3,
      });
      expect(imageId).toBe(2);
    });

    it("createModelTextureReader creates texture with default values", function () {
      const textureInfo = {
        index: 0,
      };

      const modelTexture = GltfLoaderUtil.createModelTextureReader({
        textureInfo: textureInfo,
      });

      expect(modelTexture.texture).toBeUndefined();
      expect(modelTexture.texCoord).toBe(0);
      expect(modelTexture.transform).toBeUndefined();
      expect(modelTexture.channels).toBeUndefined();
    });

    it("createModelTextureReader takes sampler values from the glTF", function () {
      const gltf = {
        textures: [
          {
            source: 0,
            sampler: 0,
          },
        ],
        samplers: [
          {
            magFilter: TextureMagnificationFilter.NEAREST,
            minFilter: TextureMinificationFilter.LINEAR_MIPMAP_LINEAR,
            wrapS: TextureWrap.CLAMP_TO_EDGE,
          },
        ],
      };

      const modelTexture = GltfLoaderUtil.createModelTextureReader({
        gltf: gltf,
        textureInfo: {
          index: 0,
        },
      });

      expect(modelTexture.wrapS).toBe(TextureWrap.CLAMP_TO_EDGE);
      expect(modelTexture.wrapT).toBeUndefined();
      expect(modelTexture.minFilter).toBe(
        TextureMinificationFilter.LINEAR_MIPMAP_LINEAR,
      );
      expect(modelTexture.magFilter).toBe(TextureMagnificationFilter.NEAREST);
    });

    it("createModelTextureReader leaves sampler values undefined when the texture has no sampler", function () {
      const modelTexture = GltfLoaderUtil.createModelTextureReader({
        gltf: gltfWithTextures,
        textureInfo: {
          index: 0,
        },
      });

      expect(modelTexture.wrapS).toBeUndefined();
      expect(modelTexture.wrapT).toBeUndefined();
      expect(modelTexture.minFilter).toBeUndefined();
      expect(modelTexture.magFilter).toBeUndefined();
    });

    it("createModelTextureReader creates texture with KHR_texture_transform extension", function () {
      const textureInfo = {
        index: 0,
        texCoord: 0,
        extensions: {
          KHR_texture_transform: {
            offset: [0.5, 0.5],
            scale: [0.1, 0.2],
            texCoord: 1,
          },
        },
      };

      // prettier-ignore
      const expectedTransform = new Matrix3(
        0.1, 0.0, 0.5,
        0.0, 0.2, 0.5,
        0.0, 0.0, 1.0
      );

      const modelTexture = GltfLoaderUtil.createModelTextureReader({
        textureInfo: textureInfo,
      });

      expect(modelTexture.texCoord).toBe(1);
      expect(modelTexture.transform).toEqual(expectedTransform);
    });

    it("createModelTextureReader handles KHR_texture_transform rotation correctly", function () {
      const angle = Math.PI / 2.0;
      const textureInfo = {
        index: 0,
        texCoord: 0,
        extensions: {
          KHR_texture_transform: {
            rotation: angle,
            texCoord: 1,
          },
        },
      };

      // glTF requires texture coordinates to start in the top left corner.
      // This reverses the orientation of the uv coordinate space, so the angle
      // must be reversed.
      // prettier-ignore
      const expectedTransform = new Matrix3(
        Math.cos(-angle), -Math.sin(-angle), 0.0,
        Math.sin(-angle), Math.cos(-angle), 0.0,
        0.0, 0.0, 1.0
      );

      const modelTexture = GltfLoaderUtil.createModelTextureReader({
        textureInfo: textureInfo,
      });

      expect(modelTexture.texCoord).toBe(1);
      expect(modelTexture.transform).toEqual(expectedTransform);
    });

    it("createModelTextureReader creates texture", function () {
      const context = createContext();

      const texture = new Texture({
        context: context,
        pixelFormat: PixelFormat.RGBA,
        pixelDatatype: PixelDatatype.UNSIGNED_BYTE,
        source: {
          arrayBufferView: new Uint8Array([1, 2, 3, 4]),
          width: 1,
          height: 1,
        },
      });

      const textureInfo = {
        index: 0,
        texCoord: 1,
      };

      const modelTexture = GltfLoaderUtil.createModelTextureReader({
        textureInfo: textureInfo,
        channels: "r",
        texture: texture,
      });

      expect(modelTexture.texture).toBe(texture);
      expect(modelTexture.texCoord).toBe(1);
      expect(modelTexture.transform).toBeUndefined();
      expect(modelTexture.channels).toBe("r");

      texture.destroy();
      context.destroyForSpecs();
    });

    it("createModelTextureReader throws if textureInfo is undefined", function () {
      expect(function () {
        GltfLoaderUtil.createModelTextureReader();
      }).toThrowDeveloperError();
    });
  },
  "WebGL",
);
