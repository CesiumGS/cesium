import { RuntimeError, defined } from "@cesium/core";
import {
  GltfImageLoader,
  GltfJsonLoader,
  GltfSource,
  GltfTextureLoader,
  GltfVertexBufferLoader,
  GltfVertexDataLoader,
  I3dmLoader,
  InstanceAttributeSemantic,
  ModelGpuResources,
  Resource,
  ResourceCache,
  Texture,
  VertexAttributeSemantic,
} from "../../../index.js";
import createScene from "../../../../../Specs/createScene.js";
import pollToPromise from "../../../../../Specs/pollToPromise.js";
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
    const boxTextured =
      "./Data/Models/glTF-2.0/BoxTextured/glTF/BoxTextured.gltf";
    const microcosm = "./Data/Models/glTF-2.0/Microcosm/glTF/microcosm.gltf";
    const boomBox = "./Data/Models/glTF-2.0/BoomBox/glTF/BoomBox.gltf";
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

    function createGltfSource(gltfPath, incrementallyLoadTextures) {
      return new GltfSource({
        gltfResource: new Resource({
          url: gltfPath,
        }),
        incrementallyLoadTextures: incrementallyLoadTextures ?? false,
      });
    }

    async function loadGltf(gltfPath, options, targetScene) {
      const gpuResources = await loadModelGpuResources(
        createGltfSource(gltfPath),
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
      const loader = createGltfSource(triangle);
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

      loader.unload();
      expect(cacheEntry.referenceCount).toBe(1);

      await waitForLoaderProcess(gpuResources, scene);

      // The GPU resources and the vertex buffer loader released their
      // references once they were done
      expect(cacheEntry.referenceCount).toBe(0);
      expect(vertexDataLoader.isDestroyed()).toBe(true);
      expect(gpuResources.getTypedArray(positions)).toBeDefined();
    });

    it("creates buffers from values held in memory, leaving them in the tree until the source unloads", async function () {
      const loader = createGltfSource(boxWithPrimitiveOutline);
      await loader.load();
      const first = new ModelGpuResources({ modelSource: loader });
      gpuResourcesToDestroy.push(first);
      await waitForLoaderProcess(first, scene);

      const primitive = getPrimitive(first);
      const outlineCoordinates = primitive.outlineCoordinates;
      expect(first.getVertexBuffer(outlineCoordinates)).toBeDefined();
      expect(first.getTypedArray(outlineCoordinates)).toBeUndefined();
      expect(first.getIndexBuffer(primitive.indices)).toBeDefined();
      expect(outlineCoordinates.typedArray).toBeDefined();
      expect(primitive.indices.typedArray).toBeDefined();

      // A second one constructed from the same source creates its buffers
      // after the source unloads
      const second = new ModelGpuResources({ modelSource: loader });
      gpuResourcesToDestroy.push(second);
      loader.unload();
      expect(outlineCoordinates.typedArray).toBeUndefined();
      expect(primitive.indices.typedArray).toBeUndefined();

      await waitForLoaderProcess(second, scene);
      expect(second.getVertexBuffer(outlineCoordinates)).toBeDefined();
      expect(second.getIndexBuffer(primitive.indices)).toBeDefined();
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
      const loader = createGltfSource(triangle);
      await loader.load();
      spyOn(GltfVertexDataLoader.prototype, "load").and.returnValue(
        Promise.reject(new RuntimeError("Failed to load vertex data")),
      );

      const gpuResources = new ModelGpuResources({ modelSource: loader });
      loader.unload();
      gpuResourcesToDestroy.push(gpuResources);
      await expectAsync(
        waitForLoaderProcess(gpuResources, scene),
      ).toBeRejectedWithError(RuntimeError, /Failed to load vertex data/);
    });

    it("stops processing and releases its loaders once a buffer fails to load", async function () {
      const loader = createGltfSource(triangle);
      await loader.load();
      spyOn(GltfVertexDataLoader.prototype, "load").and.callFake(() =>
        Promise.reject(new RuntimeError("Failed to load vertex data")),
      );

      const gpuResources = new ModelGpuResources({ modelSource: loader });
      loader.unload();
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

    it("creates material textures before it's ready", async function () {
      const gpuResources = await loadGltf(boxTextured);
      const material = getPrimitive(gpuResources).material;
      const textureReader = material.metallicRoughness.baseColorTexture;

      expect(gpuResources.getTexture(textureReader)).toBeInstanceOf(Texture);
      expect(gpuResources.incrementallyLoadTextures).toBe(false);
      expect(gpuResources.texturesLoaded).toBe(true);
    });

    async function createIncrementalGpuResources(gltfPath) {
      const loader = createGltfSource(gltfPath, true);
      await loader.load();
      const gpuResources = new ModelGpuResources({ modelSource: loader });
      loader.unload();
      gpuResourcesToDestroy.push(gpuResources);
      return gpuResources;
    }

    it("becomes ready before material textures load incrementally", async function () {
      let resolveImage;
      spyOn(Resource.prototype, "fetchImage").and.returnValue(
        new Promise(function (resolve) {
          resolveImage = resolve;
        }),
      );

      const gpuResources = await createIncrementalGpuResources(boxTextured);
      expect(gpuResources.incrementallyLoadTextures).toBe(true);
      await waitForLoaderProcess(gpuResources, scene);

      const material = getPrimitive(gpuResources).material;
      const textureReader = material.metallicRoughness.baseColorTexture;
      expect(gpuResources.texturesLoaded).toBe(false);
      expect(gpuResources.getTexture(textureReader)).toBeUndefined();

      const image = new Image();
      image.src =
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
      resolveImage(image);

      await pollToPromise(function () {
        gpuResources.process(scene.frameState);
        return gpuResources.texturesLoaded;
      });
      expect(gpuResources.getTexture(textureReader)).toBeInstanceOf(Texture);
    });

    it("throws one TextureError for textures that fail to load together incrementally, and continues loading", async function () {
      spyOn(Resource.prototype, "fetchImage").and.callFake(function () {
        return Promise.reject(new Error("404 Not Found"));
      });

      const gpuResources = await createIncrementalGpuResources(boomBox);

      let textureError;
      await pollToPromise(function () {
        try {
          gpuResources.process(scene.frameState);
        } catch (error) {
          textureError = error;
        }
        return defined(textureError);
      });

      // The metallic roughness and occlusion textures are the same texture,
      // so four textures fail
      expect(textureError).toBeInstanceOf(RuntimeError);
      expect(textureError.name).toBe("TextureError");
      expect(textureError.message).toContain("Failed to load 4 glTF textures");
      const failedImages = [
        ...textureError.message.matchAll(/Failed to load image: (.*)/g),
      ].map((match) => match[1]);
      expect(failedImages.sort()).toEqual([
        "BoomBox_baseColor.png",
        "BoomBox_emissive.png",
        "BoomBox_normal.png",
        "BoomBox_occlusionRoughnessMetallic.png",
      ]);

      // Later frames report no more errors
      await waitForLoaderProcess(gpuResources, scene);
      for (let i = 0; i < 3; i++) {
        gpuResources.process(scene.frameState);
      }
      expect(gpuResources.texturesLoaded).toBe(false);
    });

    it("loads the other textures when one fails to load incrementally", async function () {
      const image = new Image();
      image.src =
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
      await image.decode();

      spyOn(Resource.prototype, "fetchImage").and.callFake(function () {
        if (this.url.includes("BoomBox_baseColor.png")) {
          return Promise.reject(new Error("404 Not Found"));
        }
        return Promise.resolve(image);
      });

      const gpuResources = await createIncrementalGpuResources(boomBox);
      const material = getPrimitive(gpuResources).material;
      const { baseColorTexture, metallicRoughnessTexture } =
        material.metallicRoughness;
      const otherTextures = [
        metallicRoughnessTexture,
        material.normalTexture,
        material.occlusionTexture,
        material.emissiveTexture,
      ];

      const textureErrors = [];
      await pollToPromise(function () {
        try {
          gpuResources.process(scene.frameState);
        } catch (error) {
          textureErrors.push(error);
        }
        return (
          textureErrors.length > 0 &&
          otherTextures.every((textureReader) =>
            defined(gpuResources.getTexture(textureReader)),
          )
        );
      });

      expect(gpuResources.getTexture(baseColorTexture)).toBeUndefined();
      expect(textureErrors.length).toBe(1);
      expect(textureErrors[0].name).toBe("TextureError");
      expect(textureErrors[0].message).toBe(
        "Failed to load glTF texture\nFailed to load texture\nFailed to load image: BoomBox_baseColor.png\n404 Not Found",
      );
    });

    it("throws if a structural metadata texture fails to load, even when textures load incrementally", async function () {
      const fetchImage = Resource.prototype.fetchImage;
      spyOn(Resource.prototype, "fetchImage").and.callFake(function (options) {
        // Only the property texture uses this image
        if (this.url.includes("vegetation.png")) {
          return Promise.reject(new Error("404 Not Found"));
        }
        return fetchImage.call(this, options);
      });

      const gpuResources = await createIncrementalGpuResources(microcosm);
      await expectAsync(
        waitForLoaderProcess(gpuResources, scene),
      ).toBeRejectedWithError(
        RuntimeError,
        "Failed to load structural metadata\nFailed to load texture\nFailed to load image: vegetation.png\n404 Not Found",
      );
    });

    it("throws if a needed texture fails to load", async function () {
      spyOn(Resource.prototype, "fetchImage").and.callFake(function () {
        return Promise.reject(new Error("404 Not Found"));
      });

      const loader = createGltfSource(boxTextured);
      await loader.load();
      const gpuResources = new ModelGpuResources({ modelSource: loader });
      loader.unload();
      gpuResourcesToDestroy.push(gpuResources);

      await expectAsync(
        waitForLoaderProcess(gpuResources, scene),
      ).toBeRejectedWithError(
        RuntimeError,
        "Failed to load texture\nFailed to load image: CesiumLogoFlat.png\n404 Not Found",
      );

      // Later frames don't report the error again
      for (let i = 0; i < 3; i++) {
        expect(gpuResources.process(scene.frameState)).toBe(false);
      }

      const remainingLoaders = Object.values(ResourceCache.cacheEntries).map(
        (cacheEntry) => cacheEntry.resourceLoader,
      );
      for (const remainingLoader of remainingLoaders) {
        expect(remainingLoader).not.toBeInstanceOf(GltfTextureLoader);
        expect(remainingLoader).not.toBeInstanceOf(GltfVertexBufferLoader);
      }
    });

    it("creates metadata textures before it's ready, even when textures load incrementally", async function () {
      const gpuResources = await createIncrementalGpuResources(microcosm);
      await waitForLoaderProcess(gpuResources, scene);

      const structuralMetadata = gpuResources.components.structuralMetadata;
      const propertyTable = structuralMetadata.getPropertyTable(0);
      const propertyTableTexture =
        gpuResources.getPropertyTableTexture(propertyTable);
      expect(propertyTableTexture).toBeInstanceOf(Texture);
      expect(propertyTableTexture.width).toBe(256);

      const vegetationReader = structuralMetadata
        .getPropertyTexture(0)
        .getProperty("vegetationDensity").textureReader;
      expect(gpuResources.getTexture(vegetationReader)).toBeInstanceOf(Texture);
    });

    it("releases the image loaders of metadata textures once the textures are created", async function () {
      const gpuResources = await loadGltf(microcosm);
      const vegetationReader = gpuResources.components.structuralMetadata
        .getPropertyTexture(0)
        .getProperty("vegetationDensity").textureReader;
      expect(gpuResources.getTexture(vegetationReader)).toBeInstanceOf(Texture);

      const imageLoaders = Object.values(ResourceCache.cacheEntries).filter(
        (cacheEntry) => cacheEntry.resourceLoader instanceof GltfImageLoader,
      );
      expect(imageLoaders.length).toBe(0);
    });

    it("destroys its textures", async function () {
      const gpuResources = await loadGltf(microcosm);
      const propertyTable =
        gpuResources.components.structuralMetadata.getPropertyTable(0);
      const propertyTableTexture =
        gpuResources.getPropertyTableTexture(propertyTable);

      gpuResources.destroy();

      expect(propertyTableTexture.isDestroyed()).toBe(true);
      expect(Object.keys(ResourceCache.cacheEntries).length).toBe(0);
    });

    it("destroys its buffers and releases its loaders", async function () {
      const gpuResources = await loadGltf(boxWithPrimitiveOutline);
      const primitive = getPrimitive(gpuResources);
      const outlineBuffer = gpuResources.getVertexBuffer(
        primitive.outlineCoordinates,
      );
      gpuResources.destroy();

      expect(gpuResources.isDestroyed()).toBe(true);
      expect(outlineBuffer.isDestroyed()).toBe(true);
      expect(Object.keys(ResourceCache.cacheEntries).length).toBe(0);
    });

    function hasCachedGltfJson() {
      return Object.values(ResourceCache.cacheEntries).some(
        (cacheEntry) => cacheEntry.resourceLoader instanceof GltfJsonLoader,
      );
    }

    async function createGpuResourcesWithReleaseGltfJson(releaseGltfJson) {
      const loader = new GltfSource({
        gltfResource: new Resource({
          url: triangle,
        }),
        releaseGltfJson: releaseGltfJson,
      });
      await loader.load();
      const gpuResources = new ModelGpuResources({ modelSource: loader });
      loader.unload();
      gpuResourcesToDestroy.push(gpuResources);
      return gpuResources;
    }

    it("keeps the glTF JSON cached until it's destroyed", async function () {
      const gpuResources = await createGpuResourcesWithReleaseGltfJson(false);
      expect(hasCachedGltfJson()).toBe(true);

      gpuResources.destroy();
      expect(hasCachedGltfJson()).toBe(false);
    });

    it("doesn't keep the glTF JSON cached when releaseGltfJson is true", async function () {
      await createGpuResourcesWithReleaseGltfJson(true);
      expect(hasCachedGltfJson()).toBe(false);
    });
  },
  "WebGL",
);
