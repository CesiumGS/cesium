import {
  BufferLoader,
  GltfBufferViewLoader,
  GltfDracoLoader,
  GltfImageLoader,
  GltfIndexBufferLoader,
  GltfIndexDataLoader,
  GltfJsonLoader,
  GltfSpzLoader,
  GltfTextureLoader,
  GltfVertexBufferLoader,
  GltfVertexDataLoader,
  MetadataSchemaLoader,
  Resource,
  ResourceCache,
  ResourceCacheKey,
  SupportedImageFormats,
} from "../../index.js";
import concatTypedArrays from "../../../../Specs/concatTypedArrays.js";
import createScene from "../../../../Specs/createScene.js";

describe("ResourceCache", function () {
  const schemaResource = new Resource({
    url: "https://example.com/schema.json",
  });
  const schemaJson = {};

  const bufferParentResource = new Resource({
    url: "https://example.com/model.glb",
  });
  const bufferResource = new Resource({
    url: "https://example.com/external.bin",
  });

  const gltfUri = "https://example.com/model.glb";

  const gltfResource = new Resource({
    url: gltfUri,
  });

  const image = new Image();
  image.src =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";

  const positions = new Float32Array([-1.0, -1.0, -1.0, 1.0, 1.0, 1.0, 0.0, 1.0, 0.0]); // prettier-ignore
  const normals = new Float32Array([-1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0]); // prettier-ignore
  const indices = new Uint16Array([0, 1, 2]);

  const bufferTypedArray = concatTypedArrays([positions, normals, indices]);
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

  const gltfWithTextures = {
    images: [
      {
        uri: "image.png",
      },
    ],
    textures: [
      {
        source: 0,
      },
    ],
    materials: [
      {
        emissiveTexture: {
          index: 0,
        },
        occlusionTexture: {
          index: 1,
        },
      },
    ],
  };

  const mockFrameState = {
    context: {
      id: "01234",
    },
  };

  const mockFrameState2 = {
    context: {
      id: "56789",
    },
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

  it("adds resource", function () {
    const cacheKey = ResourceCacheKey.getSchemaCacheKey({
      resource: schemaResource,
    });
    const resourceLoader = new MetadataSchemaLoader({
      resource: schemaResource,
      cacheKey: cacheKey,
    });

    ResourceCache.add(resourceLoader);

    const cacheEntry = ResourceCache.cacheEntries[cacheKey];
    expect(cacheEntry.referenceCount).toBe(1);
    expect(cacheEntry.resourceLoader).toBe(resourceLoader);
  });

  it("add throws if resourceLoader is undefined", function () {
    expect(() => ResourceCache.add()).toThrowDeveloperError();
  });

  it("add throws if resourceLoader's cacheKey is undefined", function () {
    const resourceLoader = new MetadataSchemaLoader({
      resource: schemaResource,
    });

    expect(() => ResourceCache.add(resourceLoader)).toThrowDeveloperError();
  });

  it("add throws if a resource with this cacheKey is already in the cache", function () {
    const cacheKey = ResourceCacheKey.getSchemaCacheKey({
      resource: schemaResource,
    });

    const resourceLoader = new MetadataSchemaLoader({
      resource: schemaResource,
      cacheKey: cacheKey,
    });

    ResourceCache.add(resourceLoader);

    expect(() => ResourceCache.add(resourceLoader)).toThrowDeveloperError();
  });

  it("destroys resource when reference count reaches 0", function () {
    const destroy = spyOn(
      MetadataSchemaLoader.prototype,
      "destroy",
    ).and.callThrough();

    const cacheKey = ResourceCacheKey.getSchemaCacheKey({
      resource: schemaResource,
    });
    const resourceLoader = new MetadataSchemaLoader({
      resource: schemaResource,
      cacheKey: cacheKey,
    });

    ResourceCache.add(resourceLoader);

    ResourceCache.get(cacheKey);

    const cacheEntry = ResourceCache.cacheEntries[cacheKey];
    expect(cacheEntry.referenceCount).toBe(2);

    ResourceCache.unload(resourceLoader);
    expect(cacheEntry.referenceCount).toBe(1);
    expect(destroy).not.toHaveBeenCalled();

    ResourceCache.unload(resourceLoader);
    expect(cacheEntry.referenceCount).toBe(0);
    expect(destroy).toHaveBeenCalled();
    expect(ResourceCache.cacheEntries[cacheKey]).toBeUndefined();
  });

  it("unload throws if resourceLoader is undefined", function () {
    expect(function () {
      ResourceCache.unload();
    }).toThrowDeveloperError();
  });

  it("unload throws if resourceLoader is not in the cache", function () {
    const cacheKey = ResourceCacheKey.getSchemaCacheKey({
      resource: schemaResource,
    });
    const resourceLoader = new MetadataSchemaLoader({
      resource: schemaResource,
      cacheKey: cacheKey,
    });

    expect(function () {
      ResourceCache.unload(resourceLoader);
    }).toThrowDeveloperError();
  });

  it("unload throws if resourceLoader has already been unloaded from the cache", function () {
    const cacheKey = ResourceCacheKey.getSchemaCacheKey({
      resource: schemaResource,
    });
    const resourceLoader = new MetadataSchemaLoader({
      resource: schemaResource,
      cacheKey: cacheKey,
    });

    ResourceCache.add(resourceLoader);

    ResourceCache.unload(resourceLoader);

    expect(function () {
      ResourceCache.unload(resourceLoader);
    }).toThrowDeveloperError();
  });

  it("gets resource", function () {
    const cacheKey = ResourceCacheKey.getSchemaCacheKey({
      resource: schemaResource,
    });
    const resourceLoader = new MetadataSchemaLoader({
      resource: schemaResource,
      cacheKey: cacheKey,
    });

    ResourceCache.add(resourceLoader);

    const cacheEntry = ResourceCache.cacheEntries[cacheKey];

    ResourceCache.get(cacheKey);
    expect(cacheEntry.referenceCount).toBe(2);

    ResourceCache.get(cacheKey);
    expect(cacheEntry.referenceCount).toBe(3);
  });

  it("get returns undefined if there is no resource with this cache key", function () {
    const cacheKey = ResourceCacheKey.getSchemaCacheKey({
      resource: schemaResource,
    });

    expect(ResourceCache.get(cacheKey)).toBeUndefined();
  });

  it("gets schema loader", function () {
    const expectedCacheKey = ResourceCacheKey.getSchemaCacheKey({
      schema: schemaJson,
    });
    const schemaLoader = ResourceCache.getSchemaLoader({
      schema: schemaJson,
    });
    const cacheEntry = ResourceCache.cacheEntries[expectedCacheKey];
    expect(schemaLoader.cacheKey).toBe(expectedCacheKey);
    expect(cacheEntry.referenceCount).toBe(1);
    expect(schemaLoader).toBeInstanceOf(MetadataSchemaLoader);

    // The existing resource is returned if the computed cache key is the same
    expect(
      ResourceCache.getSchemaLoader({
        schema: schemaJson,
      }),
    ).toBe(schemaLoader);

    expect(cacheEntry.referenceCount).toBe(2);
  });

  it("gets embedded buffer loader", function () {
    const expectedCacheKey = ResourceCacheKey.getEmbeddedBufferCacheKey({
      parentResource: bufferParentResource,
      bufferId: 0,
    });
    const bufferLoader = ResourceCache.getEmbeddedBufferLoader({
      parentResource: bufferParentResource,
      bufferId: 0,
      typedArray: bufferTypedArray,
    });
    const cacheEntry = ResourceCache.cacheEntries[expectedCacheKey];
    expect(bufferLoader.cacheKey).toBe(expectedCacheKey);
    expect(cacheEntry.referenceCount).toBe(1);
    expect(bufferLoader).toBeInstanceOf(BufferLoader);

    // The existing resource is returned if the computed cache key is the same
    expect(
      ResourceCache.getEmbeddedBufferLoader({
        parentResource: bufferParentResource,
        bufferId: 0,
        typedArray: bufferTypedArray,
      }),
    ).toBe(bufferLoader);

    expect(cacheEntry.referenceCount).toBe(2);
  });

  it("getEmbeddedBufferLoader throws if parentResource is undefined", function () {
    expect(() =>
      ResourceCache.getEmbeddedBufferLoader({
        bufferId: 0,
        typedArray: bufferTypedArray,
      }),
    ).toThrowDeveloperError();
  });

  it("getEmbeddedBufferLoader throws if bufferId is undefined", function () {
    expect(() =>
      ResourceCache.getEmbeddedBufferLoader({
        parentResource: bufferParentResource,
        typedArray: bufferTypedArray,
      }),
    ).toThrowDeveloperError();
  });

  it("getEmbeddedBufferLoader throws if typedArray is undefined", function () {
    expect(() =>
      ResourceCache.getEmbeddedBufferLoader({
        parentResource: bufferParentResource,
        bufferId: 0,
      }),
    ).toThrowDeveloperError();
  });

  it("gets external buffer loader", function () {
    const expectedCacheKey = ResourceCacheKey.getExternalBufferCacheKey({
      resource: bufferResource,
    });
    const bufferLoader = ResourceCache.getExternalBufferLoader({
      resource: bufferResource,
    });
    const cacheEntry = ResourceCache.cacheEntries[expectedCacheKey];
    expect(bufferLoader.cacheKey).toBe(expectedCacheKey);
    expect(cacheEntry.referenceCount).toBe(1);
    expect(bufferLoader).toBeInstanceOf(BufferLoader);

    // The existing resource is returned if the computed cache key is the same
    expect(
      ResourceCache.getExternalBufferLoader({
        resource: bufferResource,
      }),
    ).toBe(bufferLoader);

    expect(cacheEntry.referenceCount).toBe(2);
  });

  it("getExternalBufferLoader throws if resource is undefined", function () {
    expect(() =>
      ResourceCache.getExternalBufferLoader({
        resource: undefined,
      }),
    ).toThrowDeveloperError();
  });

  it("gets glTF loader", function () {
    const expectedCacheKey = ResourceCacheKey.getGltfCacheKey({
      gltfResource: gltfResource,
    });
    const gltfJsonLoader = ResourceCache.getGltfJsonLoader({
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });
    const cacheEntry = ResourceCache.cacheEntries[expectedCacheKey];
    expect(gltfJsonLoader.cacheKey).toBe(expectedCacheKey);
    expect(cacheEntry.referenceCount).toBe(1);
    expect(gltfJsonLoader).toBeInstanceOf(GltfJsonLoader);

    // The existing resource is returned if the computed cache key is the same
    expect(
      ResourceCache.getGltfJsonLoader({
        gltfResource: gltfResource,
        baseResource: gltfResource,
      }),
    ).toBe(gltfJsonLoader);

    expect(cacheEntry.referenceCount).toBe(2);
  });

  it("getGltfJsonLoader throws if gltfResource is undefined", function () {
    expect(() =>
      ResourceCache.getGltfJsonLoader({
        gltfResource: undefined,
        baseResource: gltfResource,
      }),
    ).toThrowDeveloperError();
  });

  it("loadGltfJson throws if gltfResource is undefined", function () {
    expect(() =>
      ResourceCache.getGltfJsonLoader({
        gltfResource: gltfResource,
        baseResource: undefined,
      }),
    ).toThrowDeveloperError();
  });

  it("gets buffer view loader", function () {
    const expectedCacheKey = ResourceCacheKey.getBufferViewCacheKey({
      gltf: gltfUncompressed,
      bufferViewId: 0,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });
    const bufferViewLoader = ResourceCache.getBufferViewLoader({
      gltf: gltfUncompressed,
      bufferViewId: 0,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });
    const cacheEntry = ResourceCache.cacheEntries[expectedCacheKey];
    expect(bufferViewLoader.cacheKey).toBe(expectedCacheKey);
    expect(cacheEntry.referenceCount).toBe(1);
    expect(bufferViewLoader).toBeInstanceOf(GltfBufferViewLoader);

    // The existing resource is returned if the computed cache key is the same
    expect(
      ResourceCache.getBufferViewLoader({
        gltf: gltfUncompressed,
        bufferViewId: 0,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      }),
    ).toBe(bufferViewLoader);

    expect(cacheEntry.referenceCount).toBe(2);
  });

  it("getBufferViewLoader throws if gltf is undefined", function () {
    expect(() =>
      ResourceCache.getBufferViewLoader({
        gltf: undefined,
        bufferViewId: 0,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      }),
    ).toThrowDeveloperError();
  });

  it("getBufferViewLoader throws if bufferViewId is undefined", function () {
    expect(() =>
      ResourceCache.getBufferViewLoader({
        gltf: gltfUncompressed,
        bufferViewId: undefined,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      }),
    ).toThrowDeveloperError();
  });

  it("getBufferViewLoader throws if gltfResource is undefined", function () {
    expect(() =>
      ResourceCache.getBufferViewLoader({
        gltf: gltfUncompressed,
        bufferViewId: 0,
        gltfResource: undefined,
        baseResource: gltfResource,
      }),
    ).toThrowDeveloperError();
  });

  it("getBufferViewLoader throws if baseResource is undefined", function () {
    expect(() =>
      ResourceCache.getBufferViewLoader({
        gltf: gltfUncompressed,
        bufferViewId: 0,
        gltfResource: gltfResource,
        baseResource: undefined,
      }),
    ).toThrowDeveloperError();
  });

  it("gets draco loader", function () {
    const expectedCacheKey = ResourceCacheKey.getDracoCacheKey({
      gltf: gltfDraco,
      draco: dracoExtension,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });
    const dracoLoader = ResourceCache.getDracoLoader({
      gltf: gltfDraco,
      primitive: primitive,
      draco: dracoExtension,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });

    const cacheEntry = ResourceCache.cacheEntries[expectedCacheKey];
    expect(dracoLoader.cacheKey).toBe(expectedCacheKey);
    expect(cacheEntry.referenceCount).toBe(1);
    expect(dracoLoader).toBeInstanceOf(GltfDracoLoader);

    // The existing resource is returned if the computed cache key is the same
    expect(
      ResourceCache.getDracoLoader({
        gltf: gltfDraco,
        primitive: primitive,
        draco: dracoExtension,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      }),
    ).toBe(dracoLoader);

    expect(cacheEntry.referenceCount).toBe(2);
  });

  it("gets distinct SPZ loaders for different buffer views", function () {
    const spz0 = {
      bufferView: 0,
    };
    const spz1 = {
      bufferView: 1,
    };
    const cacheKey0 = ResourceCacheKey.getSpzCacheKey({
      gltf: gltfUncompressed,
      spz: spz0,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });
    const cacheKey1 = ResourceCacheKey.getSpzCacheKey({
      gltf: gltfUncompressed,
      spz: spz1,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });

    const spzLoader0 = ResourceCache.getSpzLoader({
      gltf: gltfUncompressed,
      primitive: primitive,
      spz: spz0,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });
    const spzLoader1 = ResourceCache.getSpzLoader({
      gltf: gltfUncompressed,
      primitive: primitive,
      spz: spz1,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });
    const spzLoader0Again = ResourceCache.getSpzLoader({
      gltf: gltfUncompressed,
      primitive: primitive,
      spz: spz0,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });

    expect(spzLoader0).toBeInstanceOf(GltfSpzLoader);
    expect(spzLoader1).toBeInstanceOf(GltfSpzLoader);
    expect(spzLoader0).not.toBe(spzLoader1);
    expect(spzLoader0Again).toBe(spzLoader0);
    expect(spzLoader0.cacheKey).toBe(cacheKey0);
    expect(spzLoader1.cacheKey).toBe(cacheKey1);
    expect(ResourceCache.cacheEntries[cacheKey0].referenceCount).toBe(2);
    expect(ResourceCache.cacheEntries[cacheKey1].referenceCount).toBe(1);
  });

  it("getSpzLoader throws if gltf is undefined", function () {
    const spz = {
      bufferView: 0,
    };

    expect(() =>
      ResourceCache.getSpzLoader({
        gltf: undefined,
        primitive: primitive,
        spz: spz,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      }),
    ).toThrowDeveloperError();
  });

  it("getSpzLoader throws if spz is undefined", function () {
    expect(() =>
      ResourceCache.getSpzLoader({
        gltf: gltfUncompressed,
        primitive: primitive,
        spz: undefined,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      }),
    ).toThrowDeveloperError();
  });

  it("getSpzLoader throws if primitive is undefined", function () {
    const spz = {
      bufferView: 0,
    };

    expect(() =>
      ResourceCache.getSpzLoader({
        gltf: gltfUncompressed,
        primitive: undefined,
        spz: spz,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      }),
    ).toThrowDeveloperError();
  });

  it("getSpzLoader throws if gltfResource is undefined", function () {
    const spz = {
      bufferView: 0,
    };

    expect(() =>
      ResourceCache.getSpzLoader({
        gltf: gltfUncompressed,
        primitive: primitive,
        spz: spz,
        gltfResource: undefined,
        baseResource: gltfResource,
      }),
    ).toThrowDeveloperError();
  });

  it("getSpzLoader throws if baseResource is undefined", function () {
    const spz = {
      bufferView: 0,
    };

    expect(() =>
      ResourceCache.getSpzLoader({
        gltf: gltfUncompressed,
        primitive: primitive,
        spz: spz,
        gltfResource: gltfResource,
        baseResource: undefined,
      }),
    ).toThrowDeveloperError();
  });

  it("getDracoLoader throws if gltf is undefined", function () {
    expect(() =>
      ResourceCache.getDracoLoader({
        gltf: undefined,
        primitive: primitive,
        draco: dracoExtension,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      }),
    ).toThrowDeveloperError();
  });

  it("getDracoLoader throws if draco is undefined", function () {
    expect(() =>
      ResourceCache.getDracoLoader({
        gltf: gltfDraco,
        primitive: primitive,
        draco: undefined,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      }),
    ).toThrowDeveloperError();
  });

  it("getDracoLoader throws if primitive is undefined", function () {
    expect(() =>
      ResourceCache.getDracoLoader({
        gltf: gltfDraco,
        primitive: undefined,
        draco: dracoExtension,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      }),
    ).toThrowDeveloperError();
  });

  it("getDracoLoader throws if gltfResource is undefined", function () {
    expect(() =>
      ResourceCache.getDracoLoader({
        gltf: gltfDraco,
        primitive: primitive,
        draco: dracoExtension,
        gltfResource: undefined,
        baseResource: gltfResource,
      }),
    ).toThrowDeveloperError();
  });

  it("getDracoLoader throws if baseResource is undefined", function () {
    expect(() =>
      ResourceCache.getDracoLoader({
        gltf: gltfDraco,
        primitive: primitive,
        draco: dracoExtension,
        gltfResource: gltfResource,
        baseResource: undefined,
      }),
    ).toThrowDeveloperError();
  });

  it("gets vertex data loader for buffer view", function () {
    const expectedCacheKey = ResourceCacheKey.getVertexDataCacheKey({
      gltf: gltfUncompressed,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      bufferViewId: 0,
    });
    const vertexDataLoader = ResourceCache.getVertexDataLoader({
      gltf: gltfUncompressed,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      bufferViewId: 0,
      accessorId: 0,
    });

    const cacheEntry = ResourceCache.cacheEntries[expectedCacheKey];
    expect(vertexDataLoader.cacheKey).toBe(expectedCacheKey);
    expect(cacheEntry.referenceCount).toBe(1);
    expect(vertexDataLoader).toBeInstanceOf(GltfVertexDataLoader);

    // The existing resource is returned if the computed cache key is the same
    expect(
      ResourceCache.getVertexDataLoader({
        gltf: gltfUncompressed,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        bufferViewId: 0,
      }),
    ).toBe(vertexDataLoader);

    expect(cacheEntry.referenceCount).toBe(2);
  });

  it("gets vertex data loader for draco", function () {
    const expectedCacheKey = ResourceCacheKey.getVertexDataCacheKey({
      gltf: gltfDraco,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      draco: dracoExtension,
      attributeSemantic: "POSITION",
    });
    const vertexDataLoader = ResourceCache.getVertexDataLoader({
      gltf: gltfDraco,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      primitive: primitive,
      draco: dracoExtension,
      attributeSemantic: "POSITION",
      accessorId: 0,
    });

    const cacheEntry = ResourceCache.cacheEntries[expectedCacheKey];
    expect(vertexDataLoader.cacheKey).toBe(expectedCacheKey);
    expect(cacheEntry.referenceCount).toBe(1);
    expect(vertexDataLoader).toBeInstanceOf(GltfVertexDataLoader);

    // The existing resource is returned if the computed cache key is the same
    expect(
      ResourceCache.getVertexDataLoader({
        gltf: gltfDraco,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        primitive: primitive,
        draco: dracoExtension,
        attributeSemantic: "POSITION",
        accessorId: 0,
      }),
    ).toBe(vertexDataLoader);

    expect(cacheEntry.referenceCount).toBe(2);
  });

  it("gets vertex data loader for spz with unrelated primitive draco", function () {
    const spz = {
      bufferView: 0,
    };
    const expectedCacheKey = ResourceCacheKey.getVertexDataCacheKey({
      gltf: gltfDraco,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      draco: dracoExtension,
      spz: spz,
      attributeSemantic: "TANGENT",
    });

    const vertexDataLoader = ResourceCache.getVertexDataLoader({
      gltf: gltfDraco,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      primitive: primitive,
      draco: dracoExtension,
      spz: spz,
      attributeSemantic: "TANGENT",
    });

    const cacheEntry = ResourceCache.cacheEntries[expectedCacheKey];
    expect(vertexDataLoader.cacheKey).toBe(expectedCacheKey);
    expect(cacheEntry.referenceCount).toBe(1);
    expect(vertexDataLoader).toBeInstanceOf(GltfVertexDataLoader);
  });

  it("getVertexDataLoader throws if gltf is undefined", function () {
    expect(() =>
      ResourceCache.getVertexDataLoader({
        gltf: undefined,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        bufferViewId: 0,
      }),
    ).toThrowDeveloperError();
  });

  it("getVertexDataLoader throws if gltfResource is undefined", function () {
    expect(() =>
      ResourceCache.getVertexDataLoader({
        gltf: gltfUncompressed,
        gltfResource: undefined,
        baseResource: gltfResource,
        bufferViewId: 0,
      }),
    ).toThrowDeveloperError();
  });

  it("getVertexDataLoader throws if baseResource is undefined", function () {
    expect(() =>
      ResourceCache.getVertexDataLoader({
        gltf: gltfUncompressed,
        gltfResource: gltfResource,
        baseResource: undefined,
        bufferViewId: 0,
      }),
    ).toThrowDeveloperError();
  });

  it("getVertexDataLoader throws if bufferViewId and draco are both defined", function () {
    expect(() =>
      ResourceCache.getVertexDataLoader({
        gltf: gltfDraco,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        bufferViewId: 0,
        primitive: primitive,
        draco: dracoExtension,
        attributeSemantic: "POSITION",
        accessorId: 0,
      }),
    ).toThrowDeveloperError();
  });

  it("getVertexDataLoader throws if bufferViewId, draco, and spz are undefined", function () {
    expect(() =>
      ResourceCache.getVertexDataLoader({
        gltf: gltfDraco,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      }),
    ).toThrowDeveloperError();
  });

  it("getVertexDataLoader throws if bufferViewId and spz are both defined", function () {
    const spz = {
      bufferView: 1,
    };

    expect(() =>
      ResourceCache.getVertexDataLoader({
        gltf: gltfUncompressed,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        bufferViewId: 0,
        spz: spz,
        attributeSemantic: "POSITION",
      }),
    ).toThrowDeveloperError();
  });

  it("getVertexDataLoader throws if draco and spz are both defined", function () {
    const spz = {
      bufferView: 0,
    };

    expect(() =>
      ResourceCache.getVertexDataLoader({
        gltf: gltfDraco,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        primitive: primitive,
        draco: dracoExtension,
        spz: spz,
        attributeSemantic: "POSITION",
        accessorId: 0,
      }),
    ).toThrowDeveloperError();
  });

  it("getVertexDataLoader throws if bufferViewId, draco, and spz are defined", function () {
    const spz = {
      bufferView: 0,
    };

    expect(() =>
      ResourceCache.getVertexDataLoader({
        gltf: gltfDraco,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        bufferViewId: 0,
        primitive: primitive,
        draco: dracoExtension,
        spz: spz,
        attributeSemantic: "POSITION",
        accessorId: 0,
      }),
    ).toThrowDeveloperError();
  });

  it("getVertexDataLoader throws if draco is defined and attributeSemantic is not defined", function () {
    expect(() =>
      ResourceCache.getVertexDataLoader({
        gltf: gltfDraco,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        primitive: primitive,
        draco: dracoExtension,
        attributeSemantic: undefined,
        accessorId: 0,
      }),
    ).toThrowDeveloperError();
  });

  it("getVertexDataLoader throws if draco is defined and accessorId is not defined", function () {
    expect(() =>
      ResourceCache.getVertexDataLoader({
        gltf: gltfDraco,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        primitive: primitive,
        draco: dracoExtension,
        attributeSemantic: "POSITION",
        accessorId: undefined,
      }),
    ).toThrowDeveloperError();
  });

  it("getVertexDataLoader throws if draco is defined and primitive is not defined", function () {
    expect(() =>
      ResourceCache.getVertexDataLoader({
        gltf: gltfDraco,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        primitive: undefined,
        draco: dracoExtension,
        attributeSemantic: "POSITION",
        accessorId: 0,
      }),
    ).toThrowDeveloperError();
  });

  it("gets vertex buffer loader", function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(bufferTypedArray.buffer),
    );

    const vertexDataLoader = ResourceCache.getVertexDataLoader({
      gltf: gltfUncompressed,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      bufferViewId: 0,
      accessorId: 0,
    });
    const expectedCacheKey = ResourceCacheKey.getVertexBufferCacheKey({
      vertexDataLoader: vertexDataLoader,
      frameState: mockFrameState,
    });
    const vertexBufferLoader = ResourceCache.getVertexBufferLoader({
      vertexDataLoader: vertexDataLoader,
      frameState: mockFrameState,
    });

    const cacheEntry = ResourceCache.cacheEntries[expectedCacheKey];
    expect(vertexBufferLoader.cacheKey).toBe(expectedCacheKey);
    expect(cacheEntry.referenceCount).toBe(1);
    expect(vertexBufferLoader).toBeInstanceOf(GltfVertexBufferLoader);

    // The vertex buffer loader holds its own reference to the vertex data loader
    expect(
      ResourceCache.cacheEntries[vertexDataLoader.cacheKey].referenceCount,
    ).toBe(2);

    // The existing resource is returned if the computed cache key is the same
    expect(
      ResourceCache.getVertexBufferLoader({
        vertexDataLoader: vertexDataLoader,
        frameState: mockFrameState,
      }),
    ).toBe(vertexBufferLoader);

    expect(cacheEntry.referenceCount).toBe(2);
  });

  it("gets vertex buffer loaders on different contexts", function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(bufferTypedArray.buffer),
    );

    const vertexDataLoader = ResourceCache.getVertexDataLoader({
      gltf: gltfUncompressed,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      bufferViewId: 0,
      accessorId: 0,
    });

    const vertexBufferLoader1 = ResourceCache.getVertexBufferLoader({
      vertexDataLoader: vertexDataLoader,
      frameState: mockFrameState,
    });

    const vertexBufferLoader2 = ResourceCache.getVertexBufferLoader({
      vertexDataLoader: vertexDataLoader,
      frameState: mockFrameState2,
    });

    expect(vertexBufferLoader1).toBeDefined();
    expect(vertexBufferLoader2).toBeDefined();

    expect(vertexBufferLoader1).not.toBe(vertexBufferLoader2);
  });

  it("getVertexBufferLoader throws if vertexDataLoader is undefined", function () {
    expect(() =>
      ResourceCache.getVertexBufferLoader({
        vertexDataLoader: undefined,
        frameState: mockFrameState,
      }),
    ).toThrowDeveloperError();
  });

  it("getVertexBufferLoader throws if frameState is undefined", function () {
    const vertexDataLoader = ResourceCache.getVertexDataLoader({
      gltf: gltfUncompressed,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      bufferViewId: 0,
      accessorId: 0,
    });

    expect(() =>
      ResourceCache.getVertexBufferLoader({
        vertexDataLoader: vertexDataLoader,
        frameState: undefined,
      }),
    ).toThrowDeveloperError();
  });

  it("gets index data loader for accessor", function () {
    const expectedCacheKey = ResourceCacheKey.getIndexDataCacheKey({
      gltf: gltfUncompressed,
      accessorId: 2,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });
    const indexDataLoader = ResourceCache.getIndexDataLoader({
      gltf: gltfUncompressed,
      accessorId: 2,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });

    const cacheEntry = ResourceCache.cacheEntries[expectedCacheKey];
    expect(indexDataLoader.cacheKey).toBe(expectedCacheKey);
    expect(cacheEntry.referenceCount).toBe(1);
    expect(indexDataLoader).toBeInstanceOf(GltfIndexDataLoader);

    // The existing resource is returned if the computed cache key is the same
    expect(
      ResourceCache.getIndexDataLoader({
        gltf: gltfUncompressed,
        accessorId: 2,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      }),
    ).toBe(indexDataLoader);

    expect(cacheEntry.referenceCount).toBe(2);
  });

  it("gets index data loader for draco", function () {
    const expectedCacheKey = ResourceCacheKey.getIndexDataCacheKey({
      gltf: gltfDraco,
      accessorId: 2,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      draco: dracoExtension,
    });
    const indexDataLoader = ResourceCache.getIndexDataLoader({
      gltf: gltfDraco,
      accessorId: 2,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      primitive: primitive,
      draco: dracoExtension,
    });

    const cacheEntry = ResourceCache.cacheEntries[expectedCacheKey];
    expect(indexDataLoader.cacheKey).toBe(expectedCacheKey);
    expect(cacheEntry.referenceCount).toBe(1);
    expect(indexDataLoader).toBeInstanceOf(GltfIndexDataLoader);

    // The existing resource is returned if the computed cache key is the same
    expect(
      ResourceCache.getIndexDataLoader({
        gltf: gltfDraco,
        accessorId: 2,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        primitive: primitive,
        draco: dracoExtension,
      }),
    ).toBe(indexDataLoader);

    expect(cacheEntry.referenceCount).toBe(2);
  });

  it("getIndexDataLoader throws if gltf is undefined", function () {
    expect(() =>
      ResourceCache.getIndexDataLoader({
        gltf: undefined,
        accessorId: 2,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      }),
    ).toThrowDeveloperError();
  });

  it("getIndexDataLoader throws if accessorId is undefined", function () {
    expect(() =>
      ResourceCache.getIndexDataLoader({
        gltf: gltfUncompressed,
        accessorId: undefined,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      }),
    ).toThrowDeveloperError();
  });

  it("getIndexDataLoader throws if gltfResource is undefined", function () {
    expect(() =>
      ResourceCache.getIndexDataLoader({
        gltf: gltfUncompressed,
        accessorId: 2,
        gltfResource: undefined,
        baseResource: gltfResource,
      }),
    ).toThrowDeveloperError();
  });

  it("getIndexDataLoader throws if baseResource is undefined", function () {
    expect(() =>
      ResourceCache.getIndexDataLoader({
        gltf: gltfUncompressed,
        accessorId: 2,
        gltfResource: gltfResource,
        baseResource: undefined,
      }),
    ).toThrowDeveloperError();
  });

  it("gets index buffer loader", function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(bufferTypedArray.buffer),
    );

    const indexDataLoader = ResourceCache.getIndexDataLoader({
      gltf: gltfUncompressed,
      accessorId: 2,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });
    const expectedCacheKey = ResourceCacheKey.getIndexBufferCacheKey({
      indexDataLoader: indexDataLoader,
      frameState: mockFrameState,
    });
    const indexBufferLoader = ResourceCache.getIndexBufferLoader({
      indexDataLoader: indexDataLoader,
      frameState: mockFrameState,
    });

    const cacheEntry = ResourceCache.cacheEntries[expectedCacheKey];
    expect(indexBufferLoader.cacheKey).toBe(expectedCacheKey);
    expect(cacheEntry.referenceCount).toBe(1);
    expect(indexBufferLoader).toBeInstanceOf(GltfIndexBufferLoader);

    // The index buffer loader holds its own reference to the index data loader
    expect(
      ResourceCache.cacheEntries[indexDataLoader.cacheKey].referenceCount,
    ).toBe(2);

    // The existing resource is returned if the computed cache key is the same
    expect(
      ResourceCache.getIndexBufferLoader({
        indexDataLoader: indexDataLoader,
        frameState: mockFrameState,
      }),
    ).toBe(indexBufferLoader);

    expect(cacheEntry.referenceCount).toBe(2);
  });

  it("gets index buffer loaders on different contexts", function () {
    spyOn(Resource.prototype, "fetchArrayBuffer").and.returnValue(
      Promise.resolve(bufferTypedArray.buffer),
    );

    const indexDataLoader = ResourceCache.getIndexDataLoader({
      gltf: gltfUncompressed,
      accessorId: 2,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });

    const indexBufferLoader1 = ResourceCache.getIndexBufferLoader({
      indexDataLoader: indexDataLoader,
      frameState: mockFrameState,
    });

    const indexBufferLoader2 = ResourceCache.getIndexBufferLoader({
      indexDataLoader: indexDataLoader,
      frameState: mockFrameState2,
    });

    expect(indexBufferLoader1).toBeDefined();
    expect(indexBufferLoader2).toBeDefined();

    expect(indexBufferLoader1).not.toBe(indexBufferLoader2);
  });

  it("getIndexBufferLoader throws if indexDataLoader is undefined", function () {
    expect(() =>
      ResourceCache.getIndexBufferLoader({
        indexDataLoader: undefined,
        frameState: mockFrameState,
      }),
    ).toThrowDeveloperError();
  });

  it("getIndexBufferLoader throws if frameState is undefined", function () {
    const indexDataLoader = ResourceCache.getIndexDataLoader({
      gltf: gltfUncompressed,
      accessorId: 2,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });

    expect(() =>
      ResourceCache.getIndexBufferLoader({
        indexDataLoader: indexDataLoader,
        frameState: undefined,
      }),
    ).toThrowDeveloperError();
  });

  it("gets image loader", function () {
    const expectedCacheKey = ResourceCacheKey.getImageCacheKey({
      gltf: gltfWithTextures,
      imageId: 0,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });
    const imageLoader = ResourceCache.getImageLoader({
      gltf: gltfWithTextures,
      imageId: 0,
      gltfResource: gltfResource,
      baseResource: gltfResource,
    });
    const cacheEntry = ResourceCache.cacheEntries[expectedCacheKey];
    expect(imageLoader.cacheKey).toBe(expectedCacheKey);
    expect(cacheEntry.referenceCount).toBe(1);
    expect(imageLoader).toBeInstanceOf(GltfImageLoader);

    // The existing resource is returned if the computed cache key is the same
    expect(
      ResourceCache.getImageLoader({
        gltf: gltfWithTextures,
        imageId: 0,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      }),
    ).toBe(imageLoader);

    expect(cacheEntry.referenceCount).toBe(2);
  });

  it("getImageLoader throws if gltf is undefined", function () {
    expect(() =>
      ResourceCache.getImageLoader({
        gltf: undefined,
        imageId: 0,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      }),
    ).toThrowDeveloperError();
  });

  it("getImageLoader throws if imageId is undefined", function () {
    expect(() =>
      ResourceCache.getImageLoader({
        gltf: gltfWithTextures,
        imageId: undefined,
        gltfResource: gltfResource,
        baseResource: gltfResource,
      }),
    ).toThrowDeveloperError();
  });

  it("getImageLoader throws if gltfResource is undefined", function () {
    expect(() =>
      ResourceCache.getImageLoader({
        gltf: gltfWithTextures,
        imageId: 0,
        gltfResource: undefined,
        baseResource: gltfResource,
      }),
    ).toThrowDeveloperError();
  });

  it("getImageLoader throws if baseResource is undefined", function () {
    expect(() =>
      ResourceCache.getImageLoader({
        gltf: gltfWithTextures,
        imageId: 0,
        gltfResource: gltfResource,
        baseResource: undefined,
      }),
    ).toThrowDeveloperError();
  });

  it("gets texture loader", function () {
    const expectedCacheKey = ResourceCacheKey.getTextureCacheKey({
      gltf: gltfWithTextures,
      textureInfo: gltfWithTextures.materials[0].emissiveTexture,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      supportedImageFormats: new SupportedImageFormats(),
      frameState: mockFrameState,
    });
    const textureLoader = ResourceCache.getTextureLoader({
      gltf: gltfWithTextures,
      textureInfo: gltfWithTextures.materials[0].emissiveTexture,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      frameState: mockFrameState,
      supportedImageFormats: new SupportedImageFormats(),
    });
    const cacheEntry = ResourceCache.cacheEntries[expectedCacheKey];
    expect(textureLoader.cacheKey).toBe(expectedCacheKey);
    expect(cacheEntry.referenceCount).toBe(1);
    expect(textureLoader).toBeInstanceOf(GltfTextureLoader);

    // The existing resource is returned if the computed cache key is the same
    expect(
      ResourceCache.getTextureLoader({
        gltf: gltfWithTextures,
        textureInfo: gltfWithTextures.materials[0].emissiveTexture,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        frameState: mockFrameState,
        supportedImageFormats: new SupportedImageFormats(),
      }),
    ).toBe(textureLoader);

    expect(cacheEntry.referenceCount).toBe(2);
  });

  it("get texture loaders in different contexts", function () {
    const textureLoader1 = ResourceCache.getTextureLoader({
      gltf: gltfWithTextures,
      textureInfo: gltfWithTextures.materials[0].emissiveTexture,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      frameState: mockFrameState,
      supportedImageFormats: new SupportedImageFormats(),
    });

    const textureLoader2 = ResourceCache.getTextureLoader({
      gltf: gltfWithTextures,
      textureInfo: gltfWithTextures.materials[0].emissiveTexture,
      gltfResource: gltfResource,
      baseResource: gltfResource,
      frameState: mockFrameState2,
      supportedImageFormats: new SupportedImageFormats(),
    });

    expect(textureLoader1).toBeDefined();
    expect(textureLoader2).toBeDefined();

    expect(textureLoader1).not.toBe(textureLoader2);
  });

  it("getTextureLoader throws if gltf is undefined", function () {
    expect(() =>
      ResourceCache.getTextureLoader({
        gltf: undefined,
        textureInfo: gltfWithTextures.materials[0].emissiveTexture,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        supportedImageFormats: new SupportedImageFormats(),
        frameState: mockFrameState,
      }),
    ).toThrowDeveloperError();
  });

  it("getTextureLoader throws if textureInfo is undefined", function () {
    expect(() =>
      ResourceCache.getTextureLoader({
        gltf: gltfWithTextures,
        textureInfo: undefined,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        supportedImageFormats: new SupportedImageFormats(),
        frameState: mockFrameState,
      }),
    ).toThrowDeveloperError();
  });

  it("getTextureLoader throws if gltfResource is undefined", function () {
    expect(() =>
      ResourceCache.getTextureLoader({
        gltf: gltfWithTextures,
        textureInfo: gltfWithTextures.materials[0].emissiveTexture,
        gltfResource: undefined,
        baseResource: gltfResource,
        supportedImageFormats: new SupportedImageFormats(),
        frameState: mockFrameState,
      }),
    ).toThrowDeveloperError();
  });

  it("getTextureLoader throws if baseResource is undefined", function () {
    expect(() =>
      ResourceCache.getTextureLoader({
        gltf: gltfWithTextures,
        textureInfo: gltfWithTextures.materials[0].emissiveTexture,
        gltfResource: gltfResource,
        baseResource: undefined,
        supportedImageFormats: new SupportedImageFormats(),
        frameState: mockFrameState,
      }),
    ).toThrowDeveloperError();
  });

  it("getTextureLoader throws if supportedImageFormats is undefined", function () {
    expect(() =>
      ResourceCache.getTextureLoader({
        gltf: gltfWithTextures,
        textureInfo: gltfWithTextures.materials[0].emissiveTexture,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        supportedImageFormats: undefined,
        frameState: mockFrameState,
      }),
    ).toThrowDeveloperError();
  });

  it("getTextureLoader throws if frameState is undefined", function () {
    expect(() =>
      ResourceCache.getTextureLoader({
        gltf: gltfWithTextures,
        textureInfo: gltfWithTextures.materials[0].emissiveTexture,
        gltfResource: gltfResource,
        baseResource: gltfResource,
        supportedImageFormats: new SupportedImageFormats(),
        frameState: undefined,
      }),
    ).toThrowDeveloperError();
  });
});
