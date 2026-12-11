import { RuntimeError, defined } from "@cesium/core";
import {
  GltfLoader,
  GltfVertexBufferLoader,
  GltfVertexDataLoader,
  I3dmLoader,
  InstanceAttributeSemantic,
  ModelGpuResources,
  Resource,
  ResourceCache,
  VertexAttributeSemantic,
} from "../../../index.js";
import createScene from "../../../../../Specs/createScene.js";
import waitForLoaderProcess from "../../../../../Specs/waitForLoaderProcess.js";
import loadModelGpuResources from "./loadModelGpuResources.js";

describe(
  "Scene/Model/ModelGpuResources",
  function () {
    const triangle = "./Data/Models/glTF-2.0/Triangle/glTF/Triangle.gltf";
    const boxInterleaved =
      "./Data/Models/glTF-2.0/BoxInterleaved/glTF/BoxInterleaved.gltf";
    const duckDraco = "./Data/Models/glTF-2.0/Duck/glTF-Draco/Duck.gltf";
    const boxWithPrimitiveOutline =
      "./Data/Models/glTF-2.0/BoxWithPrimitiveOutline/glTF/BoxWithPrimitiveOutline.gltf";
    const boxInstancedInterleaved =
      "./Data/Models/glTF-2.0/BoxInstancedInterleaved/glTF/box-instanced-interleaved.gltf";
    const instancedOrientationUrl =
      "./Data/Cesium3DTiles/Instanced/InstancedOrientation/instancedOrientation.i3dm";
    const instancedWithTransformUrl =
      "./Data/Cesium3DTiles/Instanced/InstancedWithTransform/instancedWithTransform.i3dm";

    let scene;
    let sceneWithWebgl1;
    const gpuResourcesToDestroy = [];

    beforeAll(function () {
      scene = createScene();
      sceneWithWebgl1 = createScene({
        contextOptions: {
          requestWebgl1: true,
        },
      });
    });

    afterAll(function () {
      scene.destroyForSpecs();
      sceneWithWebgl1.destroyForSpecs();
    });

    afterEach(function () {
      for (const gpuResources of gpuResourcesToDestroy) {
        if (!gpuResources.isDestroyed()) {
          gpuResources.destroy();
        }
      }
      gpuResourcesToDestroy.length = 0;
      ResourceCache.clearForSpecs();
    });

    function createGltfLoader(gltfPath) {
      return new GltfLoader({
        gltfResource: new Resource({
          url: gltfPath,
        }),
        incrementallyLoadTextures: false,
      });
    }

    async function loadGltf(gltfPath, options, targetScene) {
      const gpuResources = await loadModelGpuResources(
        createGltfLoader(gltfPath),
        targetScene ?? scene,
        options,
      );
      gpuResourcesToDestroy.push(gpuResources);
      return gpuResources;
    }

    async function loadI3dm(i3dmPath) {
      const arrayBuffer = await Resource.fetchArrayBuffer(i3dmPath);
      const loader = new I3dmLoader({
        i3dmResource: Resource.createIfNeeded(i3dmPath),
        arrayBuffer: arrayBuffer,
      });
      const gpuResources = await loadModelGpuResources(loader, scene);
      gpuResourcesToDestroy.push(gpuResources);
      return gpuResources;
    }

    function getPrimitive(gpuResources) {
      for (const node of gpuResources.components.nodes) {
        if (node.primitives.length > 0) {
          return node.primitives[0];
        }
      }
      return undefined;
    }

    function getAttribute(attributes, semantic) {
      return attributes.find((attribute) => attribute.semantic === semantic);
    }

    it("throws without a model source", function () {
      expect(function () {
        return new ModelGpuResources({});
      }).toThrowDeveloperError();
    });

    it("creates buffers without retaining values by default", async function () {
      const gpuResources = await loadGltf(triangle);
      const primitive = getPrimitive(gpuResources);
      const positions = getAttribute(
        primitive.attributes,
        VertexAttributeSemantic.POSITION,
      );

      expect(gpuResources.getVertexBuffer(positions)).toBeDefined();
      expect(gpuResources.getTypedArray(positions)).toBeUndefined();
      expect(gpuResources.getIndexBuffer(primitive.indices)).toBeDefined();
      expect(gpuResources.getTypedArray(primitive.indices)).toBeUndefined();
    });

    it("retains positions and indices for picking without WebGL 2", async function () {
      const gpuResources = await loadGltf(
        triangle,
        { enablePick: true },
        sceneWithWebgl1,
      );
      const primitive = getPrimitive(gpuResources);
      const positions = getAttribute(
        primitive.attributes,
        VertexAttributeSemantic.POSITION,
      );

      expect(gpuResources.getVertexBuffer(positions)).toBeDefined();
      expect(gpuResources.getTypedArray(positions).length).toBe(
        positions.count * 3,
      );
      expect(gpuResources.getTypedArray(primitive.indices).length).toBe(
        primitive.indices.count,
      );
    });

    it("doesn't retain values for picking with WebGL 2", async function () {
      if (!scene.context.webgl2) {
        return;
      }

      const gpuResources = await loadGltf(triangle, { enablePick: true });
      const primitive = getPrimitive(gpuResources);
      const positions = getAttribute(
        primitive.attributes,
        VertexAttributeSemantic.POSITION,
      );

      expect(gpuResources.getTypedArray(positions)).toBeUndefined();
      expect(gpuResources.getTypedArray(primitive.indices)).toBeUndefined();
    });

    it("doesn't retain positions for 2D when the scene is 3D only", async function () {
      scene.frameState.scene3DOnly = true;
      const gpuResources = await loadGltf(triangle, { projectTo2D: true });
      scene.frameState.scene3DOnly = false;

      const positions = getAttribute(
        getPrimitive(gpuResources).attributes,
        VertexAttributeSemantic.POSITION,
      );
      expect(gpuResources.getVertexBuffer(positions)).toBeDefined();
      expect(gpuResources.getTypedArray(positions)).toBeUndefined();
    });

    it("releases retained values", async function () {
      const gpuResources = await loadGltf(triangle, { projectTo2D: true });
      const positions = getAttribute(
        getPrimitive(gpuResources).attributes,
        VertexAttributeSemantic.POSITION,
      );
      expect(gpuResources.getTypedArray(positions)).toBeDefined();

      gpuResources.releaseTypedArray(positions);
      expect(gpuResources.getTypedArray(positions)).toBeUndefined();
      expect(gpuResources.getVertexBuffer(positions)).toBeDefined();
    });

    it("shares buffers between models of the same glTF", async function () {
      const gpuResources0 = await loadGltf(boxInterleaved);
      const gpuResources1 = await loadGltf(boxInterleaved);

      const primitive0 = getPrimitive(gpuResources0);
      const primitive1 = getPrimitive(gpuResources1);
      const positions0 = getAttribute(
        primitive0.attributes,
        VertexAttributeSemantic.POSITION,
      );
      const normals0 = getAttribute(
        primitive0.attributes,
        VertexAttributeSemantic.NORMAL,
      );
      const positions1 = getAttribute(
        primitive1.attributes,
        VertexAttributeSemantic.POSITION,
      );

      // Interleaved attributes share the buffer of their buffer view
      const buffer = gpuResources0.getVertexBuffer(positions0);
      expect(gpuResources0.getVertexBuffer(normals0)).toBe(buffer);
      expect(gpuResources1.getVertexBuffer(positions1)).toBe(buffer);
      expect(gpuResources1.getIndexBuffer(primitive1.indices)).toBe(
        gpuResources0.getIndexBuffer(primitive0.indices),
      );
    });

    it("doesn't load data loaders whose buffers are cached", async function () {
      await loadGltf(triangle);

      const loadVertexData = spyOn(
        GltfVertexDataLoader.prototype,
        "load",
      ).and.callThrough();
      await loadGltf(triangle);

      expect(loadVertexData).not.toHaveBeenCalled();
    });

    it("releases data loaders once their buffers and retained values exist", async function () {
      const loader = createGltfLoader(triangle);
      await loader.load();
      const positions = getAttribute(
        loader.components.nodes[0].primitives[0].attributes,
        VertexAttributeSemantic.POSITION,
      );
      const vertexDataLoader = positions.vertexDataLoader;
      const cacheEntry = ResourceCache.cacheEntries[vertexDataLoader.cacheKey];

      const gpuResources = new ModelGpuResources({
        modelSource: loader,
        projectTo2D: true,
      });
      gpuResourcesToDestroy.push(gpuResources);
      // The loader and the GPU resources each hold a reference
      expect(cacheEntry.referenceCount).toBe(2);

      await waitForLoaderProcess(gpuResources, scene);

      // The glTF loader released its reference on its first process call, and
      // the GPU resources and the vertex buffer loader once they were done
      expect(cacheEntry.referenceCount).toBe(0);
      expect(vertexDataLoader.isDestroyed()).toBe(true);
      expect(gpuResources.getTypedArray(positions)).toBeDefined();
    });

    it("creates buffers for values held in memory and clears them from the tree", async function () {
      const gpuResources = await loadGltf(boxWithPrimitiveOutline);
      const primitive = getPrimitive(gpuResources);
      const outlineCoordinates = primitive.outlineCoordinates;
      const positions = getAttribute(
        primitive.attributes,
        VertexAttributeSemantic.POSITION,
      );

      expect(gpuResources.getVertexBuffer(outlineCoordinates)).toBeDefined();
      expect(gpuResources.getTypedArray(outlineCoordinates)).toBeUndefined();
      expect(outlineCoordinates.typedArray).toBeUndefined();
      expect(gpuResources.getVertexBuffer(positions)).toBeDefined();
      expect(positions.typedArray).toBeUndefined();
      expect(gpuResources.getIndexBuffer(primitive.indices)).toBeDefined();
      expect(primitive.indices.typedArray).toBeUndefined();
    });

    it("creates instance buffers for instances without rotations", async function () {
      const gpuResources = await loadI3dm(instancedWithTransformUrl);

      for (const node of gpuResources.components.nodes) {
        if (node.primitives.length === 0) {
          continue;
        }
        const attributes = node.instances.attributes;
        const translations = getAttribute(
          attributes,
          InstanceAttributeSemantic.TRANSLATION,
        );
        const featureIds = getAttribute(
          attributes,
          InstanceAttributeSemantic.FEATURE_ID,
        );

        expect(gpuResources.getVertexBuffer(translations)).toBeDefined();
        // Translations without a minimum and maximum are retained for the
        // bounding volume
        expect(gpuResources.getTypedArray(translations)).toBeDefined();
        expect(gpuResources.getVertexBuffer(featureIds)).toBeDefined();
        expect(gpuResources.getTypedArray(featureIds)).toBeUndefined();
        expect(translations.typedArray).toBeUndefined();
      }
    });

    it("retains instance transforms of rotated instances", async function () {
      const gpuResources = await loadI3dm(instancedOrientationUrl);

      for (const node of gpuResources.components.nodes) {
        if (node.primitives.length === 0) {
          continue;
        }
        const attributes = node.instances.attributes;
        const rotations = getAttribute(
          attributes,
          InstanceAttributeSemantic.ROTATION,
        );
        const featureIds = getAttribute(
          attributes,
          InstanceAttributeSemantic.FEATURE_ID,
        );

        expect(gpuResources.getVertexBuffer(rotations)).toBeUndefined();
        expect(gpuResources.getTypedArray(rotations)).toBeDefined();
        expect(gpuResources.getVertexBuffer(featureIds)).toBeDefined();
        expect(gpuResources.getTypedArray(featureIds)).toBeUndefined();
      }
    });

    it("keeps Draco quantization and index datatypes without changing the tree", async function () {
      const gpuResources = await loadGltf(duckDraco);
      const primitive = getPrimitive(gpuResources);
      const positions = getAttribute(
        primitive.attributes,
        VertexAttributeSemantic.POSITION,
      );

      expect(gpuResources.getVertexBuffer(positions)).toBeDefined();
      expect(gpuResources.getQuantization(positions)).toBeDefined();
      expect(positions.quantization).toBeUndefined();
      expect(gpuResources.getIndexDatatype(primitive.indices)).toBeDefined();
      expect(primitive.indices.indexDatatype).toBeUndefined();
    });

    it("keeps the packed layout of retained values without a buffer, without changing the tree", async function () {
      const gpuResources = await loadGltf(boxInstancedInterleaved);
      const instances = gpuResources.components.nodes.find((node) =>
        defined(node.instances),
      ).instances;
      const rotations = getAttribute(
        instances.attributes,
        InstanceAttributeSemantic.ROTATION,
      );

      expect(gpuResources.getVertexBuffer(rotations)).toBeUndefined();
      expect(gpuResources.getTypedArray(rotations)).toBeDefined();
      expect(gpuResources.getVertexLayout(rotations)).toEqual({
        byteOffset: 0,
        byteStride: undefined,
      });
      expect(rotations.byteOffset).toBe(12);
      expect(rotations.byteStride).toBe(44);
    });

    it("throws if a buffer fails to load", async function () {
      const loader = createGltfLoader(triangle);
      await loader.load();
      spyOn(GltfVertexDataLoader.prototype, "load").and.returnValue(
        Promise.reject(new RuntimeError("Failed to load vertex data")),
      );

      const gpuResources = new ModelGpuResources({ modelSource: loader });
      gpuResourcesToDestroy.push(gpuResources);
      await expectAsync(
        waitForLoaderProcess(gpuResources, scene),
      ).toBeRejectedWithError(RuntimeError, /Failed to load vertex data/);
    });

    it("stops processing and releases its loaders once a buffer fails to load", async function () {
      const loader = createGltfLoader(triangle);
      await loader.load();
      spyOn(GltfVertexDataLoader.prototype, "load").and.callFake(() =>
        Promise.reject(new RuntimeError("Failed to load vertex data")),
      );

      const gpuResources = new ModelGpuResources({ modelSource: loader });
      gpuResourcesToDestroy.push(gpuResources);
      await expectAsync(
        waitForLoaderProcess(gpuResources, scene),
      ).toBeRejectedWithError(RuntimeError, /Failed to load vertex data/);

      // Later frames don't report the error again
      for (let i = 0; i < 3; i++) {
        expect(gpuResources.process(scene.frameState)).toBe(false);
      }

      const remainingLoaders = Object.values(ResourceCache.cacheEntries).map(
        (cacheEntry) => cacheEntry.resourceLoader,
      );
      for (const remainingLoader of remainingLoaders) {
        expect(remainingLoader).not.toBeInstanceOf(GltfVertexBufferLoader);
        expect(remainingLoader).not.toBeInstanceOf(GltfVertexDataLoader);
      }
    });

    it("destroys its buffers, releases its loaders, and destroys the model source", async function () {
      const gpuResources = await loadGltf(boxWithPrimitiveOutline);
      const primitive = getPrimitive(gpuResources);
      const outlineBuffer = gpuResources.getVertexBuffer(
        primitive.outlineCoordinates,
      );
      const modelSource = gpuResources._modelSource;
      const cacheKeys = Object.keys(ResourceCache.cacheEntries);
      expect(cacheKeys.length).toBeGreaterThan(0);

      gpuResources.destroy();

      expect(gpuResources.isDestroyed()).toBe(true);
      expect(outlineBuffer.isDestroyed()).toBe(true);
      expect(modelSource.isDestroyed()).toBe(true);
      expect(Object.keys(ResourceCache.cacheEntries).length).toBe(0);
    });
  },
  "WebGL",
);
