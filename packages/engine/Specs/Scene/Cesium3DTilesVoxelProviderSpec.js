import {
  Cartesian3,
  Ellipsoid,
  Math as CesiumMath,
  Matrix4,
  RuntimeError,
  clone,
} from "@cesium/core";
import {
  Cesium3DTilesVoxelProvider,
  GltfJsonLoader,
  MetadataComponentType,
  MetadataType,
  Resource,
  ResourceCache,
  VoxelProvider,
  VoxelShapeType,
} from "../../index.js";
import generateJsonBuffer from "../../../../Specs/generateJsonBuffer.js";

describe("Scene/Cesium3DTilesVoxelProvider", function () {
  afterEach(function () {
    ResourceCache.clearForSpecs();
  });

  it("conforms to VoxelProvider interface", function () {
    expect(Cesium3DTilesVoxelProvider).toConformToInterface(VoxelProvider);
  });

  it("fromUrl creates a voxel provider", async function () {
    const url = "./Data/Cesium3DTiles/Voxel/VoxelEllipsoid3DTiles/tileset.json";
    const provider = await Cesium3DTilesVoxelProvider.fromUrl(url);

    expect(provider).toBeInstanceOf(Cesium3DTilesVoxelProvider);
    expect(provider.globalTransform).toEqual(Matrix4.IDENTITY);
    expect(provider.shapeTransform).toEqualEpsilon(
      Matrix4.fromScale(Ellipsoid.WGS84.radii),
      CesiumMath.EPSILON10,
    );
    expect(provider.shape).toEqual(VoxelShapeType.ELLIPSOID);
    expect(provider.minBounds).toEqual(new Cartesian3(0.0, 0.0, -1.0));
    expect(provider.maxBounds).toEqual(new Cartesian3(1.0, 1.0, 500000.0));
    expect(provider.dimensions).toEqual(new Cartesian3(2, 2, 2));
    expect(provider.paddingBefore).toEqual(Cartesian3.ZERO);
    expect(provider.paddingAfter).toEqual(Cartesian3.ZERO);
    expect(provider.names).toEqual(["a"]);
    expect(provider.types).toEqual([MetadataType.SCALAR]);
    expect(provider.componentTypes).toEqual([MetadataComponentType.FLOAT32]);
    expect(provider.minimumValues).toEqual([[0]]);
    expect(provider.maximumValues).toEqual([[1]]);
  });

  it("fromUrl creates a voxel provider from a 3D Tiles 2.0 tileset", async function () {
    const url =
      "./Data/Cesium3DTiles/Voxel/VoxelBox3DTiles2/voxels.tileset.gltf";
    const provider = await Cesium3DTilesVoxelProvider.fromUrl(url);

    expect(provider).toBeInstanceOf(Cesium3DTilesVoxelProvider);
    expect(provider.shape).toEqual(VoxelShapeType.BOX);
    expect(provider.dimensions).toEqual(new Cartesian3(2, 4, 3));
    expect(provider.names).toEqual(["a"]);
    expect(provider.types).toEqual([MetadataType.VEC4]);
    expect(provider.componentTypes).toEqual([MetadataComponentType.FLOAT32]);
  });

  describe("fromUrl validates the metadata schema", function () {
    const url = "./Data/Cesium3DTiles/Voxel/VoxelEllipsoid3DTiles/tileset.json";
    let validTilesetJson;

    beforeAll(async function () {
      validTilesetJson = await Resource.fetchJson({ url });
    });

    function createTilesetJson(schemaClasses) {
      const tilesetJson = clone(validTilesetJson, true);
      delete tilesetJson.schemaUri;
      // The statistics only describe property "a" from the original schema
      delete tilesetJson.statistics;
      tilesetJson.schema = { id: "voxel", classes: schemaClasses };
      return tilesetJson;
    }

    // The test data only has valid schemas, so replace the fetched tileset
    // JSON with one whose schema exercises the error handling
    function fromTilesetJson(tilesetJson) {
      spyOn(Resource.prototype, "fetchJson").and.returnValue(
        Promise.resolve(tilesetJson),
      );
      return Cesium3DTilesVoxelProvider.fromUrl(url);
    }

    it("accepts supported types and component types", async function () {
      const tilesetJson = createTilesetJson({
        voxel: {
          properties: {
            a: { type: "SCALAR", componentType: "UINT8" },
            b: { type: "VEC2", componentType: "FLOAT32" },
            c: { type: "VEC3", componentType: "FLOAT64" },
            d: { type: "VEC4", componentType: "FLOAT32" },
          },
        },
      });
      const provider = await fromTilesetJson(tilesetJson);
      expect(provider.types).toEqual([
        MetadataType.SCALAR,
        MetadataType.VEC2,
        MetadataType.VEC3,
        MetadataType.VEC4,
      ]);
    });

    it("throws if the voxel class is missing", async function () {
      const tilesetJson = createTilesetJson({});
      await expectAsync(fromTilesetJson(tilesetJson)).toBeRejectedWithError(
        RuntimeError,
        "Tileset does not contain any voxel metadata properties.",
      );
    });

    it("throws if the voxel class has no properties", async function () {
      const tilesetJson = createTilesetJson({ voxel: { properties: {} } });
      await expectAsync(fromTilesetJson(tilesetJson)).toBeRejectedWithError(
        RuntimeError,
        "Tileset does not contain any voxel metadata properties.",
      );
    });

    it("throws for an unsupported matrix type", async function () {
      const tilesetJson = createTilesetJson({
        voxel: {
          properties: { a: { type: "MAT3", componentType: "FLOAT32" } },
        },
      });
      await expectAsync(fromTilesetJson(tilesetJson)).toBeRejectedWithError(
        RuntimeError,
        /Unsupported voxel metadata type MAT3/,
      );
    });

    it("throws for an unsupported non-numeric type", async function () {
      const tilesetJson = createTilesetJson({
        voxel: { properties: { a: { type: "BOOLEAN" } } },
      });
      await expectAsync(fromTilesetJson(tilesetJson)).toBeRejectedWithError(
        RuntimeError,
        /Unsupported voxel metadata type BOOLEAN/,
      );
    });

    it("throws for an unsupported component type", async function () {
      const tilesetJson = createTilesetJson({
        voxel: {
          properties: { a: { type: "SCALAR", componentType: "INT16" } },
        },
      });
      await expectAsync(fromTilesetJson(tilesetJson)).toBeRejectedWithError(
        RuntimeError,
        /Unsupported voxel metadata component type INT16/,
      );
    });
  });

  it("requestData works for root tile of ellipsoid tileset", async function () {
    const url = "./Data/Cesium3DTiles/Voxel/VoxelEllipsoid3DTiles/tileset.json";
    const provider = await Cesium3DTilesVoxelProvider.fromUrl(url);

    const { metadata } = await provider.requestData();
    expect(metadata.length).toEqual(1);

    const { x, y, z } = provider.dimensions;
    const voxelCount = x * y * z;
    const componentCount = MetadataType.getComponentCount(provider.types[0]);
    const expectedLength = voxelCount * componentCount;
    expect(metadata[0].length).toEqual(expectedLength);
  });

  it("requestData works for root tile of box tileset", async function () {
    const url = "./Data/Cesium3DTiles/Voxel/VoxelBox3DTiles/tileset.json";
    const provider = await Cesium3DTilesVoxelProvider.fromUrl(url);

    const { metadata } = await provider.requestData();
    expect(metadata.length).toEqual(1);

    const { x, y, z } = provider.dimensions;
    const voxelCount = x * y * z;
    const componentCount = MetadataType.getComponentCount(provider.types[0]);
    const expectedLength = voxelCount * componentCount;
    expect(metadata[0].length).toEqual(expectedLength);
  });

  it("requestData works for root tile of cylinder tileset", async function () {
    const url = "./Data/Cesium3DTiles/Voxel/VoxelCylinder3DTiles/tileset.json";
    const provider = await Cesium3DTilesVoxelProvider.fromUrl(url);

    const { metadata } = await provider.requestData();
    expect(metadata.length).toEqual(1);

    const { x, y, z } = provider.dimensions;
    const voxelCount = x * y * z;
    const componentCount = MetadataType.getComponentCount(provider.types[0]);
    const expectedLength = voxelCount * componentCount;
    expect(metadata[0].length).toEqual(expectedLength);
  });

  it("requestData loads multiple attributes correctly", async function () {
    const url =
      "./Data/Cesium3DTiles/Voxel/VoxelMultiAttribute3DTiles/tileset.json";
    const provider = await Cesium3DTilesVoxelProvider.fromUrl(url);

    const { metadata } = await provider.requestData();
    expect(metadata.length).toBe(3);
    expect(metadata[0][0]).toBe(0.0);
    expect(metadata[1][0]).toBe(0.5);
    expect(metadata[2][0]).toBe(1.0);

    // The metadata are views of the glTF's buffer, not copies
    const { buffer } = metadata[0];
    expect(buffer.byteLength).toBe(96);
    expect(metadata[1].buffer).toBe(buffer);
    expect(metadata[2].buffer).toBe(buffer);
  });

  it("requestData separates interleaved attributes", async function () {
    const directory = "./Data/Cesium3DTiles/Voxel/VoxelMultiAttribute3DTiles";
    const provider = await Cesium3DTilesVoxelProvider.fromUrl(
      `${directory}/tileset.json`,
    );

    // Interleave the values of _c, _b, and _a, in that order
    const interleaved = new Float32Array(24);
    for (let i = 0; i < 8; i++) {
      interleaved.set([i, 10 + i, 20 + i], 3 * i);
    }
    const base64 = btoa(
      String.fromCharCode(...new Uint8Array(interleaved.buffer)),
    );
    const gltf = await Resource.fetchJson({
      url: `${directory}/tiles/0/0/0/0.gltf`,
    });
    gltf.buffers[0].uri = `data:application/octet-stream;base64,${base64}`;
    gltf.bufferViews = [
      { buffer: 0, byteLength: 96, byteStride: 12, target: 34962 },
    ];
    for (let i = 0; i < 3; i++) {
      gltf.accessors[i].bufferView = 0;
      gltf.accessors[i].byteOffset = 4 * i;
    }
    spyOn(GltfJsonLoader.prototype, "_fetchGltf").and.returnValue(
      Promise.resolve(generateJsonBuffer(gltf).buffer),
    );

    const { metadata } = await provider.requestData();
    expect(metadata).toEqual([
      new Float32Array([20, 21, 22, 23, 24, 25, 26, 27]),
      new Float32Array([10, 11, 12, 13, 14, 15, 16, 17]),
      new Float32Array([0, 1, 2, 3, 4, 5, 6, 7]),
    ]);
  });

  it("requestData rejects if attribute values fail to load", async function () {
    const url = "./Data/Cesium3DTiles/Voxel/VoxelBox3DTiles/tileset.json";
    const provider = await Cesium3DTilesVoxelProvider.fromUrl(url);

    const fetchArrayBuffer = Resource.prototype.fetchArrayBuffer;
    spyOn(Resource.prototype, "fetchArrayBuffer").and.callFake(function () {
      if (this.url.includes("a.bin")) {
        return Promise.reject(new Error("404 Not Found"));
      }
      return fetchArrayBuffer.call(this);
    });

    await expectAsync(provider.requestData()).toBeRejectedWithError(
      RuntimeError,
      /^Failed to load vertex data\n/,
    );
  });
});
