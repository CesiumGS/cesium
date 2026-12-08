import { Cartesian3, Matrix4, RuntimeError } from "@cesium/core";
import {
  B3dmLoader,
  B3dmParser,
  GltfLoader,
  Resource,
  ResourceCache,
} from "../../../index.js";
import Cesium3DTilesTester from "../../../../../Specs/Cesium3DTilesTester.js";
import createScene from "../../../../../Specs/createScene.js";
import waitForLoaderProcess from "../../../../../Specs/waitForLoaderProcess.js";

describe(
  "Scene/Model/B3dmLoader",
  function () {
    const withBatchTableUrl =
      "./Data/Cesium3DTiles/Batched/BatchedWithBatchTable/batchedWithBatchTable.b3dm";
    const withBatchTableBinaryUrl =
      "./Data/Cesium3DTiles/Batched/BatchedWithBatchTableBinary/batchedWithBatchTableBinary.b3dm";
    const withoutBatchTableUrl =
      "./Data/Cesium3DTiles/Batched/BatchedWithoutBatchTable/batchedWithoutBatchTable.b3dm";
    const withRtcCenterUrl =
      "./Data/Cesium3DTiles/Batched/BatchedWithRtcCenter/batchedWithRtcCenter.b3dm";
    const withBatchTableHierarchy =
      "./Data/Cesium3DTiles/Hierarchy/BatchTableHierarchy/tile.b3dm";
    const noBatchIdsUrl =
      "Data/Cesium3DTiles/Batched/BatchedNoBatchIds/batchedNoBatchIds.b3dm";

    let scene;
    const b3dmLoaders = [];

    beforeAll(function () {
      scene = createScene();
      // Keep the error from logging to the console when running tests
      spyOn(B3dmParser, "_deprecationWarning");
    });

    afterAll(function () {
      scene.destroyForSpecs();
    });

    afterEach(function () {
      for (let i = 0; i < b3dmLoaders.length; i++) {
        const loader = b3dmLoaders[i];
        if (!loader.isDestroyed()) {
          loader.destroy();
        }
      }
      b3dmLoaders.length = 0;
      ResourceCache.clearForSpecs();
    });

    async function loadB3dmArrayBuffer(resource, arrayBuffer) {
      const loader = new B3dmLoader({
        b3dmResource: resource,
        arrayBuffer: arrayBuffer,
      });
      b3dmLoaders.push(loader);
      await loader.load();
      await waitForLoaderProcess(loader, scene);
      return loader;
    }

    function loadB3dm(b3dmPath) {
      const resource = Resource.createIfNeeded(b3dmPath);

      return Resource.fetchArrayBuffer({
        url: b3dmPath,
      }).then(function (arrayBuffer) {
        return loadB3dmArrayBuffer(resource, arrayBuffer);
      });
    }

    async function expectLoadError(arrayBuffer) {
      const resource = new Resource("http://example.com/test.b3dm");
      await expectAsync(
        loadB3dmArrayBuffer(resource, arrayBuffer),
      ).toBeRejectedWithError(RuntimeError);
    }

    it("releases array buffer when finished loading", function () {
      return loadB3dm(noBatchIdsUrl).then(function (loader) {
        expect(loader.components).toBeDefined();
        expect(loader._arrayBuffer).not.toBeDefined();
      });
    });

    it("loads BatchedNoBatchIds", function () {
      return loadB3dm(noBatchIdsUrl).then(function (loader) {
        const components = loader.components;
        expect(components).toBeDefined();
        const structuralMetadata = components.structuralMetadata;
        expect(structuralMetadata).toBeUndefined();
      });
    });

    it("loads BatchedWithBatchTable", function () {
      return loadB3dm(withBatchTableUrl).then(function (loader) {
        const components = loader.components;
        const structuralMetadata = components.structuralMetadata;
        const propertyTable = structuralMetadata.getPropertyTable(0);
        expect(propertyTable).toBeDefined();
        expect(propertyTable.count).toEqual(10);
        expect(propertyTable.class).toBeDefined();
      });
    });

    it("loads BatchedWithBatchTableBinary", function () {
      return loadB3dm(withBatchTableBinaryUrl).then(function (loader) {
        const components = loader.components;
        const structuralMetadata = components.structuralMetadata;
        const propertyTable = structuralMetadata.getPropertyTable(0);
        expect(propertyTable).toBeDefined();
        expect(propertyTable.count).toEqual(10);
        expect(propertyTable.class).toBeDefined();
      });
    });

    it("loads BatchedWithoutBatchTableUrl", function () {
      return loadB3dm(withoutBatchTableUrl).then(function (loader) {
        const components = loader.components;
        const structuralMetadata = components.structuralMetadata;
        const propertyTable = structuralMetadata.getPropertyTable(0);
        expect(propertyTable).toBeDefined();
        expect(propertyTable.count).toEqual(10);
        expect(propertyTable.class).toBeUndefined();
      });
    });

    it("loads BatchedWithRtcCenterUrl", function () {
      return loadB3dm(withRtcCenterUrl).then(function (loader) {
        const components = loader.components;
        const structuralMetadata = components.structuralMetadata;
        const propertyTable = structuralMetadata.getPropertyTable(0);
        expect(propertyTable).toBeDefined();
        expect(propertyTable.count).toEqual(10);

        expect(loader.components.transform).toEqual(
          Matrix4.fromTranslation(new Cartesian3(0.1, 0.2, 0.3)),
        );
      });
    });

    it("load() combines the transforms and creates the structural metadata", async function () {
      const resource = Resource.createIfNeeded(withRtcCenterUrl);
      const arrayBuffer = await Resource.fetchArrayBuffer({
        url: withRtcCenterUrl,
      });
      const loader = new B3dmLoader({
        b3dmResource: resource,
        arrayBuffer: arrayBuffer,
      });
      b3dmLoaders.push(loader);
      await loader.load();

      const components = loader.components;
      expect(components.structuralMetadata.getPropertyTable(0).count).toBe(10);
      expect(components.transform).toEqual(
        Matrix4.fromTranslation(new Cartesian3(0.1, 0.2, 0.3)),
      );
      expect(loader._arrayBuffer).not.toBeDefined();
    });

    it("loads BatchTableHierarchy", function () {
      return loadB3dm(withBatchTableHierarchy).then(function (loader) {
        const components = loader.components;
        const structuralMetadata = components.structuralMetadata;
        const propertyTable = structuralMetadata.getPropertyTable(0);
        expect(propertyTable).toBeDefined();
        expect(propertyTable.count).toEqual(30);
        expect(propertyTable._batchTableHierarchy).toBeDefined();
      });
    });

    it("throws with invalid version", async function () {
      const arrayBuffer = Cesium3DTilesTester.generateBatchedTileBuffer({
        version: 2,
      });
      await expectLoadError(arrayBuffer);
    });

    it("throws with empty gltf", async function () {
      // Expect to throw DeveloperError in Model due to invalid gltf magic
      const arrayBuffer = Cesium3DTilesTester.generateBatchedTileBuffer();
      await expectLoadError(arrayBuffer);
    });

    it("destroys b3dm loader", function () {
      const unloadGltfLoader = spyOn(
        GltfLoader.prototype,
        "unload",
      ).and.callThrough();

      return loadB3dm(withBatchTableUrl).then(function (loader) {
        expect(loader.components).toBeDefined();
        expect(loader.isDestroyed()).toBe(false);

        loader.destroy();

        expect(loader.components).toBeUndefined();
        expect(loader.isDestroyed()).toBe(true);

        expect(unloadGltfLoader.calls.count()).toBe(1);
      });
    });
  },
  "WebGL",
);
