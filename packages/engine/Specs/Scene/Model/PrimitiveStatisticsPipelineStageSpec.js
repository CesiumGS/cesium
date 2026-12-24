import { combine } from "@cesium/core";
import {
  GltfLoader,
  ModelStatistics,
  PrimitiveStatisticsPipelineStage,
  Resource,
  ResourceCache,
} from "../../../index.js";
import createScene from "../../../../../Specs/createScene.js";
import loadModelGpuResources from "./loadModelGpuResources.js";

describe(
  "Scene/Model/PrimitiveStatisticsPipelineStage",
  function () {
    const animatedMorphCube =
      "./Data/Models/glTF-2.0/AnimatedMorphCube/glTF/AnimatedMorphCube.gltf";
    const boomBox = "./Data/Models/glTF-2.0/BoomBox/glTF/BoomBox.gltf";
    const boomBoxSpecularGlossiness =
      "./Data/Models/glTF-2.0/BoomBox/glTF-pbrSpecularGlossiness/BoomBox.gltf";
    const boxTextured =
      "./Data/Models/glTF-2.0/BoxTextured/glTF-Binary/BoxTextured.glb";
    const boxTexturedBinary =
      "./Data/Models/glTF-2.0/BoxTextured/glTF-Binary/BoxTextured.glb";
    const boxWithPrimitiveOutline =
      "./Data/Models/glTF-2.0/BoxWithPrimitiveOutline/glTF/BoxWithPrimitiveOutline.gltf";
    const buildingsMetadata =
      "./Data/Models/glTF-2.0/BuildingsMetadata/glTF/buildings-metadata.gltf";
    const microcosm = "./Data/Models/glTF-2.0/Microcosm/glTF/microcosm.gltf";
    const pointCloudRGB =
      "./Data/Models/glTF-2.0/PointCloudWithRGBColors/glTF-Binary/PointCloudWithRGBColors.glb";
    const pointCloudWithPropertyAttributes =
      "./Data/Models/glTF-2.0/PointCloudWithPropertyAttributes/glTF/PointCloudWithPropertyAttributes.gltf";
    const simplePropertyTexture =
      "./Data/Models/glTF-2.0/SimplePropertyTexture/glTF/SimplePropertyTexture.gltf";
    const triangle = "./Data/Models/glTF-2.0/Triangle/glTF/Triangle.gltf";
    const triangleWithoutIndices =
      "./Data/Models/glTF-2.0/TriangleWithoutIndices/glTF/TriangleWithoutIndices.gltf";
    const triangleStrip =
      "./Data/Models/glTF-2.0/TriangleStrip/glTF/TriangleStrip.gltf";
    const triangleFan =
      "./Data/Models/glTF-2.0/TriangleFan/glTF/TriangleFan.gltf";

    let scene;
    const gltfLoaders = [];

    beforeAll(function () {
      scene = createScene({
        contextOptions: {
          requestWebgl1: true,
        },
      });
    });

    afterAll(function () {
      scene.destroyForSpecs();
    });

    afterEach(function () {
      const gltfLoadersLength = gltfLoaders.length;
      for (let i = 0; i < gltfLoadersLength; ++i) {
        const gltfLoader = gltfLoaders[i];
        if (!gltfLoader.isDestroyed()) {
          gltfLoader.destroy();
        }
      }
      gltfLoaders.length = 0;
      ResourceCache.clearForSpecs();
    });

    function getOptions(gltfPath, options) {
      const resource = new Resource({
        url: gltfPath,
      });

      return combine(options, {
        gltfResource: resource,
        incrementallyLoadTextures: false, // Default to false if not supplied
      });
    }

    async function loadGltf(gltfPath, options) {
      const gltfLoader = new GltfLoader(getOptions(gltfPath, options));
      gltfLoaders.push(gltfLoader);
      return loadModelGpuResources(gltfLoader, scene);
    }

    function mockModel(gpuResources) {
      return {
        structuralMetadata: gpuResources.components.structuralMetadata,
        gpuResources: gpuResources,
      };
    }

    function mockRenderResources(gpuResources) {
      return {
        model: {
          statistics: new ModelStatistics(),
          structuralMetadata: gpuResources.components.structuralMetadata,
          gpuResources: gpuResources,
        },
        runtimePrimitive: {},
      };
    }

    it("counts memory for a model", function () {
      return loadGltf(boxTextured).then(function (gpuResources) {
        const components = gpuResources.components;
        const primitive = components.nodes[1].primitives[0];
        const renderResources = mockRenderResources(gpuResources);

        PrimitiveStatisticsPipelineStage.process(renderResources, primitive);

        const statistics = renderResources.model.statistics;

        const attributes = primitive.attributes;
        let expectedGeometryLength = 0;

        // Positions and normals share a buffer
        expectedGeometryLength += gpuResources.getVertexBuffer(
          attributes[0],
        ).sizeInBytes;

        // Texture coordinates
        expectedGeometryLength += gpuResources.getVertexBuffer(
          attributes[2],
        ).sizeInBytes;

        // Indices
        expectedGeometryLength += gpuResources.getIndexBuffer(
          primitive.indices,
        ).sizeInBytes;

        const material = primitive.material;
        const metallicRoughness = material.metallicRoughness;

        const expectedTexturesLength = gpuResources.getTexture(
          metallicRoughness.baseColorTexture,
        ).sizeInBytes;

        expect(statistics.pointsLength).toBe(0);
        expect(statistics.trianglesLength).toBe(12);
        expect(statistics.geometryByteLength).toBe(expectedGeometryLength);
        expect(statistics.texturesByteLength).toBe(expectedTexturesLength);
        expect(statistics.propertyTablesByteLength).toBe(0);
      });
    });

    it("counts a shared property table once for multiple primitives", async function () {
      const gpuResources = await loadGltf(buildingsMetadata);
      const components = gpuResources.components;
      const primitive = components.nodes[1].primitives[0];
      const renderResources = mockRenderResources(gpuResources);

      PrimitiveStatisticsPipelineStage.process(renderResources, primitive);
      PrimitiveStatisticsPipelineStage.process(renderResources, primitive);

      expect(renderResources.model.statistics.propertyTablesByteLength).toBe(
        components.structuralMetadata.propertyTablesByteLength,
      );
    });

    it("_countGeometry computes memory usage for a triangle mesh", function () {
      return loadGltf(boxTextured).then(function (gpuResources) {
        const statistics = new ModelStatistics();
        const components = gpuResources.components;
        const primitive = components.nodes[1].primitives[0];

        PrimitiveStatisticsPipelineStage._countGeometry(
          statistics,
          primitive,
          gpuResources,
        );

        expect(statistics.pointsLength).toBe(0);
        // 6 faces * 2 triangles
        expect(statistics.trianglesLength).toBe(12);

        const attributes = primitive.attributes;
        let expectedLength = 0;

        // Positions and normals share a buffer
        expectedLength += gpuResources.getVertexBuffer(
          attributes[0],
        ).sizeInBytes;

        // Texture coordinates
        expectedLength += gpuResources.getVertexBuffer(
          attributes[2],
        ).sizeInBytes;

        // Indices
        expectedLength += gpuResources.getIndexBuffer(
          primitive.indices,
        ).sizeInBytes;

        expect(statistics.geometryByteLength).toBe(expectedLength);
      });
    });

    it("_countGeometry computes memory usage for triangle mesh without indices", function () {
      return loadGltf(triangleWithoutIndices).then(function (gpuResources) {
        const statistics = new ModelStatistics();
        const components = gpuResources.components;
        const primitive = components.nodes[0].primitives[0];

        PrimitiveStatisticsPipelineStage._countGeometry(
          statistics,
          primitive,
          gpuResources,
        );

        expect(statistics.pointsLength).toBe(0);
        // 1 triangle
        expect(statistics.trianglesLength).toBe(1);

        const attributes = primitive.attributes;
        let expectedLength = 0;

        // Positions
        expectedLength += gpuResources.getVertexBuffer(
          attributes[0],
        ).sizeInBytes;

        expect(statistics.geometryByteLength).toBe(expectedLength);
      });
    });

    it("_countGeometry computes memory usage correctly for attributes with CPU copy", function () {
      // This will create a copy of both the positions and indices on the CPU
      const options = {
        loadAttributesFor2D: true,
        loadIndicesForWireframe: true,
      };

      return loadGltf(boxTextured, options).then(function (gpuResources) {
        const statistics = new ModelStatistics();
        const components = gpuResources.components;
        const primitive = components.nodes[1].primitives[0];

        PrimitiveStatisticsPipelineStage._countGeometry(
          statistics,
          primitive,
          gpuResources,
        );

        expect(statistics.pointsLength).toBe(0);
        // 6 faces * 2 triangles
        expect(statistics.trianglesLength).toBe(12);

        const attributes = primitive.attributes;
        const normalAttribute = attributes[0];
        const positionAttribute = attributes[1];
        const texCoordAttribute = attributes[2];
        let expectedLength = 0;

        // Normals and positions share a buffer view, so they share a buffer
        expect(gpuResources.getVertexBuffer(positionAttribute)).toBe(
          gpuResources.getVertexBuffer(normalAttribute),
        );
        expectedLength +=
          gpuResources.getVertexBuffer(normalAttribute).sizeInBytes;

        // A CPU copy of the positions is made. It's a view into a copy of the
        // buffer view, which also holds the normals, so the whole copy is
        // counted.
        expect(gpuResources.getTypedArray(normalAttribute)).toBeUndefined();
        const positions = gpuResources.getTypedArray(positionAttribute);
        expect(positions.buffer.byteLength).toBeGreaterThan(
          positions.byteLength,
        );
        expectedLength += positions.buffer.byteLength;

        // Texture coordinates
        expectedLength +=
          gpuResources.getVertexBuffer(texCoordAttribute).sizeInBytes;

        // indices
        expectedLength +=
          2 * gpuResources.getIndexBuffer(primitive.indices).sizeInBytes;

        expect(statistics.geometryByteLength).toBe(expectedLength);
      });
    });

    it("_countGeometry counts shared geometry once", async function () {
      const gpuResources = await loadGltf(boxTextured, {
        loadAttributesFor2D: true,
      });
      const statistics = new ModelStatistics();
      const primitive = gpuResources.components.nodes[1].primitives[0];
      expect(gpuResources.getTypedArray(primitive.attributes[1])).toBeDefined();

      PrimitiveStatisticsPipelineStage._countGeometry(
        statistics,
        primitive,
        gpuResources,
      );
      const expectedLength = statistics.geometryByteLength;
      PrimitiveStatisticsPipelineStage._countGeometry(
        statistics,
        primitive,
        gpuResources,
      );

      expect(statistics.geometryByteLength).toBe(expectedLength);
    });

    it("_countGeometry computes memory usage for point cloud", function () {
      return loadGltf(pointCloudRGB).then(function (gpuResources) {
        const statistics = new ModelStatistics();
        const components = gpuResources.components;
        const primitive = components.nodes[0].primitives[0];

        PrimitiveStatisticsPipelineStage._countGeometry(
          statistics,
          primitive,
          gpuResources,
        );

        expect(statistics.pointsLength).toBe(2500);
        expect(statistics.trianglesLength).toBe(0);

        const attributes = primitive.attributes;
        let expectedLength = 0;

        // Positions and colors share a buffer
        expectedLength += gpuResources.getVertexBuffer(
          attributes[0],
        ).sizeInBytes;

        expect(statistics.geometryByteLength).toBe(expectedLength);
      });
    });

    it("_countGeometry computes memory usage for triangle strip", function () {
      return loadGltf(triangleStrip).then(function (gpuResources) {
        const statistics = new ModelStatistics();
        const components = gpuResources.components;
        const primitive = components.nodes[0].primitives[0];

        PrimitiveStatisticsPipelineStage._countGeometry(
          statistics,
          primitive,
          gpuResources,
        );

        expect(statistics.pointsLength).toBe(0);
        // 1 face * 2 triangles
        expect(statistics.trianglesLength).toBe(2);

        const attributes = primitive.attributes;
        let expectedLength = 0;

        // Positions
        expectedLength += gpuResources.getVertexBuffer(
          attributes[0],
        ).sizeInBytes;

        // Indices
        expectedLength += gpuResources.getIndexBuffer(
          primitive.indices,
        ).sizeInBytes;

        expect(statistics.geometryByteLength).toBe(expectedLength);
      });
    });

    it("_countGeometry computes memory usage for triangle fan", function () {
      return loadGltf(triangleFan).then(function (gpuResources) {
        const statistics = new ModelStatistics();
        const components = gpuResources.components;
        const primitive = components.nodes[0].primitives[0];

        PrimitiveStatisticsPipelineStage._countGeometry(
          statistics,
          primitive,
          gpuResources,
        );

        expect(statistics.pointsLength).toBe(0);
        // 1 face * 2 triangles
        expect(statistics.trianglesLength).toBe(2);

        const attributes = primitive.attributes;
        let expectedLength = 0;

        // Positions
        expectedLength += gpuResources.getVertexBuffer(
          attributes[0],
        ).sizeInBytes;

        // Indices
        expectedLength += gpuResources.getIndexBuffer(
          primitive.indices,
        ).sizeInBytes;

        expect(statistics.geometryByteLength).toBe(expectedLength);
      });
    });

    it("_countGeometry computes memory usage for CESIUM_primitive_outline", function () {
      return loadGltf(boxWithPrimitiveOutline).then(function (gpuResources) {
        const statistics = new ModelStatistics();
        const components = gpuResources.components;
        const [node] = components.nodes;
        const [primitive] = node.primitives;

        PrimitiveStatisticsPipelineStage._countGeometry(
          statistics,
          primitive,
          gpuResources,
        );

        expect(statistics.pointsLength).toBe(0);
        // 6 faces * 2 triangles
        expect(statistics.trianglesLength).toBe(12);

        // Positions, normals and texture coordinates
        const attributes = primitive.attributes;
        // Count the attributes
        let expectedLength = 0;
        const attributesLength = attributes.length;
        for (let i = 0; i < attributesLength; i++) {
          expectedLength += gpuResources.getVertexBuffer(
            attributes[i],
          ).sizeInBytes;
        }

        // generated outline coordinates
        expectedLength += gpuResources.getVertexBuffer(
          primitive.outlineCoordinates,
        ).sizeInBytes;

        // Indices
        expectedLength += gpuResources.getIndexBuffer(
          primitive.indices,
        ).sizeInBytes;

        expect(statistics.geometryByteLength).toBe(expectedLength);
      });
    });

    it("_countPositions2D does not update count if 2D positions were not computed", function () {
      const statistics = new ModelStatistics();

      const mockRuntimePrimitive = {
        positionBuffer2D: undefined,
      };

      PrimitiveStatisticsPipelineStage._count2DPositions(
        statistics,
        mockRuntimePrimitive,
      );

      expect(statistics.geometryByteLength).toBe(0);
    });

    it("_countPositions2D updates count if 2D positions exist", function () {
      return loadGltf(boxTextured, {
        loadAttributesFor2D: true,
      }).then(function (gpuResources) {
        const statistics = new ModelStatistics();
        const components = gpuResources.components;
        const primitive = components.nodes[1].primitives[0];
        const positionAttribute = primitive.attributes[1];

        const mockRuntimePrimitive = {
          positionBuffer2D: {
            sizeInBytes:
              gpuResources.getTypedArray(positionAttribute).byteLength,
          },
        };

        // Simulate how the 2D stage unlinks the typed array. The loader
        // doesn't retain it, so only the 2D buffer is counted.
        gpuResources.releaseTypedArray(positionAttribute);

        PrimitiveStatisticsPipelineStage._count2DPositions(
          statistics,
          mockRuntimePrimitive,
        );

        const positions2D = mockRuntimePrimitive.positionBuffer2D;
        expect(statistics.geometryByteLength).toBe(positions2D.sizeInBytes);
      });
    });

    it("_countMorphTargetAttributes updates memory statistics", function () {
      return loadGltf(animatedMorphCube).then(function (gpuResources) {
        const statistics = new ModelStatistics();
        const components = gpuResources.components;
        const primitive = components.nodes[0].primitives[0];

        PrimitiveStatisticsPipelineStage._countMorphTargetAttributes(
          statistics,
          primitive,
          gpuResources,
        );

        let totalSize = 0;
        const morphTargets = primitive.morphTargets;
        const morphTargetsLength = morphTargets.length;
        for (let i = 0; i < morphTargetsLength; i++) {
          const attributes = morphTargets[i].attributes;
          const attributesLength = attributes.length;
          for (let j = 0; j < attributesLength; j++) {
            totalSize += gpuResources.getVertexBuffer(
              attributes[j],
            ).sizeInBytes;
          }
        }

        expect(statistics.geometryByteLength).toBe(totalSize);
      });
    });

    it("_countMaterialTextures does not update memory if there is no material", function () {
      return loadGltf(triangle).then(function (gpuResources) {
        const components = gpuResources.components;
        const primitive = components.nodes[0].primitives[0];
        const statistics = new ModelStatistics();

        PrimitiveStatisticsPipelineStage._countMaterialTextures(
          statistics,
          primitive.material,
          gpuResources,
        );

        expect(statistics.texturesByteLength).toBe(0);
      });
    });

    it("_countMaterialTextures updates memory statistics for metallic roughness", function () {
      return loadGltf(boomBox).then(function (gpuResources) {
        const components = gpuResources.components;
        const primitive = components.nodes[0].primitives[0];

        const material = primitive.material;
        const metallicRoughness = material.metallicRoughness;
        const statistics = new ModelStatistics();

        PrimitiveStatisticsPipelineStage._countMaterialTextures(
          statistics,
          primitive.material,
          gpuResources,
        );

        const totalTextureSize =
          gpuResources.getTexture(material.emissiveTexture).sizeInBytes +
          gpuResources.getTexture(material.normalTexture).sizeInBytes +
          gpuResources.getTexture(material.occlusionTexture).sizeInBytes +
          gpuResources.getTexture(metallicRoughness.baseColorTexture)
            .sizeInBytes;
        // metallic roughness texture is the same image file as the base
        // color texture so it is not counted
        expect(statistics.texturesByteLength).toBe(totalTextureSize);
      });
    });

    it("_countMaterialTextures updates memory statistics for specular glossiness", function () {
      return loadGltf(boomBoxSpecularGlossiness).then(function (gpuResources) {
        const components = gpuResources.components;
        const primitive = components.nodes[0].primitives[0];

        const material = primitive.material;
        const specularGlossiness = material.specularGlossiness;
        const statistics = new ModelStatistics();

        PrimitiveStatisticsPipelineStage._countMaterialTextures(
          statistics,
          primitive.material,
          gpuResources,
        );

        const totalTextureSize =
          gpuResources.getTexture(material.emissiveTexture).sizeInBytes +
          gpuResources.getTexture(material.normalTexture).sizeInBytes +
          gpuResources.getTexture(material.occlusionTexture).sizeInBytes +
          gpuResources.getTexture(specularGlossiness.diffuseTexture)
            .sizeInBytes +
          gpuResources.getTexture(specularGlossiness.specularGlossinessTexture)
            .sizeInBytes;

        expect(statistics.texturesByteLength).toBe(totalTextureSize);
      });
    });

    it("_countFeatureIdTextures counts feature ID textures", function () {
      return loadGltf(microcosm).then(function (gpuResources) {
        const components = gpuResources.components;
        const node = components.nodes[0];
        const primitive = node.primitives[0];
        const statistics = new ModelStatistics();

        PrimitiveStatisticsPipelineStage._countFeatureIdTextures(
          statistics,
          primitive.featureIds,
          gpuResources,
        );

        const featureIdTexture = primitive.featureIds[0];
        expect(statistics.geometryByteLength).toBe(0);
        expect(statistics.texturesByteLength).toBe(
          gpuResources.getTexture(featureIdTexture.textureReader).sizeInBytes,
        );
      });
    });

    it("_countBinaryMetadata does not update statistics for primitive without metadata", function () {
      return loadGltf(boxTexturedBinary).then(function (gpuResources) {
        const statistics = new ModelStatistics();
        const model = mockModel(gpuResources);

        PrimitiveStatisticsPipelineStage._countBinaryMetadata(
          statistics,
          model,
        );

        expect(statistics.geometryByteLength).toBe(0);
      });
    });

    it("_countBinaryMetadata updates statistics for property tables", function () {
      return loadGltf(buildingsMetadata).then(function (gpuResources) {
        const statistics = new ModelStatistics();
        const model = mockModel(gpuResources);

        PrimitiveStatisticsPipelineStage._countBinaryMetadata(
          statistics,
          model,
        );

        const structuralMetadata = model.structuralMetadata;
        const propertyTable = structuralMetadata.getPropertyTable(0);

        expect(statistics.propertyTablesByteLength).toBe(
          propertyTable.byteLength,
        );
      });
    });

    it("_countBinaryMetadata does not update statistics for property attributes", function () {
      return loadGltf(pointCloudWithPropertyAttributes).then(
        function (gpuResources) {
          const statistics = new ModelStatistics();
          const model = mockModel(gpuResources);

          PrimitiveStatisticsPipelineStage._countBinaryMetadata(
            statistics,
            model,
          );

          expect(statistics.geometryByteLength).toBe(0);
        },
      );
    });

    it("_countBinaryMetadata updates statistics for propertyTextures", function () {
      return loadGltf(simplePropertyTexture).then(function (gpuResources) {
        const statistics = new ModelStatistics();
        const model = mockModel(gpuResources);

        PrimitiveStatisticsPipelineStage._countBinaryMetadata(
          statistics,
          model,
        );

        // everything shares the same texture, so the memory is only counted
        // once.
        const structuralMetadata = model.structuralMetadata;
        const propertyTexture1 = structuralMetadata.getPropertyTexture(0);
        const property = propertyTexture1.getProperty("insideTemperature");
        const textureSize = gpuResources.getTexture(
          property.textureReader,
        ).sizeInBytes;

        expect(statistics.texturesByteLength).toBe(textureSize);
      });
    });
  },
  "WebGL",
);
