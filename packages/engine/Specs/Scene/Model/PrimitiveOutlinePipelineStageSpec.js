import { Color, ComponentDatatype, combine } from "@cesium/core";
import {
  GltfLoader,
  PrimitiveOutlinePipelineStage,
  ShaderBuilder,
  _shadersPrimitiveOutlineStageVS,
  _shadersPrimitiveOutlineStageFS,
  Resource,
  ResourceCache,
} from "../../../index.js";
import createContext from "../../../../../Specs/createContext.js";
import createScene from "../../../../../Specs/createScene.js";
import ShaderBuilderTester from "../../../../../Specs/ShaderBuilderTester.js";
import loadModelGpuResources from "./loadModelGpuResources.js";

describe(
  "Scene/Model/PrimitiveOutlinePipelineStage",
  function () {
    const boxWithPrimitiveOutline =
      "./Data/Models/glTF-2.0/BoxWithPrimitiveOutline/glTF/BoxWithPrimitiveOutline.gltf";

    let scene;
    const gltfLoaders = [];
    const resources = [];

    beforeAll(function () {
      scene = createScene();
    });

    afterAll(function () {
      scene.destroyForSpecs();
    });

    function cleanup(resourcesArray) {
      for (let i = 0; i < resourcesArray.length; i++) {
        const resource = resourcesArray[i];
        if (!resource.isDestroyed()) {
          resource.destroy();
        }
      }
      resourcesArray.length = 0;
    }

    afterEach(function () {
      cleanup(resources);
      cleanup(gltfLoaders);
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

    function mockRenderResources(gpuResources) {
      return {
        model: {
          outlineColor: Color.RED,
          showOutline: false,
          gpuResources: gpuResources,
        },
        shaderBuilder: new ShaderBuilder(),
        uniformMap: {},
        attributes: [],
        attributeIndex: 1,
      };
    }

    it("Processes model with CESIUM_primitive_outline extension", function () {
      return loadGltf(boxWithPrimitiveOutline).then(function (gpuResources) {
        const components = gpuResources.components;
        const [node] = components.nodes;
        const [primitive] = node.primitives;
        const frameState = scene.frameState;
        const renderResources = mockRenderResources(gpuResources);

        PrimitiveOutlinePipelineStage.process(
          renderResources,
          primitive,
          frameState,
        );

        const context = frameState.context;
        const outlineTexture = context.cache.modelOutliningCache.outlineTexture;

        const uniformMap = renderResources.uniformMap;
        expect(uniformMap.model_outlineTexture()).toBe(outlineTexture);
        expect(uniformMap.model_outlineColor()).toBe(Color.RED);
        expect(uniformMap.model_showOutline()).toBe(false);

        const shaderBuilder = renderResources.shaderBuilder;

        ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, [
          "HAS_PRIMITIVE_OUTLINE",
        ]);
        ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
          "HAS_PRIMITIVE_OUTLINE",
        ]);
        ShaderBuilderTester.expectHasAttributes(shaderBuilder, undefined, [
          "in vec3 a_outlineCoordinates;",
        ]);
        ShaderBuilderTester.expectVertexVaryings(shaderBuilder, [
          "out vec3 v_outlineCoordinates;",
        ]);
        ShaderBuilderTester.expectFragmentVaryings(shaderBuilder, [
          "in vec3 v_outlineCoordinates;",
        ]);
        ShaderBuilderTester.expectHasVertexUniforms(shaderBuilder, []);
        ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
          "uniform bool model_showOutline;",
          "uniform sampler2D model_outlineTexture;",
          "uniform vec4 model_outlineColor;",
        ]);
        ShaderBuilderTester.expectVertexLinesEqual(shaderBuilder, [
          _shadersPrimitiveOutlineStageVS,
        ]);
        ShaderBuilderTester.expectFragmentLinesEqual(shaderBuilder, [
          _shadersPrimitiveOutlineStageFS,
        ]);

        const attributes = renderResources.attributes;
        expect(attributes.length).toBe(1);
        const [outlineCoordinates] = attributes;

        expect(outlineCoordinates.index).toBe(1);
        expect(outlineCoordinates.vertexBuffer).toBe(
          gpuResources.getVertexBuffer(primitive.outlineCoordinates),
        );
        expect(outlineCoordinates.componentsPerAttribute).toBe(3);
        expect(outlineCoordinates.componentDatatype).toBe(
          ComponentDatatype.FLOAT,
        );
        expect(outlineCoordinates.offsetInBytes).toBe(0);
        expect(outlineCoordinates.strideInBytes).not.toBeDefined();
        expect(outlineCoordinates.normalize).toBe(false);
      });
    });

    describe("outline texture", function () {
      let context;

      beforeEach(function () {
        context = createContext();
      });

      afterEach(function () {
        context.destroyForSpecs();
      });

      function getOutlineTexture(gpuResources) {
        const [node] = gpuResources.components.nodes;
        const [primitive] = node.primitives;
        const renderResources = mockRenderResources(gpuResources);
        PrimitiveOutlinePipelineStage.process(renderResources, primitive, {
          context: context,
        });
        return renderResources.uniformMap.model_outlineTexture();
      }

      it("creates the texture on the first run", async function () {
        const gpuResources = await loadGltf(boxWithPrimitiveOutline);
        const cache = context.cache;

        expect(cache.modelOutliningCache).not.toBeDefined();

        const texture = getOutlineTexture(gpuResources);
        expect(texture).toBeDefined();
        expect(cache.modelOutliningCache.outlineTexture).toBe(texture);
      });

      it("uses a cached texture on subsequent runs", async function () {
        const gpuResources = await loadGltf(boxWithPrimitiveOutline);
        const cache = context.cache;

        expect(cache.modelOutliningCache).not.toBeDefined();

        const texture = getOutlineTexture(gpuResources);
        const texture2 = getOutlineTexture(gpuResources);

        expect(texture2).toBe(texture);
        expect(texture).toBeDefined();
        expect(cache.modelOutliningCache.outlineTexture).toBe(texture);
      });
    });
  },
  "WebGL",
);
