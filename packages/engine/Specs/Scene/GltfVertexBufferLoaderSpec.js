import { Cartesian3, ComponentDatatype, RuntimeError } from "@cesium/core";
import {
  Buffer,
  DracoLoader,
  GltfVertexBufferLoader,
  JobScheduler,
  Resource,
  ResourceCache,
} from "../../index.js";
import concatTypedArrays from "../../../../Specs/concatTypedArrays.js";
import createScene from "../../../../Specs/createScene.js";
import loaderProcess from "../../../../Specs/loaderProcess.js";
import waitForLoaderProcess from "../../../../Specs/waitForLoaderProcess.js";

describe(
  "Scene/GltfVertexBufferLoader",
  function () {
    const decodedPositions = new Uint16Array([0, 0, 0, 65535, 65535, 65535, 0, 65535, 0]); // prettier-ignore
    const decodedNormals = new Uint8Array([0, 255, 128, 128, 255, 0]);
    const decodedIndices = new Uint16Array([0, 1, 2]);

    const positions = new Float32Array([-1.0, -1.0, -1.0, 1.0, 1.0, 1.0, 0.0, 1.0, 0.0]); // prettier-ignore
    const normals = new Float32Array([-1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0]); // prettier-ignore
    const indices = new Uint16Array([0, 1, 2]);

    const bufferViewTypedArray = concatTypedArrays([
      positions,
      normals,
      indices,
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

    function getVertexDataLoader() {
      return ResourceCache.getVertexDataLoader({
        gltf: gltfUncompressed,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        bufferViewId: 0,
        accessorId: 0,
      });
    }

    function getDracoVertexDataLoader() {
      return ResourceCache.getVertexDataLoader({
        gltf: gltfDraco,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        primitive: primitive,
        draco: dracoExtension,
        attributeSemantic: "POSITION",
        accessorId: 0,
      });
    }

    function getReferenceCount(loader) {
      return ResourceCache.cacheEntries[loader.cacheKey].referenceCount;
    }

    it("throws if resourceCache is undefined", function () {
      const vertexDataLoader = getVertexDataLoader();
      expect(function () {
        return new GltfVertexBufferLoader({
          resourceCache: undefined,
          vertexDataLoader: vertexDataLoader,
        });
      }).toThrowDeveloperError();
    });

    it("throws if vertexDataLoader is undefined", function () {
      expect(function () {
        return new GltfVertexBufferLoader({
          resourceCache: ResourceCache,
          vertexDataLoader: undefined,
        });
      }).toThrowDeveloperError();
    });

    it("starts loading the vertex data when constructed", function () {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
        Promise.resolve(arrayBuffer),
      );

      const vertexDataLoader = getVertexDataLoader();
      spyOn(vertexDataLoader, "load").and.callThrough();

      const vertexBufferLoader = new GltfVertexBufferLoader({
        resourceCache: ResourceCache,
        vertexDataLoader: vertexDataLoader,
      });

      expect(vertexDataLoader.load).toHaveBeenCalled();
      expect(getReferenceCount(vertexDataLoader)).toBe(2);
      vertexBufferLoader.destroy();
    });

    it("process throws if the vertex data fails to load", async function () {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.callFake(() =>
        Promise.reject(new Error("404 Not Found")),
      );

      const vertexBufferLoader = new GltfVertexBufferLoader({
        resourceCache: ResourceCache,
        vertexDataLoader: getVertexDataLoader(),
      });

      await expectAsync(
        waitForLoaderProcess(vertexBufferLoader, scene),
      ).toBeRejectedWithError(
        RuntimeError,
        "Failed to load vertex buffer\nFailed to load vertex data\nFailed to load buffer view\nFailed to load external buffer: https://example.com/external.bin\n404 Not Found",
      );
    });

    it("creates vertex buffer asynchronously", async function () {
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

      const vertexBufferLoader = new GltfVertexBufferLoader({
        resourceCache: ResourceCache,
        vertexDataLoader: getVertexDataLoader(),
      });

      await waitForLoaderProcess(vertexBufferLoader, scene);

      expect(() => loaderProcess(vertexBufferLoader, scene)).not.toThrowError();
      expect(JobScheduler.prototype.execute).toHaveBeenCalled();
      expect(vertexBufferLoader.buffer.sizeInBytes).toBe(positions.byteLength);
      expect(vertexBufferLoader.quantization).toBeUndefined();
      expect(ResourceCache.statistics.geometryByteLength).toBe(
        vertexBufferLoader.buffer.sizeInBytes,
      );
    });

    it("creates vertex buffer synchronously", async function () {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
        Promise.resolve(arrayBuffer),
      );
      spyOn(JobScheduler.prototype, "execute").and.callThrough();

      const vertexBufferLoader = new GltfVertexBufferLoader({
        resourceCache: ResourceCache,
        vertexDataLoader: getVertexDataLoader(),
        asynchronous: false,
      });

      await waitForLoaderProcess(vertexBufferLoader, scene);
      expect(JobScheduler.prototype.execute).not.toHaveBeenCalled();
      expect(vertexBufferLoader.buffer.sizeInBytes).toBe(positions.byteLength);
    });

    it("creates vertex buffer from draco", async function () {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
        Promise.resolve(arrayBuffer),
      );

      spyOn(DracoLoader, "decodeBufferView").and.returnValue(
        Promise.resolve(decodeDracoResults),
      );

      const vertexBufferLoader = new GltfVertexBufferLoader({
        resourceCache: ResourceCache,
        vertexDataLoader: getDracoVertexDataLoader(),
      });

      await waitForLoaderProcess(vertexBufferLoader, scene);

      expect(vertexBufferLoader.buffer.sizeInBytes).toBe(
        decodedPositions.byteLength,
      );
      const quantization = vertexBufferLoader.quantization;
      expect(quantization.octEncoded).toBe(false);
      expect(quantization.quantizedVolumeOffset).toEqual(
        new Cartesian3(-1.0, -1.0, -1.0),
      );
      expect(quantization.componentDatatype).toBe(
        ComponentDatatype.UNSIGNED_SHORT,
      );
    });

    it("releases the vertex data loader once the buffer is created", async function () {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
        Promise.resolve(arrayBuffer),
      );

      const vertexDataLoader = getVertexDataLoader();
      const vertexBufferLoader = new GltfVertexBufferLoader({
        resourceCache: ResourceCache,
        vertexDataLoader: vertexDataLoader,
      });
      expect(getReferenceCount(vertexDataLoader)).toBe(2);

      await waitForLoaderProcess(vertexBufferLoader, scene);
      expect(getReferenceCount(vertexDataLoader)).toBe(1);

      ResourceCache.unload(vertexDataLoader);
      expect(vertexDataLoader.isDestroyed()).toBe(true);
      expect(vertexBufferLoader.buffer.isDestroyed()).toBe(false);
    });

    it("destroys vertex buffer", async function () {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
        Promise.resolve(arrayBuffer),
      );

      const destroyVertexBuffer = spyOn(
        Buffer.prototype,
        "destroy",
      ).and.callThrough();

      const vertexBufferLoader = new GltfVertexBufferLoader({
        resourceCache: ResourceCache,
        vertexDataLoader: getVertexDataLoader(),
      });

      await waitForLoaderProcess(vertexBufferLoader, scene);
      expect(vertexBufferLoader.buffer).toBeDefined();
      expect(vertexBufferLoader.isDestroyed()).toBe(false);

      vertexBufferLoader.destroy();

      expect(vertexBufferLoader.buffer).not.toBeDefined();
      expect(vertexBufferLoader.isDestroyed()).toBe(true);
      expect(destroyVertexBuffer).toHaveBeenCalled();
    });

    async function destroyBeforeVertexDataLoads(rejectPromise) {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.callFake(() =>
        rejectPromise
          ? Promise.reject(new Error())
          : Promise.resolve(arrayBuffer),
      );

      const vertexDataLoader = getVertexDataLoader();
      const vertexBufferLoader = new GltfVertexBufferLoader({
        resourceCache: ResourceCache,
        vertexDataLoader: vertexDataLoader,
      });
      vertexBufferLoader.destroy();
      expect(getReferenceCount(vertexDataLoader)).toBe(1);

      await vertexDataLoader.load().catch(function () {});

      expect(vertexBufferLoader.buffer).not.toBeDefined();
      expect(vertexBufferLoader.isDestroyed()).toBe(true);
    }

    it("handles resolving vertex data after destroy", function () {
      return destroyBeforeVertexDataLoads(false);
    });

    it("handles rejecting vertex data after destroy", function () {
      return destroyBeforeVertexDataLoads(true);
    });
  },
  "WebGL",
);
