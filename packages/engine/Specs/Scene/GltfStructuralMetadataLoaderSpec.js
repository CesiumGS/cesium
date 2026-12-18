import { RuntimeError, clone } from "@cesium/core";
import {
  GltfBufferViewLoader,
  GltfImageLoader,
  GltfStructuralMetadataLoader,
  MetadataSchemaLoader,
  Resource,
  ResourceCache,
} from "../../index.js";
import MetadataTester from "../../../../Specs/MetadataTester.js";

describe(
  "Scene/GltfStructuralMetadataLoader",
  function () {
    if (!MetadataTester.isSupported()) {
      return;
    }

    const image = new Image();
    image.src =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";

    const gltfUri = "https://example.com/model.glb";
    const gltfResource = new Resource({
      url: gltfUri,
    });

    const schemaJson = {
      classes: {
        building: {
          properties: {
            name: {
              type: "STRING",
            },
            height: {
              type: "SCALAR",
              componentType: "FLOAT64",
            },
          },
        },
        tree: {
          properties: {
            species: {
              type: "STRING",
              array: true,
            },
          },
        },
        map: {
          properties: {
            color: {
              type: "SCALAR",
              componentType: "UINT8",
              array: true,
              count: 3,
            },
            intensity: {
              type: "SCALAR",
              componentType: "UINT8",
            },
          },
        },
        ortho: {
          properties: {
            vegetation: {
              type: "SCALAR",
              componentType: "UINT8",
              normalized: true,
            },
          },
        },
      },
    };

    const results = MetadataTester.createGltf({
      schema: schemaJson,
      propertyTables: [
        {
          name: "Buildings",
          class: "building",
          properties: {
            name: ["House", "Hospital"],
            height: [10.0, 20.0],
          },
        },
        {
          name: "Trees",
          class: "tree",
          properties: {
            species: [["Sparrow", "Squirrel"], ["Crow"]],
          },
        },
      ],
      images: [
        {
          uri: "map.png",
        },
        {
          uri: "ortho.png",
        },
      ],
      textures: [
        {
          source: 0,
        },
        {
          source: 1,
        },
      ],
      propertyTextures: [
        {
          name: "Map",
          class: "map",
          properties: {
            color: {
              channels: [0, 1, 2],
              index: 0,
              texCoord: 0,
            },
            intensity: {
              channels: [3],
              index: 0,
              texCoord: 0,
            },
          },
        },
        {
          name: "Ortho",
          class: "ortho",
          properties: {
            vegetation: {
              channels: [0],
              index: 1,
              texCoord: 1,
            },
          },
        },
      ],
    });

    const gltf = results.gltf;
    const extension = gltf.extensions.EXT_structural_metadata;
    const buffer = results.buffer.buffer;

    const gltfSchemaUri = clone(gltf, true);
    const extensionSchemaUri = gltfSchemaUri.extensions.EXT_structural_metadata;
    extensionSchemaUri.schemaUri = "schema.json";
    delete extensionSchemaUri.schema;

    afterEach(function () {
      ResourceCache.clearForSpecs();
    });

    it("throws if gltf is undefined", function () {
      expect(function () {
        return new GltfStructuralMetadataLoader({
          gltf: undefined,
          extension: extension,
          gltfResource: gltfResource,
          baseResource: gltfResource,
        });
      }).toThrowDeveloperError();
    });

    it("throws if neither extension nor extensionLegacy is defined", function () {
      expect(function () {
        return new GltfStructuralMetadataLoader({
          gltf: gltf,
          extension: undefined,
          extensionLegacy: undefined,
          gltfResource: gltfResource,
          baseResource: gltfResource,
        });
      }).toThrowDeveloperError();
    });

    it("throws if gltfResource is undefined", function () {
      expect(function () {
        return new GltfStructuralMetadataLoader({
          gltf: gltf,
          extension: extension,
          gltfResource: undefined,
          baseResource: gltfResource,
        });
      }).toThrowDeveloperError();
    });

    it("throws if baseResource is undefined", function () {
      expect(function () {
        return new GltfStructuralMetadataLoader({
          gltf: gltf,
          extension: extension,
          gltfResource: gltfResource,
          baseResource: undefined,
        });
      }).toThrowDeveloperError();
    });

    it("load throws if buffer view fails to load", async function () {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.callFake(function () {
        const error = new Error("404 Not Found");
        return Promise.reject(error);
      });

      spyOn(Resource.prototype, "fetchImage").and.returnValue(
        Promise.resolve(image),
      );

      const structuralMetadataLoader = new GltfStructuralMetadataLoader({
        gltf: gltf,
        extension: extension,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      });

      await expectAsync(structuralMetadataLoader.load()).toBeRejectedWithError(
        RuntimeError,
        "Failed to load structural metadata\nFailed to load buffer view\nFailed to load external buffer: https://example.com/external.bin\n404 Not Found",
      );
    });

    it("load throws if external schema fails to load", async function () {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
        Promise.resolve(buffer),
      );

      spyOn(Resource.prototype, "fetchImage").and.returnValue(
        Promise.resolve(image),
      );

      spyOn(Resource.prototype, "fetchJson").and.callFake(function () {
        const error = new Error("404 Not Found");
        return Promise.reject(error);
      });

      const structuralMetadataLoader = new GltfStructuralMetadataLoader({
        gltf: gltfSchemaUri,
        extension: extensionSchemaUri,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      });

      await expectAsync(structuralMetadataLoader.load()).toBeRejectedWithError(
        RuntimeError,
        "Failed to load structural metadata\nFailed to load schema: https://example.com/schema.json\n404 Not Found",
      );
    });

    it("loads structural metadata", async function () {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
        Promise.resolve(buffer),
      );

      spyOn(Resource.prototype, "fetchImage").and.returnValue(
        Promise.resolve(image),
      );

      const structuralMetadataLoader = new GltfStructuralMetadataLoader({
        gltf: gltf,
        extension: extension,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      });

      await structuralMetadataLoader.load();

      const structuralMetadata = structuralMetadataLoader.structuralMetadata;
      const buildingsTable = structuralMetadata.getPropertyTable(0);
      expect(buildingsTable.id).toBe(0);
      const treesTable = structuralMetadata.getPropertyTable(1);
      expect(treesTable.id).toBe(1);

      const mapTexture = structuralMetadata.getPropertyTexture(0);
      expect(mapTexture.id).toBe(0);
      const orthoTexture = structuralMetadata.getPropertyTexture(1);
      expect(orthoTexture.id).toBe(1);

      expect(buildingsTable.getProperty(0, "name")).toBe("House");
      expect(buildingsTable.getProperty(1, "name")).toBe("Hospital");
      expect(treesTable.getProperty(0, "species")).toEqual([
        "Sparrow",
        "Squirrel",
      ]);
      expect(treesTable.getProperty(1, "species")).toEqual(["Crow"]);

      const colorProperty = mapTexture.getProperty("color");
      const intensityProperty = mapTexture.getProperty("intensity");
      const vegetationProperty = orthoTexture.getProperty("vegetation");

      const colorImageLoader = colorProperty.textureReader.imageLoader;
      expect(colorImageLoader).toBeInstanceOf(GltfImageLoader);
      expect(colorImageLoader).toBe(
        intensityProperty.textureReader.imageLoader,
      );
      expect(colorProperty.textureReader.texture).toBeUndefined();

      const vegetationImageLoader =
        vegetationProperty.textureReader.imageLoader;
      expect(vegetationImageLoader).toBeInstanceOf(GltfImageLoader);
      expect(vegetationImageLoader).not.toBe(colorImageLoader);

      expect(Object.keys(structuralMetadata.schema.classes).sort()).toEqual([
        "building",
        "map",
        "ortho",
        "tree",
      ]);
    });

    it("loads structural metadata with external schema", async function () {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
        Promise.resolve(buffer),
      );

      spyOn(Resource.prototype, "fetchImage").and.returnValue(
        Promise.resolve(image),
      );

      spyOn(Resource.prototype, "fetchJson").and.returnValue(
        Promise.resolve(schemaJson),
      );

      const structuralMetadataLoader = new GltfStructuralMetadataLoader({
        gltf: gltfSchemaUri,
        extension: extensionSchemaUri,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      });

      await structuralMetadataLoader.load();

      const structuralMetadata = structuralMetadataLoader.structuralMetadata;
      expect(Object.keys(structuralMetadata.schema.classes).sort()).toEqual([
        "building",
        "map",
        "ortho",
        "tree",
      ]);
    });

    it("destroys structural metadata", async function () {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
        Promise.resolve(buffer),
      );

      spyOn(Resource.prototype, "fetchImage").and.returnValue(
        Promise.resolve(image),
      );

      spyOn(Resource.prototype, "fetchJson").and.returnValue(
        Promise.resolve(schemaJson),
      );

      const destroyBufferView = spyOn(
        GltfBufferViewLoader.prototype,
        "destroy",
      ).and.callThrough();

      const destroyImage = spyOn(
        GltfImageLoader.prototype,
        "destroy",
      ).and.callThrough();

      const destroySchema = spyOn(
        MetadataSchemaLoader.prototype,
        "destroy",
      ).and.callThrough();

      const structuralMetadataLoader = new GltfStructuralMetadataLoader({
        gltf: gltf,
        extension: extension,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      });

      await structuralMetadataLoader.load();

      expect(structuralMetadataLoader.structuralMetadata).toBeDefined();
      expect(structuralMetadataLoader.isDestroyed()).toBe(false);

      structuralMetadataLoader.destroy();

      expect(structuralMetadataLoader.structuralMetadata).not.toBeDefined();
      expect(structuralMetadataLoader.isDestroyed()).toBe(true);

      expect(destroyBufferView.calls.count()).toBe(6);
      expect(destroyImage.calls.count()).toBe(2);
      expect(destroySchema.calls.count()).toBe(1);
    });

    async function resolveAfterDestroy(rejectPromise) {
      spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
        Promise.resolve(buffer),
      );
      spyOn(Resource.prototype, "fetchImage").and.returnValue(
        Promise.resolve(image),
      );
      spyOn(Resource.prototype, "fetchJson").and.callFake(() =>
        rejectPromise
          ? Promise.reject(new Error(""))
          : Promise.resolve(schemaJson),
      );

      const destroyBufferView = spyOn(
        GltfBufferViewLoader.prototype,
        "destroy",
      ).and.callThrough();
      const destroyImage = spyOn(
        GltfImageLoader.prototype,
        "destroy",
      ).and.callThrough();
      const destroySchema = spyOn(
        MetadataSchemaLoader.prototype,
        "destroy",
      ).and.callThrough();

      const structuralMetadataLoader = new GltfStructuralMetadataLoader({
        gltf: gltfSchemaUri,
        extension: extensionSchemaUri,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      });
      expect(structuralMetadataLoader.structuralMetadata).not.toBeDefined();
      const promise = structuralMetadataLoader.load();
      structuralMetadataLoader.destroy();

      expect(structuralMetadataLoader.structuralMetadata).not.toBeDefined();
      expect(structuralMetadataLoader.isDestroyed()).toBe(true);

      expect(destroyBufferView.calls.count()).toBe(6);
      expect(destroyImage.calls.count()).toBe(2);
      expect(destroySchema.calls.count()).toBe(1);
      await expectAsync(promise).toBeResolved();
    }

    it("handles resolving resources after destroy", function () {
      return resolveAfterDestroy(false);
    });

    it("handles rejecting resources after destroy", function () {
      return resolveAfterDestroy(true);
    });
  },
  "WebGL",
);
