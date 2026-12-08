import { ComponentDatatype, RuntimeError, clone } from "@cesium/core";
import {
  Buffer,
  DracoLoader,
  GltfIndexBufferLoader,
  JobScheduler,
  Resource,
  ResourceCache,
} from "../../index.js";
import concatTypedArrays from "../../../../Specs/concatTypedArrays.js";
import createScene from "../../../../Specs/createScene.js";
import loaderProcess from "../../../../Specs/loaderProcess.js";
import waitForLoaderProcess from "../../../../Specs/waitForLoaderProcess.js";

describe(
  "Scene/GltfIndexBufferLoader",
  function () {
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

    function getIndexDataLoader() {
      return ResourceCache.getIndexDataLoader({
        gltf: gltfUncompressed,
        accessorId: 3,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      });
    }

    function getDracoIndexDataLoader(gltf) {
      return ResourceCache.getIndexDataLoader({
        gltf: gltf ?? gltfDraco,
        accessorId: 2,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        primitive: primitive,
        draco: dracoExtension,
      });
    }

    function getReferenceCount(loader) {
      return ResourceCache.cacheEntries[loader.cacheKey].referenceCount;
    }

    it("throws if resourceCache is undefined", function () {
      const indexDataLoader = getIndexDataLoader();
      expect(function () {
        return new GltfIndexBufferLoader({
          resourceCache: undefined,
          indexDataLoader: indexDataLoader,
        });
      }).toThrowDeveloperError();
    });

    it("throws if indexDataLoader is undefined", function () {
      expect(function () {
        return new GltfIndexBufferLoader({
          resourceCache: ResourceCache,
          indexDataLoader: undefined,
        });
      }).toThrowDeveloperError();
    });

    it("starts loading the index data when constructed", function () {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
        Promise.resolve(arrayBuffer),
      );

      const indexDataLoader = getIndexDataLoader();
      spyOn(indexDataLoader, "load").and.callThrough();

      const indexBufferLoader = new GltfIndexBufferLoader({
        resourceCache: ResourceCache,
        indexDataLoader: indexDataLoader,
      });

      expect(indexDataLoader.load).toHaveBeenCalled();
      expect(getReferenceCount(indexDataLoader)).toBe(2);
      indexBufferLoader.destroy();
    });

    it("process throws if the index data fails to load", async function () {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.callFake(() =>
        Promise.reject(new Error("404 Not Found")),
      );

      const indexBufferLoader = new GltfIndexBufferLoader({
        resourceCache: ResourceCache,
        indexDataLoader: getIndexDataLoader(),
      });

      await expectAsync(
        waitForLoaderProcess(indexBufferLoader, scene),
      ).toBeRejectedWithError(
        RuntimeError,
        "Failed to load index buffer\nFailed to load index data\nFailed to load buffer view\nFailed to load external buffer: https://example.com/external.bin\n404 Not Found",
      );
    });

    it("creates index buffer asynchronously", async function () {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
        Promise.resolve(arrayBuffer),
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

      const indexBufferLoader = new GltfIndexBufferLoader({
        resourceCache: ResourceCache,
        indexDataLoader: getIndexDataLoader(),
      });

      await waitForLoaderProcess(indexBufferLoader, scene);

      expect(() => loaderProcess(indexBufferLoader, scene)).not.toThrowError();
      expect(JobScheduler.prototype.execute).toHaveBeenCalled();
      expect(indexBufferLoader.buffer.sizeInBytes).toBe(
        indicesUint16.byteLength,
      );
      expect(indexBufferLoader.indexDatatype).toBe(5123);
      expect(ResourceCache.statistics.geometryByteLength).toBe(
        indexBufferLoader.buffer.sizeInBytes,
      );
    });

    it("creates index buffer synchronously", async function () {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
        Promise.resolve(arrayBuffer),
      );
      spyOn(JobScheduler.prototype, "execute").and.callThrough();

      const indexBufferLoader = new GltfIndexBufferLoader({
        resourceCache: ResourceCache,
        indexDataLoader: getIndexDataLoader(),
        asynchronous: false,
      });

      await waitForLoaderProcess(indexBufferLoader, scene);
      expect(JobScheduler.prototype.execute).not.toHaveBeenCalled();
      expect(indexBufferLoader.buffer.sizeInBytes).toBe(
        indicesUint16.byteLength,
      );
    });

    it("creates index buffer from draco with the decoded data's type", async function () {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
        Promise.resolve(arrayBuffer),
      );

      spyOn(DracoLoader, "decodeBufferView").and.returnValue(
        Promise.resolve(decodeDracoResults),
      );

      const clonedGltf = clone(gltfDraco, true);
      clonedGltf.accessors[2].componentType = 5125;

      const indexBufferLoader = new GltfIndexBufferLoader({
        resourceCache: ResourceCache,
        indexDataLoader: getDracoIndexDataLoader(clonedGltf),
      });

      await waitForLoaderProcess(indexBufferLoader, scene);

      expect(indexBufferLoader.buffer.sizeInBytes).toBe(
        decodedIndices.byteLength,
      );
      expect(indexBufferLoader.indexDatatype).toBe(5123);
      expect(indexBufferLoader.buffer.indexDatatype).toBe(5123);
    });

    it("releases the index data loader once the buffer is created", async function () {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
        Promise.resolve(arrayBuffer),
      );

      const indexDataLoader = getIndexDataLoader();
      const indexBufferLoader = new GltfIndexBufferLoader({
        resourceCache: ResourceCache,
        indexDataLoader: indexDataLoader,
      });
      expect(getReferenceCount(indexDataLoader)).toBe(2);

      await waitForLoaderProcess(indexBufferLoader, scene);
      expect(getReferenceCount(indexDataLoader)).toBe(1);

      ResourceCache.unload(indexDataLoader);
      expect(indexDataLoader.isDestroyed()).toBe(true);
      expect(indexBufferLoader.buffer.isDestroyed()).toBe(false);
    });

    it("destroys index buffer", async function () {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
        Promise.resolve(arrayBuffer),
      );

      const destroyIndexBuffer = spyOn(
        Buffer.prototype,
        "destroy",
      ).and.callThrough();

      const indexBufferLoader = new GltfIndexBufferLoader({
        resourceCache: ResourceCache,
        indexDataLoader: getIndexDataLoader(),
      });

      await waitForLoaderProcess(indexBufferLoader, scene);
      expect(indexBufferLoader.buffer).toBeDefined();
      expect(indexBufferLoader.isDestroyed()).toBe(false);

      indexBufferLoader.destroy();

      expect(indexBufferLoader.buffer).not.toBeDefined();
      expect(indexBufferLoader.isDestroyed()).toBe(true);
      expect(destroyIndexBuffer).toHaveBeenCalled();
    });

    async function destroyBeforeIndexDataLoads(rejectPromise) {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.callFake(() =>
        rejectPromise
          ? Promise.reject(new Error())
          : Promise.resolve(arrayBuffer),
      );

      const indexDataLoader = getIndexDataLoader();
      const indexBufferLoader = new GltfIndexBufferLoader({
        resourceCache: ResourceCache,
        indexDataLoader: indexDataLoader,
      });
      indexBufferLoader.destroy();
      expect(getReferenceCount(indexDataLoader)).toBe(1);

      await indexDataLoader.load().catch(function () {});

      expect(indexBufferLoader.buffer).not.toBeDefined();
      expect(indexBufferLoader.isDestroyed()).toBe(true);
    }

    it("handles resolving index data after destroy", function () {
      return destroyBeforeIndexDataLoads(false);
    });

    it("handles rejecting index data after destroy", function () {
      return destroyBeforeIndexDataLoads(true);
    });
  },
  "WebGL",
);
