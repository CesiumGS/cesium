import { RuntimeError } from "@cesium/core";
import {
  BufferLoader,
  GltfBufferViewLoader,
  Resource,
  ResourceCache,
} from "../../index.js";

describe("Scene/GltfBufferViewLoader", function () {
  const gltfEmbedded = {
    buffers: [
      {
        byteLength: 8,
      },
    ],
    bufferViews: [
      {
        buffer: 0,
        byteOffset: 2,
        byteLength: 3,
      },
    ],
  };

  const gltfExternal = {
    buffers: [
      {
        uri: "external.bin",
        byteLength: 8,
      },
    ],
    bufferViews: [
      {
        buffer: 0,
        byteOffset: 2,
        byteLength: 3,
      },
    ],
  };

  const meshoptExtGltfEmbedded = {
    buffers: [{ byteLength: 29 }, { byteLength: 360 }],
    bufferViews: [
      {
        buffer: 1,
        byteOffset: 96,
        byteLength: 192,
        byteStride: 8,
        target: 34962,
        extensions: {
          EXT_meshopt_compression: {
            buffer: 0,
            byteOffset: 0,
            byteLength: 124,
            byteStride: 8,
            mode: "ATTRIBUTES",
            count: 24,
          },
        },
      },
      {
        buffer: 1,
        byteOffset: 288,
        byteLength: 72,
        target: 34963,
        extensions: {
          EXT_meshopt_compression: {
            buffer: 0,
            byteOffset: 0,
            byteLength: 29,
            byteStride: 2,
            mode: "TRIANGLES",
            count: 36,
          },
        },
      },
    ],
  };

  const meshoptKhrGltfEmbedded = {
    buffers: [{ byteLength: 29 }, { byteLength: 360 }],
    bufferViews: [
      {
        buffer: 1,
        byteOffset: 96,
        byteLength: 192,
        byteStride: 8,
        target: 34962,
        extensions: {
          KHR_meshopt_compression: {
            buffer: 0,
            byteOffset: 0,
            byteLength: 124,
            byteStride: 8,
            mode: "ATTRIBUTES",
            count: 24,
          },
        },
      },
      {
        buffer: 1,
        byteOffset: 288,
        byteLength: 72,
        target: 34963,
        extensions: {
          KHR_meshopt_compression: {
            buffer: 0,
            byteOffset: 0,
            byteLength: 29,
            byteStride: 2,
            mode: "TRIANGLES",
            count: 36,
          },
        },
      },
    ],
  };

  const meshoptKhrColorGltfEmbedded = {
    buffers: [{ byteLength: 74 }, { byteLength: 96 }],
    bufferViews: [
      {
        buffer: 1,
        byteOffset: 0,
        byteLength: 96,
        byteStride: 4,
        target: 34962,
        extensions: {
          KHR_meshopt_compression: {
            buffer: 0,
            byteOffset: 0,
            byteLength: 74,
            byteStride: 4,
            count: 24,
            mode: "ATTRIBUTES",
            filter: "COLOR",
          },
        },
      },
    ],
  };

  function getBase64FromTypedArray(typedArray) {
    return btoa(String.fromCharCode.apply(null, typedArray));
  }

  function getTypedArrayFromBase64(base64) {
    return Uint8Array.from(atob(base64), function (c) {
      return c.charCodeAt(0);
    });
  }

  const fallbackPositionBufferBase64 =
    "AAD/P/8/AAD/P/8//z8AAAAA/z8AAAAA/z//PwAAAAD/P/8//z8AAAAA/z//PwAA/z8AAP8/AAAAAAAA/z8AAP8//z8AAAAA/z//P/8/AAD/PwAAAAAAAP8/AAD/PwAAAAD/PwAAAAD/P/8/AAAAAAAAAAAAAAAA/z8AAAAAAAAAAP8//z8AAAAA/z8AAAAAAAAAAP8/AAAAAAAAAAAAAAAAAAD/PwAAAAAAAAAAAAD/PwAA/z8AAP8/AAAAAAAA";
  const meshoptPositionBufferBase64 =
    "oAUZJkCZgAQAAAU/P8D/fn1+fX59fn1+fX7ADAAAfX4FAAhISEgAAAAFAAzMzH1+fX59zAAAAH59BQhAmYBmZgAABQzA/8B9fn1+fX59//8AAH59fn1+fX59AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP8//z8AAA==";
  const meshoptPositionTypedArray = getTypedArrayFromBase64(
    meshoptPositionBufferBase64,
  );
  const fallbackColorBufferBase64 =
    "/oGA//6BgP/+gYD//oGA//////////////////////+A/oD/gP6A/4D+gP+A/oD//////////////////////4GA//+BgP//gYD//4GA////////////////////////";
  const meshoptColorBufferBase64 =
    "oAUAwMDAvn+AwMAAAL2+BQDAAAB9wMAAAH1+BQDAwMA+fn3AwAAAP0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAKA/4f8=";
  const meshoptColorTypedArray = getTypedArrayFromBase64(
    meshoptColorBufferBase64,
  );

  const bufferTypedArray = new Uint8Array([1, 3, 7, 15, 31, 63, 127, 255]);
  const bufferArrayBuffer = bufferTypedArray.buffer;

  const gltfUri = "https://example.com/model.glb";
  const gltfResource = new Resource({
    url: gltfUri,
  });

  afterEach(function () {
    ResourceCache.clearForSpecs();
  });

  it("throws if resourceCache is undefined", function () {
    expect(function () {
      return new GltfBufferViewLoader({
        resourceCache: undefined,
        gltf: gltfExternal,
        bufferViewId: 0,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      });
    }).toThrowDeveloperError();
  });

  it("throws if gltf is undefined", function () {
    expect(function () {
      return new GltfBufferViewLoader({
        resourceCache: ResourceCache,
        gltf: undefined,
        bufferViewId: 0,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      });
    }).toThrowDeveloperError();
  });

  it("throws if bufferViewId is undefined", function () {
    expect(function () {
      return new GltfBufferViewLoader({
        resourceCache: ResourceCache,
        gltf: gltfExternal,
        bufferViewId: undefined,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      });
    }).toThrowDeveloperError();
  });

  it("throws if gltfResource is undefined", function () {
    expect(function () {
      return new GltfBufferViewLoader({
        resourceCache: ResourceCache,
        gltf: gltfExternal,
        bufferViewId: 0,
        gltfResource: undefined,
        baseResource: gltfResource,
      });
    }).toThrowDeveloperError();
  });

  it("throws if baseResource is undefined", function () {
    expect(function () {
      return new GltfBufferViewLoader({
        resourceCache: ResourceCache,
        gltf: gltfExternal,
        bufferViewId: 0,
        gltfResource: gltfResource,
        baseResource: undefined,
      });
    }).toThrowDeveloperError();
  });

  it("load throws if buffer fails to load", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.callFake(() =>
      Promise.reject(new Error("404 Not Found")),
    );

    const bufferViewLoader = new GltfBufferViewLoader({
      resourceCache: ResourceCache,
      gltf: gltfExternal,
      bufferViewId: 0,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });

    await expectAsync(bufferViewLoader.load()).toBeRejectedWithError(
      RuntimeError,
      "Failed to load buffer view\nFailed to load external buffer: https://example.com/external.bin\n404 Not Found",
    );
  });

  it("loads buffer view for embedded buffer", async function () {
    const bufferLoader = ResourceCache.getEmbeddedBufferLoader({
      parentResource: gltfResource,
      bufferId: 0,
      typedArray: bufferTypedArray,
    });

    await bufferLoader.load();

    const bufferViewLoader = new GltfBufferViewLoader({
      resourceCache: ResourceCache,
      gltf: gltfEmbedded,
      bufferViewId: 0,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });

    await bufferViewLoader.load();

    expect(bufferViewLoader.typedArray).toEqual(new Uint8Array([7, 15, 31]));
  });

  it("loads a buffer view of a GLB's binary chunk after the glTF JSON loader is released", async function () {
    const glb = await Resource.fetchArrayBuffer(
      "./Data/Models/glTF-2.0/BoxTextured/glTF-Binary/BoxTextured.glb",
    );
    const glbResource = new Resource({
      url: "https://example.com/model.glb",
    });
    const gltfJsonLoader = ResourceCache.getGltfJsonLoader({
      gltfResource: glbResource,
      baseResource: glbResource,
      typedArray: new Uint8Array(glb),
    });
    await gltfJsonLoader.load();
    const gltf = gltfJsonLoader.gltf;

    const bufferViewLoader = ResourceCache.getBufferViewLoader({
      gltf: gltf,
      bufferViewId: 0,
      gltfResource: glbResource,
      baseResource: glbResource,
    });

    ResourceCache.unload(gltfJsonLoader);
    expect(gltfJsonLoader.isDestroyed()).toBe(true);

    await bufferViewLoader.load();
    expect(bufferViewLoader.typedArray.byteLength).toBe(
      gltf.bufferViews[0].byteLength,
    );
    ResourceCache.unload(bufferViewLoader);
  });

  it("loads buffer view for external buffer", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(bufferArrayBuffer),
    );

    const bufferViewLoader = new GltfBufferViewLoader({
      resourceCache: ResourceCache,
      gltf: gltfExternal,
      bufferViewId: 0,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });

    await bufferViewLoader.load();

    expect(bufferViewLoader.typedArray).toEqual(new Uint8Array([7, 15, 31]));
  });

  it("destroys buffer view", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(bufferArrayBuffer),
    );

    const unloadBuffer = spyOn(
      BufferLoader.prototype,
      "unload",
    ).and.callThrough();

    const bufferViewLoader = new GltfBufferViewLoader({
      resourceCache: ResourceCache,
      gltf: gltfExternal,
      bufferViewId: 0,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });

    expect(bufferViewLoader.typedArray).not.toBeDefined();

    await bufferViewLoader.load();

    expect(bufferViewLoader.typedArray).toEqual(new Uint8Array([7, 15, 31]));
    expect(bufferViewLoader.isDestroyed()).toBe(false);

    bufferViewLoader.destroy();

    expect(bufferViewLoader.typedArray).not.toBeDefined();
    expect(bufferViewLoader.isDestroyed()).toBe(true);
    expect(unloadBuffer).toHaveBeenCalled();
  });

  it("decodes positions with EXT_meshopt_compression", async function () {
    const bufferLoader = ResourceCache.getEmbeddedBufferLoader({
      parentResource: gltfResource,
      bufferId: 0,
      typedArray: meshoptPositionTypedArray,
    });

    await bufferLoader.load();

    const bufferViewLoader = new GltfBufferViewLoader({
      resourceCache: ResourceCache,
      gltf: meshoptExtGltfEmbedded,
      bufferViewId: 0,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });

    await bufferViewLoader.load();

    const decodedPositionBase64 = getBase64FromTypedArray(
      bufferViewLoader.typedArray,
    );
    expect(decodedPositionBase64).toEqual(fallbackPositionBufferBase64);
  });

  it("decodes positions with KHR_meshopt_compression", async function () {
    const bufferLoader = ResourceCache.getEmbeddedBufferLoader({
      parentResource: gltfResource,
      bufferId: 0,
      typedArray: meshoptPositionTypedArray,
    });

    await bufferLoader.load();

    const bufferViewLoader = new GltfBufferViewLoader({
      resourceCache: ResourceCache,
      gltf: meshoptKhrGltfEmbedded,
      bufferViewId: 0,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });

    await bufferViewLoader.load();

    const decodedPositionBase64 = getBase64FromTypedArray(
      bufferViewLoader.typedArray,
    );
    expect(decodedPositionBase64).toEqual(fallbackPositionBufferBase64);
  });

  it("decodes colors with KHR_meshopt_compression and COLOR filter", async function () {
    const bufferLoader = ResourceCache.getEmbeddedBufferLoader({
      parentResource: gltfResource,
      bufferId: 0,
      typedArray: meshoptColorTypedArray,
    });
    await bufferLoader.load();

    const bufferViewLoader = new GltfBufferViewLoader({
      resourceCache: ResourceCache,
      gltf: meshoptKhrColorGltfEmbedded,
      bufferViewId: 0,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });
    await bufferViewLoader.load();

    const decodedColorBase64 = getBase64FromTypedArray(
      bufferViewLoader.typedArray,
    );
    expect(decodedColorBase64).toEqual(fallbackColorBufferBase64);
  });

  it("handles asynchronous load after destroy", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(bufferArrayBuffer),
    );

    const bufferViewLoader = new GltfBufferViewLoader({
      resourceCache: ResourceCache,
      gltf: gltfExternal,
      bufferViewId: 0,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });

    expect(bufferViewLoader.typedArray).not.toBeDefined();

    const loadPromise = bufferViewLoader.load();
    bufferViewLoader.destroy();

    await expectAsync(loadPromise).toBeResolved();
    expect(bufferViewLoader.typedArray).not.toBeDefined();
    expect(bufferViewLoader.isDestroyed()).toBe(true);
  });

  it("handles asynchronous error after destroy", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.callFake(() =>
      Promise.reject(new Error()),
    );

    const bufferViewLoader = new GltfBufferViewLoader({
      resourceCache: ResourceCache,
      gltf: gltfExternal,
      bufferViewId: 0,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });

    expect(bufferViewLoader.typedArray).not.toBeDefined();

    const loadPromise = bufferViewLoader.load();
    bufferViewLoader.destroy();

    await expectAsync(loadPromise).toBeResolved();
    expect(bufferViewLoader.typedArray).not.toBeDefined();
    expect(bufferViewLoader.isDestroyed()).toBe(true);
  });
});
