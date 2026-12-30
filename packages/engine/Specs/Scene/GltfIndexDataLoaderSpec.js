import { ComponentDatatype, RuntimeError, clone } from "@cesium/core";
import {
  DracoLoader,
  GltfBufferViewLoader,
  GltfDracoLoader,
  GltfIndexDataLoader,
  Resource,
  ResourceCache,
} from "../../index.js";
import concatTypedArrays from "../../../../Specs/concatTypedArrays.js";

describe("Scene/GltfIndexDataLoader", function () {
  const dracoBufferTypedArray = new Uint8Array([1, 3, 7, 15, 31, 63, 127, 255]);
  const dracoArrayBuffer = dracoBufferTypedArray.buffer;

  const decodedPositions = new Uint16Array([0, 0, 0, 65535, 65535, 65535, 0, 65535, 0]); // prettier-ignore
  const decodedNormals = new Uint8Array([0, 255, 128, 128, 255, 0]);
  const decodedIndices = new Uint16Array([0, 1, 2]);

  const positions = new Float32Array([-1.0, -1.0, -1.0, 1.0, 1.0, 1.0, 0.0, 1.0, 0.0]); // prettier-ignore
  const normals = new Float32Array([-1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0]); // prettier-ignore
  const indicesUint32 = new Uint32Array([0, 1, 2]);
  const indicesUint16 = new Uint16Array([0, 1, 2]);
  const indicesUint8 = new Uint8Array([0, 1, 2]);

  const bufferViewTypedArray = concatTypedArrays([
    positions,
    normals,
    indicesUint32,
    indicesUint16,
    indicesUint8,
  ]);
  const arrayBuffer = bufferViewTypedArray.buffer;

  const gltfUri = "https://example.com/model.glb";
  const gltfResource = new Resource({
    url: gltfUri,
  });

  const decodeDracoResults = {
    indexArray: {
      typedArray: decodedIndices,
      numberOfIndices: decodedIndices.length,
    },
    attributeData: {
      POSITION: {
        array: decodedPositions,
        data: {
          byteOffset: 0,
          byteStride: 6,
          componentDatatype: ComponentDatatype.UNSIGNED_SHORT,
          componentsPerAttribute: 3,
          normalized: false,
          quantization: {
            octEncoded: false,
            quantizationBits: 14,
            minValues: [-1.0, -1.0, -1.0],
            range: 2.0,
          },
        },
      },
      NORMAL: {
        array: decodedNormals,
        data: {
          byteOffset: 0,
          byteStride: 2,
          componentDatatype: ComponentDatatype.UNSIGNED_BYTE,
          componentsPerAttribute: 2,
          normalized: false,
          quantization: {
            octEncoded: true,
            quantizationBits: 10,
          },
        },
      },
    },
  };

  const gltfDraco = {
    buffers: [
      {
        uri: "external.bin",
        byteLength: 8,
      },
    ],
    bufferViews: [
      {
        buffer: 0,
        byteOffset: 4,
        byteLength: 4,
      },
    ],
    accessors: [
      {
        componentType: 5126,
        count: 3,
        max: [-1.0, -1.0, -1.0],
        min: [1.0, 1.0, 1.0],
        type: "VEC3",
      },
      {
        componentType: 5126,
        count: 3,
        type: "VEC3",
      },
      {
        componentType: 5123,
        count: 3,
        type: "SCALAR",
      },
    ],
    meshes: [
      {
        primitives: [
          {
            attributes: {
              POSITION: 0,
              NORMAL: 1,
            },
            indices: 2,
            extensions: {
              KHR_draco_mesh_compression: {
                bufferView: 0,
                attributes: {
                  POSITION: 0,
                  NORMAL: 1,
                },
              },
            },
          },
        ],
      },
    ],
  };

  const primitive = gltfDraco.meshes[0].primitives[0];
  const dracoExtension = primitive.extensions.KHR_draco_mesh_compression;

  const gltfUncompressed = {
    buffers: [
      {
        uri: "external.bin",
        byteLength: 78,
      },
    ],
    bufferViews: [
      {
        buffer: 0,
        byteOffset: 0,
        byteLength: 36,
      },
      {
        buffer: 0,
        byteOffset: 36,
        byteLength: 36,
      },
      {
        buffer: 0,
        byteOffset: 72,
        byteLength: 12,
      },
      {
        buffer: 0,
        byteOffset: 84,
        byteLength: 6,
      },
      {
        buffer: 0,
        byteOffset: 90,
        byteLength: 3,
      },
    ],
    accessors: [
      {
        componentType: 5126,
        count: 3,
        max: [-1.0, -1.0, -1.0],
        min: [1.0, 1.0, 1.0],
        type: "VEC3",
        bufferView: 0,
        byteOffset: 0,
      },
      {
        componentType: 5126,
        count: 3,
        type: "VEC3",
        bufferView: 1,
        byteOffset: 0,
      },
      {
        componentType: 5125, // UNSIGNED_INT
        count: 3,
        type: "SCALAR",
        bufferView: 2,
        byteOffset: 0,
      },
      {
        componentType: 5123, // UNSIGNED_SHORT
        count: 3,
        type: "SCALAR",
        bufferView: 3,
        byteOffset: 0,
      },
      {
        componentType: 5121, // UNSIGNED_BYTE
        count: 3,
        type: "SCALAR",
        bufferView: 4,
        byteOffset: 0,
      },
    ],
    meshes: [
      {
        primitives: [
          {
            attributes: {
              POSITION: 0,
              NORMAL: 1,
            },
            indices: 2,
          },
          {
            attributes: {
              POSITION: 0,
              NORMAL: 1,
            },
            indices: 3,
          },
          {
            attributes: {
              POSITION: 0,
              NORMAL: 1,
            },
            indices: 4,
          },
        ],
      },
    ],
  };

  afterEach(function () {
    ResourceCache.clearForSpecs();
  });

  it("throws if resourceCache is undefined", function () {
    expect(function () {
      return new GltfIndexDataLoader({
        resourceCache: undefined,
        gltf: gltfUncompressed,
        accessorId: 3,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      });
    }).toThrowDeveloperError();
  });

  it("throws if gltf is undefined", function () {
    expect(function () {
      return new GltfIndexDataLoader({
        resourceCache: ResourceCache,
        gltf: undefined,
        accessorId: 3,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      });
    }).toThrowDeveloperError();
  });

  it("throws if accessorId is undefined", function () {
    expect(function () {
      return new GltfIndexDataLoader({
        resourceCache: ResourceCache,
        gltf: gltfUncompressed,
        accessorId: undefined,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      });
    }).toThrowDeveloperError();
  });

  it("throws if gltfResource is undefined", function () {
    expect(function () {
      return new GltfIndexDataLoader({
        resourceCache: ResourceCache,
        gltf: gltfUncompressed,
        accessorId: 3,
        gltfResource: undefined,
        baseResource: gltfResource,
      });
    }).toThrowDeveloperError();
  });

  it("throws if baseResource is undefined", function () {
    expect(function () {
      return new GltfIndexDataLoader({
        resourceCache: ResourceCache,
        gltf: gltfUncompressed,
        accessorId: 3,
        gltfResource: gltfResource,
        baseResource: undefined,
      });
    }).toThrowDeveloperError();
  });

  it("load throws if buffer view fails to load", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.callFake(() =>
      Promise.reject(new Error("404 Not Found")),
    );

    const indexDataLoader = new GltfIndexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfUncompressed,
      accessorId: 3,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });

    await expectAsync(indexDataLoader.load()).toBeRejectedWithError(
      RuntimeError,
      "Failed to load index data\nFailed to load buffer view\nFailed to load external buffer: https://example.com/external.bin\n404 Not Found",
    );
  });

  it("load throws if draco fails to load", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(dracoArrayBuffer),
    );

    spyOn(DracoLoader, "decodeBufferView").and.callFake(function () {
      const error = new Error("Draco decode failed");
      return Promise.reject(error);
    });

    const indexDataLoader = new GltfIndexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfDraco,
      accessorId: 2,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      primitive: primitive,
      draco: dracoExtension,
    });

    await expectAsync(indexDataLoader.load()).toBeRejectedWithError(
      RuntimeError,
      "Failed to load index data\nFailed to load Draco\nDraco decode failed",
    );
  });

  async function loadIndices(accessorId, expectedIndices) {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(arrayBuffer),
    );

    const indexDataLoader = new GltfIndexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfUncompressed,
      accessorId: accessorId,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });

    await indexDataLoader.load();

    expect(indexDataLoader.typedArray).toEqual(expectedIndices);
    expect(indexDataLoader.indexDatatype).toBe(
      ComponentDatatype.fromTypedArray(expectedIndices),
    );
  }

  it("loads uint32 indices", function () {
    return loadIndices(2, indicesUint32);
  });

  it("loads uint16 indices", function () {
    return loadIndices(3, indicesUint16);
  });

  it("loads uint8 indices", function () {
    return loadIndices(4, indicesUint8);
  });

  it("loads from draco", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(arrayBuffer),
    );

    spyOn(DracoLoader, "decodeBufferView").and.returnValue(
      Promise.resolve(decodeDracoResults),
    );

    const indexDataLoader = new GltfIndexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfDraco,
      accessorId: 2,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      primitive: primitive,
      draco: dracoExtension,
    });

    await indexDataLoader.load();

    expect(indexDataLoader.typedArray).toBe(decodedIndices);
  });

  it("gets a copy of the indices from a buffer view", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(arrayBuffer),
    );

    const indexDataLoader = new GltfIndexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfUncompressed,
      accessorId: 3,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });

    await indexDataLoader.load();

    const packedIndices = indexDataLoader.getPackedTypedArray();
    expect(packedIndices).toEqual(indicesUint16);
    // Only the indices are copied, not the whole glTF buffer
    expect(packedIndices.buffer).not.toBe(arrayBuffer);
    expect(packedIndices.buffer.byteLength).toBe(indicesUint16.byteLength);
  });

  it("gets a copy of the indices from draco", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(arrayBuffer),
    );

    spyOn(DracoLoader, "decodeBufferView").and.returnValue(
      Promise.resolve(decodeDracoResults),
    );

    const indexDataLoader = new GltfIndexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfDraco,
      accessorId: 2,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      primitive: primitive,
      draco: dracoExtension,
    });

    await indexDataLoader.load();

    const packedIndices = indexDataLoader.getPackedTypedArray();
    expect(packedIndices).toEqual(decodedIndices);
    expect(packedIndices.buffer).not.toBe(decodedIndices.buffer);
  });

  it("uses the decoded data's type instead of the accessor component type", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(arrayBuffer),
    );

    spyOn(DracoLoader, "decodeBufferView").and.returnValue(
      Promise.resolve(decodeDracoResults),
    );

    const clonedGltf = clone(gltfDraco, true);
    clonedGltf.accessors[2].componentType = 5125;

    const indexDataLoader = new GltfIndexDataLoader({
      resourceCache: ResourceCache,
      gltf: clonedGltf,
      accessorId: 2,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      primitive: primitive,
      draco: dracoExtension,
    });

    await indexDataLoader.load();

    expect(indexDataLoader.indexDatatype).toBe(5123);
  });

  it("destroys index data loaded from buffer view", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(arrayBuffer),
    );

    const unloadBufferView = spyOn(
      GltfBufferViewLoader.prototype,
      "unload",
    ).and.callThrough();

    const indexDataLoader = new GltfIndexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfUncompressed,
      accessorId: 3,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });

    await indexDataLoader.load();

    expect(indexDataLoader.typedArray).toBeDefined();
    expect(indexDataLoader.isDestroyed()).toBe(false);

    indexDataLoader.destroy();

    expect(indexDataLoader.typedArray).not.toBeDefined();
    expect(indexDataLoader.isDestroyed()).toBe(true);
    expect(unloadBufferView).toHaveBeenCalled();
  });

  it("destroys index data loaded from draco", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(arrayBuffer),
    );

    spyOn(DracoLoader, "decodeBufferView").and.returnValue(
      Promise.resolve(decodeDracoResults),
    );

    const unloadDraco = spyOn(
      GltfDracoLoader.prototype,
      "unload",
    ).and.callThrough();

    const indexDataLoader = new GltfIndexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfDraco,
      accessorId: 2,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      primitive: primitive,
      draco: dracoExtension,
    });

    await indexDataLoader.load();

    expect(indexDataLoader.typedArray).toBeDefined();
    expect(indexDataLoader.isDestroyed()).toBe(false);

    indexDataLoader.destroy();

    expect(indexDataLoader.typedArray).not.toBeDefined();
    expect(indexDataLoader.isDestroyed()).toBe(true);
    expect(unloadDraco).toHaveBeenCalled();
  });

  async function resolveBufferViewAfterDestroy(rejectPromise) {
    const indexDataLoader = new GltfIndexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfUncompressed,
      accessorId: 3,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });

    spyOn(Resource.prototype, "fetchArrayBuffer").and.callFake(() =>
      rejectPromise
        ? Promise.reject(new Error())
        : Promise.resolve(arrayBuffer),
    );

    expect(indexDataLoader.typedArray).not.toBeDefined();

    const promise = indexDataLoader.load();
    indexDataLoader.destroy();

    await expectAsync(promise).toBeResolved();

    expect(indexDataLoader.typedArray).not.toBeDefined();
    expect(indexDataLoader.isDestroyed()).toBe(true);
  }

  it("handles resolving buffer view after destroy", function () {
    return resolveBufferViewAfterDestroy(false);
  });

  it("handles rejecting buffer view after destroy", function () {
    return resolveBufferViewAfterDestroy(true);
  });

  async function resolveDracoAfterDestroy(rejectPromise) {
    const indexDataLoader = new GltfIndexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfDraco,
      accessorId: 2,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      primitive: primitive,
      draco: dracoExtension,
    });

    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(arrayBuffer),
    );

    const decodeBufferView = spyOn(
      DracoLoader,
      "decodeBufferView",
    ).and.callFake(function () {
      indexDataLoader.destroy();
      if (rejectPromise) {
        return Promise.reject(new Error("Draco decode failed"));
      }
      return Promise.resolve(decodeDracoResults);
    });

    expect(indexDataLoader.typedArray).not.toBeDefined();

    // Destroy is called in mock function above
    await expectAsync(indexDataLoader.load()).toBeResolved();
    expect(decodeBufferView).toHaveBeenCalled(); // Make sure the decode actually starts

    expect(indexDataLoader.typedArray).not.toBeDefined();
    expect(indexDataLoader.isDestroyed()).toBe(true);
  }

  it("handles resolving draco after destroy", function () {
    return resolveDracoAfterDestroy(false);
  });

  it("handles rejecting draco after destroy", function () {
    return resolveDracoAfterDestroy(true);
  });
});
