import GltfSpzLoader, {
  estimateSpzMemoryBytes,
  getSpzInfoFromGltf,
} from "../../Source/Scene/GltfSpzLoader.js";

describe("Scene/GltfSpzLoader", function () {
  it("derives point count and spherical harmonics degree from glTF JSON", function () {
    const gltf = {
      accessors: [
        {
          count: 4913000,
        },
      ],
    };

    const primitive = {
      attributes: {
        POSITION: 0,
        _SH_DEGREE_1_COEF_0: 1,
        _SH_DEGREE_3_COEF_0: 2,
      },
    };

    expect(getSpzInfoFromGltf(gltf, primitive)).toEqual({
      numPoints: 4913000,
      shDegree: 3,
    });
  });

  it("returns undefined when glTF metadata needed for the estimate is missing", function () {
    const gltf = {
      accessors: [],
    };

    const primitive = {
      attributes: {},
    };

    expect(getSpzInfoFromGltf(gltf, primitive)).toBeUndefined();
  });

  it("estimates SPZ decode memory usage", function () {
    expect(estimateSpzMemoryBytes(4913000, 3)).toBe(2318936000);
  });

  it("loads and decodes the bufferView specified by the SPZ extension", async function () {
    const gltf = {};
    const primitive = {};
    const spz = {
      bufferView: 1,
    };
    const gltfResource = {};
    const baseResource = {};
    // A gzipped SPZ (version 2) with one point, all attributes zero
    const spzBytes = new Uint8Array([
      31, 139, 8, 0, 0, 0, 0, 0, 0, 3, 243, 115, 15, 14, 96, 98, 96, 96, 96,
      100, 96, 96, 96, 224, 97, 192, 6, 0, 97, 80, 42, 47, 35, 0, 0, 0,
    ]);
    const bufferViewLoader = {
      typedArray: spzBytes,
      load: jasmine.createSpy("load").and.returnValue(Promise.resolve()),
    };
    const resourceCache = function () {};
    resourceCache.getBufferViewLoader = jasmine
      .createSpy("getBufferViewLoader")
      .and.returnValue(bufferViewLoader);
    resourceCache.unload = jasmine.createSpy("unload");

    const loader = new GltfSpzLoader({
      resourceCache: resourceCache,
      gltf: gltf,
      primitive: primitive,
      spz: spz,
      gltfResource: gltfResource,
      baseResource: baseResource,
    });

    await loader.load();

    expect(resourceCache.getBufferViewLoader).toHaveBeenCalledWith({
      gltf: gltf,
      bufferViewId: 1,
      gltfResource: gltfResource,
      baseResource: baseResource,
    });
    expect(loader.decodedData.gcloud.numPoints).toBe(1);
  });
});
