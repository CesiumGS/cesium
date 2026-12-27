import { combine, defined } from "@cesium/core";
import {
  GltfLoader,
  InstanceAttributeSemantic,
  ModelComponents,
  ModelStatistics,
  ModelType,
  PickingPipelineStage,
  ShaderBuilder,
  Resource,
  ResourceCache,
} from "../../../index.js";
import createScene from "../../../../../Specs/createScene.js";
import ShaderBuilderTester from "../../../../../Specs/ShaderBuilderTester.js";
import waitForLoaderProcess from "../../../../../Specs/waitForLoaderProcess.js";

describe(
  "Scene/Model/PickingPipelineStage",
  function () {
    const boxVertexColors =
      "./Data/Models/glTF-2.0/BoxVertexColors/glTF/BoxVertexColors.gltf";
    const boxInstanced =
      "./Data/Models/glTF-2.0/BoxInstanced/glTF/box-instanced.gltf";
    const microcosm = "./Data/Models/glTF-2.0/Microcosm/glTF/microcosm.gltf";

    const mockIdObject = {};

    let scene;
    const gltfLoaders = [];

    beforeAll(function () {
      scene = createScene();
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
        incrementallyLoadTexture: false,
      });
    }

    async function loadGltf(gltfPath, options) {
      const gltfLoader = new GltfLoader(getOptions(gltfPath, options));
      gltfLoaders.push(gltfLoader);
      await gltfLoader.load();
      await waitForLoaderProcess(gltfLoader, scene);
      return gltfLoader;
    }

    function mockRenderResources() {
      return {
        attributes: [],
        attributeIndex: 1,
        pickId: undefined,
        shaderBuilder: new ShaderBuilder(),
        model: {
          _pipelineResources: [],
          _pickIds: [],
          statistics: new ModelStatistics(),
          type: ModelType.GLTF,
          hasDrapedVectors: () => false,
        },
        runtimePrimitive: {
          primitive: {},
        },
        runtimeNode: {
          node: {},
        },
        uniformMap: {},
      };
    }

    function expectUniformMap(uniformMap, expected) {
      for (const key in expected) {
        if (expected.hasOwnProperty(key)) {
          const expectedValue = expected[key];
          const uniformFunction = uniformMap[key];
          expect(uniformFunction).toBeDefined();
          expect(uniformFunction()).toEqual(expectedValue);
        }
      }
    }

    function verifyPickObject(pickObject, renderResources, instanceId) {
      const model = renderResources.model;

      expect(pickObject).toBeDefined();

      if (ModelType.is3DTiles(model.type)) {
        const content = model.content;
        expect(pickObject.primitive).toEqual(content.tileset);
        expect(pickObject.content).toEqual(content);
      } else {
        expect(pickObject.primitive).toEqual(model);
      }

      if (defined(instanceId)) {
        expect(pickObject.instanceId).toEqual(instanceId);
      }

      const detailPickObject = pickObject.detail;
      expect(detailPickObject).toBeDefined();
      expect(detailPickObject.model).toEqual(model);
      expect(detailPickObject.node).toEqual(renderResources.runtimeNode);
      expect(detailPickObject.primitive).toEqual(
        renderResources.runtimePrimitive,
      );
    }

    it("returns model.pickObject if defined", function () {
      const renderResources = mockRenderResources();
      const customPickObject = {
        primitive: {
          id: "custom",
        },
      };
      renderResources.model.pickObject = customPickObject;

      return loadGltf(boxVertexColors).then(function (gltfLoader) {
        const components = gltfLoader.components;
        const primitive = components.nodes[0].primitives[0];

        const frameState = scene.frameState;
        const context = frameState.context;
        // Reset pick objects.
        context._pickObjects = new Map();

        PickingPipelineStage.process(renderResources, primitive, frameState);

        const shaderBuilder = renderResources.shaderBuilder;
        ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
          "uniform vec4 czm_pickColor;",
        ]);

        const pickObject = context._pickObjects.values().next().value;
        expect(pickObject).toBe(customPickObject);

        const uniformMap = renderResources.uniformMap;
        expect(uniformMap.czm_pickColor).toBeDefined();
        expect(uniformMap.czm_pickColor()).toBeDefined();

        expect(renderResources.model._pipelineResources.length).toEqual(1);
        expect(renderResources.model._pickIds.length).toEqual(1);

        expect(renderResources.pickId).toEqual("czm_pickColor");
      });
    });

    it("sets the picking variables in render resources for 3D Tiles", function () {
      const renderResources = mockRenderResources();
      renderResources.model.type = ModelType.TILE_GLTF;

      // Setting the content property makes PickingPipelineStage handle this
      // as part of a tileset.
      renderResources.model.content = {
        tileset: {},
      };

      return loadGltf(boxVertexColors).then(function (gltfLoader) {
        const components = gltfLoader.components;
        const primitive = components.nodes[0].primitives[0];

        const frameState = scene.frameState;
        const context = frameState.context;
        // Reset pick objects.
        context._pickObjects = new Map();

        PickingPipelineStage.process(renderResources, primitive, frameState);

        const shaderBuilder = renderResources.shaderBuilder;
        ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
          "uniform vec4 czm_pickColor;",
        ]);

        const pickObject = context._pickObjects.values().next().value;
        verifyPickObject(pickObject, renderResources);

        const uniformMap = renderResources.uniformMap;
        expect(uniformMap.czm_pickColor).toBeDefined();
        expect(uniformMap.czm_pickColor()).toBeDefined();

        expect(renderResources.model._pipelineResources.length).toEqual(1);
        expect(renderResources.model._pickIds.length).toEqual(1);

        expect(renderResources.pickId).toEqual("czm_pickColor");
      });
    });

    it("sets the picking variables in render resources for models", function () {
      const renderResources = mockRenderResources();

      return loadGltf(boxVertexColors).then(function (gltfLoader) {
        const components = gltfLoader.components;
        const primitive = components.nodes[0].primitives[0];

        const frameState = scene.frameState;
        const context = frameState.context;
        // Reset pick objects.
        context._pickObjects = new Map();

        PickingPipelineStage.process(renderResources, primitive, frameState);

        const shaderBuilder = renderResources.shaderBuilder;
        ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
          "uniform vec4 czm_pickColor;",
        ]);

        const pickObject = context._pickObjects.values().next().value;
        verifyPickObject(pickObject, renderResources);

        const uniformMap = renderResources.uniformMap;
        expect(uniformMap.czm_pickColor).toBeDefined();
        expect(uniformMap.czm_pickColor()).toBeDefined();

        expect(renderResources.model._pipelineResources.length).toEqual(1);
        expect(renderResources.model._pickIds.length).toEqual(1);

        expect(renderResources.pickId).toEqual("czm_pickColor");
      });
    });

    it("sets value for pick object id if model has an id defined", function () {
      const renderResources = mockRenderResources();
      renderResources.model.id = mockIdObject;

      return loadGltf(boxVertexColors).then(function (gltfLoader) {
        const components = gltfLoader.components;
        const primitive = components.nodes[0].primitives[0];

        const frameState = scene.frameState;
        const context = frameState.context;
        // Reset pick objects.
        context._pickObjects = new Map();

        PickingPipelineStage.process(renderResources, primitive, frameState);

        const shaderBuilder = renderResources.shaderBuilder;
        ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
          "uniform vec4 czm_pickColor;",
        ]);

        const pickObject = context._pickObjects.values().next().value;
        verifyPickObject(pickObject, renderResources, undefined);
        expect(pickObject.id).toBe(mockIdObject);

        const uniformMap = renderResources.uniformMap;
        expect(uniformMap.czm_pickColor).toBeDefined();
        expect(uniformMap.czm_pickColor()).toBeDefined();

        expect(renderResources.model._pipelineResources.length).toEqual(1);
        expect(renderResources.model._pickIds.length).toEqual(1);

        expect(renderResources.pickId).toEqual("czm_pickColor");
      });
    });

    it("sets the picking variables in render resources with instancing", function () {
      const renderResources = mockRenderResources();
      renderResources.instanceCount = 4;
      renderResources.runtimeNode.node.instances = {
        featureIds: [{}, {}],
      };

      return loadGltf(boxInstanced).then(function (gltfLoader) {
        const components = gltfLoader.components;
        const primitive = components.nodes[0].primitives[0];
        renderResources.runtimeNode.node = components.nodes[0];

        const frameState = scene.frameState;
        const context = frameState.context;
        // Reset pick objects.
        context._pickObjects = new Map();

        PickingPipelineStage.process(renderResources, primitive, frameState);

        const shaderBuilder = renderResources.shaderBuilder;
        ShaderBuilderTester.expectHasAttributes(shaderBuilder, undefined, [
          "in vec4 a_pickColor;",
        ]);

        ShaderBuilderTester.expectVertexVaryings(shaderBuilder, [
          "out vec4 v_pickColor;",
        ]);
        ShaderBuilderTester.expectFragmentVaryings(shaderBuilder, [
          "in vec4 v_pickColor;",
        ]);

        let i = 0;
        for (const key in context._pickObjects) {
          if (context._pickObjects.hasOwnProperty(key)) {
            const pickObject = context._pickObjects.get(key);
            verifyPickObject(pickObject, renderResources, i++);
          }
        }

        const pickIdAttribute = renderResources.attributes[0];
        expect(pickIdAttribute).toBeDefined();
        expect(pickIdAttribute.index).toEqual(1);
        // Each time an attribute is added, the attribute index should be incremented.
        expect(renderResources.attributeIndex).toEqual(2);
        expect(pickIdAttribute.vertexBuffer).toBeDefined();
        expect(pickIdAttribute.vertexBuffer.sizeInBytes).toEqual(
          renderResources.instanceCount * 4,
        );
        expect(pickIdAttribute.instanceDivisor).toEqual(1);

        expect(renderResources.model._pipelineResources.length).toEqual(5);
        expect(renderResources.model._pickIds.length).toEqual(4);

        const statistics = renderResources.model.statistics;
        expect(statistics.geometryByteLength).toBe(
          renderResources.instanceCount * 4,
        );

        expect(renderResources.pickId).toEqual("v_pickColor");
      });
    });

    it("appends instanced pick IDs to model._pickIds without overwriting earlier primitives", function () {
      const sharedModel = {
        _pipelineResources: [],
        _pickIds: [],
        statistics: new ModelStatistics(),
        type: ModelType.GLTF,
        id: "initial-id",
        hasDrapedVectors: () => false,
      };

      const plainResources = mockRenderResources();
      plainResources.model = sharedModel;

      const instancedResourcesA = mockRenderResources();
      instancedResourcesA.model = sharedModel;
      instancedResourcesA.instanceCount = 4;

      const instancedResourcesB = mockRenderResources();
      instancedResourcesB.model = sharedModel;
      instancedResourcesB.instanceCount = 4;

      return Promise.all([
        loadGltf(boxVertexColors),
        loadGltf(boxInstanced),
      ]).then(function ([plainLoader, instancedLoader]) {
        const plainPrimitive = plainLoader.components.nodes[0].primitives[0];
        const instancedNode = instancedLoader.components.nodes[0];
        const instancedPrimitive = instancedNode.primitives[0];
        instancedResourcesA.runtimeNode.node = instancedNode;
        instancedResourcesB.runtimeNode.node = instancedNode;

        const frameState = scene.frameState;
        frameState.context._pickObjects = new Map();

        PickingPipelineStage.process(
          plainResources,
          plainPrimitive,
          frameState,
        );
        PickingPipelineStage.process(
          instancedResourcesA,
          instancedPrimitive,
          frameState,
        );
        PickingPipelineStage.process(
          instancedResourcesB,
          instancedPrimitive,
          frameState,
        );

        expect(sharedModel._pickIds.length).toEqual(9);
        expect(sharedModel._pickIds[0].object.primitive).toEqual(sharedModel);
        expect(sharedModel._pickIds[0].object.instanceId).toBeUndefined();
        for (let i = 0; i < 4; i++) {
          expect(sharedModel._pickIds[1 + i].object.instanceId).toEqual(i);
          expect(sharedModel._pickIds[5 + i].object.instanceId).toEqual(i);
        }
      });
    });

    it("sets featureId on instanced pick objects from EXT_instance_features attribute without a property table", function () {
      const renderResources = mockRenderResources();
      renderResources.instanceCount = 4;
      renderResources.model.instanceFeatureIdLabel = "partId";

      const featureIdAttr = new ModelComponents.Attribute();
      featureIdAttr.semantic = InstanceAttributeSemantic.FEATURE_ID;
      featureIdAttr.setIndex = 0;
      featureIdAttr.typedArray = new Uint16Array([101, 102, 999, 104]);

      const featureIdSet = new ModelComponents.FeatureIdAttribute();
      featureIdSet.featureCount = 3;
      featureIdSet.nullFeatureId = 999;
      featureIdSet.setIndex = 0;
      featureIdSet.label = "partId";
      featureIdSet.positionalLabel = "instanceFeatureId_0";

      const instances = new ModelComponents.Instances();
      instances.attributes = [featureIdAttr];
      instances.featureIds = [featureIdSet];
      renderResources.runtimeNode.node = { instances: instances };

      const frameState = scene.frameState;
      frameState.context._pickObjects = new Map();

      PickingPipelineStage.process(renderResources, {}, frameState);

      const pickIds = renderResources.model._pickIds;
      expect(pickIds.length).toEqual(4);
      expect(pickIds[0].object.instanceId).toEqual(0);
      expect(pickIds[0].object.featureId).toEqual(101);
      expect(pickIds[1].object.instanceId).toEqual(1);
      expect(pickIds[1].object.featureId).toEqual(102);
      expect(pickIds[2].object.instanceId).toEqual(2);
      expect(pickIds[2].object.featureId).toBeUndefined();
      expect(pickIds[3].object.instanceId).toEqual(3);
      expect(pickIds[3].object.featureId).toEqual(104);
    });

    it("sets featureId on instanced pick objects from implicit EXT_instance_features without a property table", function () {
      const renderResources = mockRenderResources();
      renderResources.instanceCount = 4;
      renderResources.model.instanceFeatureIdLabel = "instanceFeatureId_0";

      const implicitRange = new ModelComponents.FeatureIdImplicitRange();
      implicitRange.featureCount = 2;
      implicitRange.nullFeatureId = 11;
      implicitRange.offset = 10;
      implicitRange.repeat = 2;
      implicitRange.positionalLabel = "instanceFeatureId_0";

      const instances = new ModelComponents.Instances();
      instances.featureIds = [implicitRange];
      renderResources.runtimeNode.node = { instances: instances };

      const frameState = scene.frameState;
      frameState.context._pickObjects = new Map();

      PickingPipelineStage.process(renderResources, {}, frameState);

      const pickIds = renderResources.model._pickIds;
      expect(pickIds.length).toEqual(4);
      expect(pickIds[0].object.featureId).toEqual(10);
      expect(pickIds[1].object.featureId).toEqual(10);
      expect(pickIds[2].object.featureId).toBeUndefined();
      expect(pickIds[3].object.featureId).toBeUndefined();
    });

    it("sets the picking variables in render resources with feature ID textures", function () {
      const mockModelFeatureTable = {
        batchTexture: {
          pickTexture: "mockPickTexture",
        },
      };

      const renderResources = mockRenderResources();
      renderResources.hasPropertyTable = true;
      renderResources.model.featureIdLabel = "featureId_0";
      renderResources.model.featureTables = [mockModelFeatureTable];

      return loadGltf(microcosm).then(function (gltfLoader) {
        const components = gltfLoader.components;
        const primitive = components.nodes[0].primitives[0];

        const frameState = scene.frameState;
        const context = frameState.context;
        // Reset pick objects.
        context._pickObjects = new Map();

        PickingPipelineStage.process(renderResources, primitive, frameState);

        const expectedUniforms = {
          model_pickTexture: mockModelFeatureTable.batchTexture.pickTexture,
        };
        expectUniformMap(renderResources.uniformMap, expectedUniforms);

        const shaderBuilder = renderResources.shaderBuilder;
        ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
          "uniform sampler2D model_pickTexture;",
        ]);

        expect(renderResources.pickId).toEqual(
          "((selectedFeature.id < int(model_featuresLength)) ? texture(model_pickTexture, selectedFeature.st) : vec4(0.0))",
        );
      });
    });
  },
  "WebGL",
);
