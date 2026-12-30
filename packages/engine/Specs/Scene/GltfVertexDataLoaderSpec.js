import {
  AttributeType,
  Cartesian3,
  ComponentDatatype,
  RuntimeError,
} from "@cesium/core";
import {
  DracoLoader,
  GltfBufferViewLoader,
  GltfDracoLoader,
  GltfVertexDataLoader,
  Resource,
  ResourceCache,
} from "../../index.js";
import concatTypedArrays from "../../../../Specs/concatTypedArrays.js";

describe("Scene/GltfVertexDataLoader", function () {
  const dracoBufferTypedArray = new Uint8Array([1, 3, 7, 15, 31, 63, 127, 255]);
  const dracoArrayBuffer = dracoBufferTypedArray.buffer;

  const decodedPositions = new Uint16Array([0, 0, 0, 65535, 65535, 65535, 0, 65535, 0]); // prettier-ignore
  const decodedNormals = new Uint8Array([0, 255, 128, 128, 255, 0]);
  const decodedIndices = new Uint16Array([0, 1, 2]);

  const positions = new Float32Array([-1.0, -1.0, -1.0, 1.0, 1.0, 1.0, 0.0, 1.0, 0.0]); // prettier-ignore
  const normals = new Float32Array([-1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0]); // prettier-ignore
  const indices = new Uint16Array([0, 1, 2]);

  const bufferViewTypedArray = concatTypedArrays([positions, normals, indices]);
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
        byteLength: 6,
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
        componentType: 5123,
        count: 3,
        type: "SCALAR",
        bufferView: 2,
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
        ],
      },
    ],
  };

  afterEach(function () {
    ResourceCache.clearForSpecs();
  });

  it("throws if resourceCache is undefined", function () {
    expect(function () {
      return new GltfVertexDataLoader({
        resourceCache: undefined,
        gltf: gltfUncompressed,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        bufferViewId: 0,
      });
    }).toThrowDeveloperError();
  });

  it("throws if gltf is undefined", function () {
    expect(function () {
      return new GltfVertexDataLoader({
        resourceCache: ResourceCache,
        gltf: undefined,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        bufferViewId: 0,
      });
    }).toThrowDeveloperError();
  });

  it("throws if gltfResource is undefined", function () {
    expect(function () {
      return new GltfVertexDataLoader({
        resourceCache: ResourceCache,
        gltf: gltfUncompressed,
        gltfResource: undefined,
        baseResource: gltfResource,
        bufferViewId: 0,
      });
    }).toThrowDeveloperError();
  });

  it("throws if baseResource is undefined", function () {
    expect(function () {
      return new GltfVertexDataLoader({
        resourceCache: ResourceCache,
        gltf: gltfUncompressed,
        gltfResource: gltfResource,
        baseResource: undefined,
        bufferViewId: 0,
      });
    }).toThrowDeveloperError();
  });

  it("throws if bufferViewId and draco are both defined", function () {
    expect(function () {
      return new GltfVertexDataLoader({
        resourceCache: ResourceCache,
        gltf: gltfDraco,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        bufferViewId: 0,
        primitive: primitive,
        draco: dracoExtension,
        attributeSemantic: "POSITION",
        accessorId: 0,
      });
    }).toThrowDeveloperError();
  });

  it("throws if bufferViewId, draco, and spz are undefined", function () {
    expect(function () {
      return new GltfVertexDataLoader({
        resourceCache: ResourceCache,
        gltf: gltfDraco,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      });
    }).toThrowDeveloperError();
  });

  it("throws if bufferViewId and spz are both defined", function () {
    const spz = {
      bufferView: 1,
    };

    expect(function () {
      return new GltfVertexDataLoader({
        resourceCache: ResourceCache,
        gltf: gltfUncompressed,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        bufferViewId: 0,
        spz: spz,
        attributeSemantic: "POSITION",
      });
    }).toThrowDeveloperError();
  });

  it("throws if draco and spz are both defined", function () {
    const spz = {
      bufferView: 0,
    };

    expect(function () {
      return new GltfVertexDataLoader({
        resourceCache: ResourceCache,
        gltf: gltfDraco,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        primitive: primitive,
        draco: dracoExtension,
        spz: spz,
        attributeSemantic: "POSITION",
        accessorId: 0,
      });
    }).toThrowDeveloperError();
  });

  it("does not throw if spz and unrelated primitive draco are both defined", function () {
    const spz = {
      bufferView: 0,
    };

    expect(function () {
      return new GltfVertexDataLoader({
        resourceCache: ResourceCache,
        gltf: gltfDraco,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        primitive: primitive,
        draco: dracoExtension,
        spz: spz,
        attributeSemantic: "TANGENT",
      });
    }).not.toThrowDeveloperError();
  });

  it("throws if bufferViewId, draco, and spz are defined", function () {
    const spz = {
      bufferView: 0,
    };

    expect(function () {
      return new GltfVertexDataLoader({
        resourceCache: ResourceCache,
        gltf: gltfDraco,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        bufferViewId: 0,
        primitive: primitive,
        draco: dracoExtension,
        spz: spz,
        attributeSemantic: "POSITION",
        accessorId: 0,
      });
    }).toThrowDeveloperError();
  });

  it("throws if draco is defined and attributeSemantic is not defined", function () {
    expect(function () {
      return new GltfVertexDataLoader({
        resourceCache: ResourceCache,
        gltf: gltfDraco,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        primitive: primitive,
        draco: dracoExtension,
        attributeSemantic: undefined,
        accessorId: 0,
      });
    }).toThrowDeveloperError();
  });

  it("throws if draco is defined and accessorId is not defined", function () {
    expect(function () {
      return new GltfVertexDataLoader({
        resourceCache: ResourceCache,
        gltf: gltfDraco,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        primitive: primitive,
        draco: dracoExtension,
        attributeSemantic: "POSITION",
        accessorId: undefined,
      });
    }).toThrowDeveloperError();
  });

  it("throws if draco is defined and primitive is not defined", function () {
    expect(function () {
      return new GltfVertexDataLoader({
        resourceCache: ResourceCache,
        gltf: gltfDraco,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        primitive: undefined,
        draco: dracoExtension,
        attributeSemantic: "POSITION",
        accessorId: 0,
      });
    }).toThrowDeveloperError();
  });

  it("load throws if buffer view fails to load", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.callFake(() =>
      Promise.reject(new Error("404 Not Found")),
    );

    const vertexDataLoader = new GltfVertexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfUncompressed,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      bufferViewId: 0,
    });

    await expectAsync(vertexDataLoader.load()).toBeRejectedWithError(
      RuntimeError,
      "Failed to load vertex data\nFailed to load buffer view\nFailed to load external buffer: https://example.com/external.bin\n404 Not Found",
    );
  });

  it("load throws if spz buffer view fails to load", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.callFake(() =>
      Promise.reject(new Error("404 Not Found")),
    );

    const vertexDataLoader = new GltfVertexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfUncompressed,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      primitive: gltfUncompressed.meshes[0].primitives[0],
      spz: {
        bufferView: 0,
      },
    });

    await expectAsync(vertexDataLoader.load()).toBeRejectedWithError(
      RuntimeError,
      "Failed to load vertex data\nFailed to load SPZ\nFailed to load buffer view\nFailed to load external buffer: https://example.com/external.bin\n404 Not Found",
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

    const vertexDataLoader = new GltfVertexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfDraco,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      primitive: primitive,
      draco: dracoExtension,
      attributeSemantic: "POSITION",
      accessorId: 0,
    });

    await expectAsync(vertexDataLoader.load()).toBeRejectedWithError(
      RuntimeError,
      "Failed to load vertex data\nFailed to load Draco\nDraco decode failed",
    );
  });

  it("loads as typed array", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(arrayBuffer),
    );

    const vertexDataLoader = new GltfVertexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfUncompressed,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      bufferViewId: 0,
      accessorId: 0,
    });

    await vertexDataLoader.load();

    expect(vertexDataLoader.typedArray.byteLength).toBe(positions.byteLength);
  });

  it("loads positions from draco", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(arrayBuffer),
    );

    spyOn(DracoLoader, "decodeBufferView").and.returnValue(
      Promise.resolve(decodeDracoResults),
    );

    const vertexDataLoader = new GltfVertexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfDraco,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      primitive: primitive,
      draco: dracoExtension,
      attributeSemantic: "POSITION",
      accessorId: 0,
    });

    await vertexDataLoader.load();

    expect(vertexDataLoader.typedArray).toBe(decodedPositions);
    const quantization = vertexDataLoader.quantization;
    expect(quantization.octEncoded).toBe(false);
    expect(quantization.quantizedVolumeOffset).toEqual(
      new Cartesian3(-1.0, -1.0, -1.0),
    );
    expect(quantization.quantizedVolumeDimensions).toEqual(
      new Cartesian3(2.0, 2.0, 2.0),
    );
    expect(quantization.normalizationRange).toEqual(
      new Cartesian3(16383, 16383, 16383),
    );
    expect(quantization.componentDatatype).toBe(
      ComponentDatatype.UNSIGNED_SHORT,
    );
  });

  it("loads normals from draco", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(arrayBuffer),
    );

    spyOn(DracoLoader, "decodeBufferView").and.callFake(function () {
      return Promise.resolve(decodeDracoResults);
    });

    const vertexDataLoader = new GltfVertexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfDraco,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      primitive: primitive,
      draco: dracoExtension,
      attributeSemantic: "NORMAL",
      accessorId: 1,
    });

    await vertexDataLoader.load();

    expect(vertexDataLoader.typedArray).toBe(decodedNormals);

    const quantization = vertexDataLoader.quantization;
    expect(quantization.octEncoded).toBe(true);
    expect(quantization.octEncodedZXY).toBe(true);
    expect(quantization.quantizedVolumeOffset).toBeUndefined();
    expect(quantization.quantizedVolumeDimensions).toBeUndefined();
    expect(quantization.normalizationRange).toBe(1023);
    expect(quantization.componentDatatype).toBe(
      ComponentDatatype.UNSIGNED_BYTE,
    );
  });

  it("gets packed values from a buffer view", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(arrayBuffer),
    );

    const vertexDataLoader = new GltfVertexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfUncompressed,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      bufferViewId: 1,
      accessorId: 1,
    });

    await vertexDataLoader.load();

    const packedNormals = vertexDataLoader.getPackedTypedArray({
      byteOffset: 0,
      byteStride: 12,
      componentDatatype: ComponentDatatype.FLOAT,
      count: 3,
      type: AttributeType.VEC3,
    });
    expect(packedNormals).toEqual(normals);
    // Only the normals are copied, not the whole glTF buffer
    expect(packedNormals.buffer).not.toBe(arrayBuffer);
    expect(packedNormals.buffer.byteLength).toBe(normals.byteLength);
  });

  it("gets packed values from part of a buffer view", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(arrayBuffer),
    );

    const vertexDataLoader = new GltfVertexDataLoader({
      resourceCache: ResourceCache,
      gltf: {
        buffers: [{ uri: "external.bin", byteLength: 78 }],
        bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 72 }],
      },
      gltfResource: gltfResource,
      baseResource: gltfResource,
      bufferViewId: 0,
    });

    await vertexDataLoader.load();

    const packedNormals = vertexDataLoader.getPackedTypedArray({
      byteOffset: 36,
      byteStride: 12,
      componentDatatype: ComponentDatatype.FLOAT,
      count: 3,
      type: AttributeType.VEC3,
    });
    expect(packedNormals).toEqual(normals);
    // Only the normals are copied, not the whole buffer view
    expect(packedNormals.buffer.byteLength).toBe(normals.byteLength);
  });

  it("gets packed values from an interleaved buffer view", async function () {
    const interleaved = new Float32Array(18);
    for (let i = 0; i < 3; i++) {
      interleaved.set(positions.subarray(i * 3, i * 3 + 3), i * 6);
      interleaved.set(normals.subarray(i * 3, i * 3 + 3), i * 6 + 3);
    }
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(interleaved.buffer),
    );

    const vertexDataLoader = new GltfVertexDataLoader({
      resourceCache: ResourceCache,
      gltf: {
        buffers: [{ uri: "external.bin", byteLength: 72 }],
        bufferViews: [
          { buffer: 0, byteOffset: 0, byteLength: 72, byteStride: 24 },
        ],
      },
      gltfResource: gltfResource,
      baseResource: gltfResource,
      bufferViewId: 0,
    });

    await vertexDataLoader.load();

    const packedPositions = vertexDataLoader.getPackedTypedArray({
      byteOffset: 0,
      byteStride: 24,
      componentDatatype: ComponentDatatype.FLOAT,
      count: 3,
      type: AttributeType.VEC3,
    });
    expect(packedPositions).toEqual(positions);

    const packedNormals = vertexDataLoader.getPackedTypedArray({
      byteOffset: 12,
      byteStride: 24,
      componentDatatype: ComponentDatatype.FLOAT,
      count: 3,
      type: AttributeType.VEC3,
    });
    expect(packedNormals).toEqual(normals);
  });

  it("gets packed values from draco", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(arrayBuffer),
    );

    spyOn(DracoLoader, "decodeBufferView").and.returnValue(
      Promise.resolve(decodeDracoResults),
    );

    const vertexDataLoader = new GltfVertexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfDraco,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      primitive: primitive,
      draco: dracoExtension,
      attributeSemantic: "POSITION",
      accessorId: 0,
    });

    await vertexDataLoader.load();

    // The attribute has the datatype of the dequantized values
    const packedPositions = vertexDataLoader.getPackedTypedArray({
      byteOffset: 0,
      byteStride: undefined,
      componentDatatype: ComponentDatatype.FLOAT,
      count: 3,
      type: AttributeType.VEC3,
    });
    expect(packedPositions).toBe(decodedPositions);
  });

  it("destroys vertex data loaded from buffer view", async function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(arrayBuffer),
    );

    const unloadBufferView = spyOn(
      GltfBufferViewLoader.prototype,
      "unload",
    ).and.callThrough();

    const vertexDataLoader = new GltfVertexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfUncompressed,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      bufferViewId: 0,
      accessorId: 0,
    });

    await vertexDataLoader.load();
    expect(vertexDataLoader.typedArray).toBeDefined();
    expect(vertexDataLoader.isDestroyed()).toBe(false);

    vertexDataLoader.destroy();

    expect(vertexDataLoader.typedArray).not.toBeDefined();
    expect(vertexDataLoader.isDestroyed()).toBe(true);
    expect(unloadBufferView).toHaveBeenCalled();
  });

  it("destroys vertex data loaded from draco", async function () {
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

    const vertexDataLoader = new GltfVertexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfDraco,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      primitive: primitive,
      draco: dracoExtension,
      attributeSemantic: "POSITION",
      accessorId: 0,
    });

    await vertexDataLoader.load();

    expect(vertexDataLoader.typedArray).toBeDefined();
    expect(vertexDataLoader.isDestroyed()).toBe(false);

    vertexDataLoader.destroy();

    expect(vertexDataLoader.typedArray).not.toBeDefined();
    expect(vertexDataLoader.isDestroyed()).toBe(true);
    expect(unloadDraco).toHaveBeenCalled();
  });

  async function resolveBufferViewAfterDestroy(rejectPromise) {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.callFake(() =>
      rejectPromise
        ? Promise.reject(new Error())
        : Promise.resolve(arrayBuffer),
    );

    const vertexDataLoader = new GltfVertexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfUncompressed,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      bufferViewId: 0,
    });

    expect(vertexDataLoader.typedArray).not.toBeDefined();

    const promise = vertexDataLoader.load();
    vertexDataLoader.destroy();

    await expectAsync(promise).toBeResolved();

    expect(vertexDataLoader.typedArray).not.toBeDefined();
    expect(vertexDataLoader.isDestroyed()).toBe(true);
  }

  it("handles resolving buffer view after destroy", function () {
    return resolveBufferViewAfterDestroy(false);
  });

  it("handles rejecting buffer view after destroy", function () {
    return resolveBufferViewAfterDestroy(true);
  });

  async function resolveDracoAfterDestroy(rejectPromise) {
    const vertexDataLoader = new GltfVertexDataLoader({
      resourceCache: ResourceCache,
      gltf: gltfDraco,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      primitive: primitive,
      draco: dracoExtension,
      attributeSemantic: "POSITION",
      accessorId: 0,
    });

    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(arrayBuffer),
    );

    const decodeBufferView = spyOn(
      DracoLoader,
      "decodeBufferView",
    ).and.callFake(function () {
      vertexDataLoader.destroy();
      if (rejectPromise) {
        return Promise.reject(new Error());
      }
      return Promise.resolve(decodeDracoResults);
    });

    expect(vertexDataLoader.typedArray).not.toBeDefined();

    // Destroy happens in mock function above
    await expectAsync(vertexDataLoader.load()).toBeResolved();

    expect(decodeBufferView).toHaveBeenCalled(); // Make sure the decode actually starts
    expect(vertexDataLoader.typedArray).not.toBeDefined();
    expect(vertexDataLoader.isDestroyed()).toBe(true);
  }

  it("handles resolving draco after destroy", function () {
    return resolveDracoAfterDestroy(false);
  });

  it("handles rejecting draco after destroy", function () {
    return resolveDracoAfterDestroy(true);
  });
});
