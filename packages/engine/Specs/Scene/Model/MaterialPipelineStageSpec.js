import { Cartesian3, Cartesian4, Matrix3, combine } from "@cesium/core";
import {
  _shadersMaterialStageFS,
  AlphaMode,
  ClassificationType,
  GltfLoader,
  LightingModel,
  MaterialPipelineStage,
  ModelAlphaOptions,
  ModelGpuResources,
  ModelStatistics,
  ModelLightingOptions,
  ModelComponents,
  Pass,
  RenderState,
  Resource,
  ResourceCache,
  ShaderBuilder,
  ShaderDestination,
} from "../../../index.js";
import createScene from "../../../../../Specs/createScene.js";
import ShaderBuilderTester from "../../../../../Specs/ShaderBuilderTester.js";
import loadModelGpuResources from "./loadModelGpuResources.js";

describe(
  "Scene/Model/MaterialPipelineStage",
  function () {
    let scene;
    const gltfLoaders = [];

    beforeAll(function () {
      scene = createScene();
    });

    afterAll(function () {
      scene.destroyForSpecs();
    });

    const mockFrameState = {
      context: {
        defaultTexture: {},
        defaultNormalTexture: {},
        defaultEmissiveTexture: {},
      },
      pixelRatio: 1.0,
    };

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

    const boomBox = "./Data/Models/glTF-2.0/BoomBox/glTF/BoomBox.gltf";
    const boomBoxSpecularGlossiness =
      "./Data/Models/glTF-2.0/BoomBox/glTF-pbrSpecularGlossiness/BoomBox.gltf";
    const boxUnlit = "./Data/Models/glTF-2.0/UnlitTest/glTF/UnlitTest.gltf";
    const boxNoNormals =
      "./Data/Models/glTF-2.0/BoxNoNormals/glTF/BoxNoNormals.gltf";
    const boxScaledNormalTexture =
      "./Data/Models/glTF-2.0/BoxScaledNormalTexture/glTF/BoxScaledNormalTexture.gltf";
    const triangle = "./Data/Models/glTF-2.0/Triangle/glTF/Triangle.gltf";
    const twoSidedPlane =
      "./Data/Models/glTF-2.0/TwoSidedPlane/glTF/TwoSidedPlane.gltf";
    const specularTestData =
      "./Data/Models/glTF-2.0/BoxSpecular/glTF/BoxSpecular.gltf";
    const anisotropyTestData =
      "./Data/Models/glTF-2.0/BoxAnisotropy/glTF/BoxAnisotropy.gltf";
    const clearcoatTestData =
      "./Data/Models/glTF-2.0/BoxClearcoat/glTF/BoxClearcoat.gltf";
    const pointStyleTestData =
      "./Data/Models/glTF-2.0/StyledPoints/points-r5-g8-b14-y10.gltf";
    const constantLodTestData =
      "./Data/Models/glTF-2.0/ConstantLod/gltf/ConstantLod_Checker.gltf";
    const constantLodNormalMap =
      "./Data/Models/glTF-2.0/ConstantLod/gltf/ConstantLod_NormalMap.gltf";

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

    function mockRenderResources(classificationType, gpuResources) {
      return {
        shaderBuilder: new ShaderBuilder(),
        uniformMap: {},
        lightingOptions: new ModelLightingOptions(),
        alphaOptions: new ModelAlphaOptions(),
        renderStateOptions: RenderState.getState(RenderState.fromCache()),
        model: {
          statistics: new ModelStatistics(),
          classificationType: classificationType,
          gpuResources:
            gpuResources ??
            new ModelGpuResources({ modelSource: { components: {} } }),
        },
      };
    }

    it("processes default material", async function () {
      const gpuResources = await loadGltf(triangle);
      const primitive = gpuResources.components.nodes[0].primitives[0];

      const renderResources = mockRenderResources(undefined, gpuResources);
      const { shaderBuilder, uniformMap } = renderResources;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);

      ShaderBuilderTester.expectHasVertexUniforms(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, []);

      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "USE_METALLIC_ROUGHNESS",
      ]);

      const expectedUniforms = {};
      expectUniformMap(uniformMap, expectedUniforms);
    });

    it("adds material and metallic roughness uniforms", async function () {
      const gpuResources = await loadGltf(boomBox);
      const primitive = gpuResources.components.nodes[0].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      const { shaderBuilder, uniformMap } = renderResources;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);

      ShaderBuilderTester.expectHasVertexUniforms(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
        "uniform sampler2D u_baseColorTexture;",
        "uniform sampler2D u_emissiveTexture;",
        "uniform sampler2D u_metallicRoughnessTexture;",
        "uniform sampler2D u_normalTexture;",
        "uniform sampler2D u_occlusionTexture;",
        "uniform vec3 u_emissiveFactor;",
      ]);

      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_BASE_COLOR_TEXTURE",
        "HAS_EMISSIVE_FACTOR",
        "HAS_EMISSIVE_TEXTURE",
        "HAS_METALLIC_ROUGHNESS_TEXTURE",
        "HAS_NORMAL_TEXTURE",
        "HAS_OCCLUSION_TEXTURE",
        "TEXCOORD_BASE_COLOR v_texCoord_0",
        "TEXCOORD_EMISSIVE v_texCoord_0",
        "TEXCOORD_METALLIC_ROUGHNESS v_texCoord_0",
        "TEXCOORD_NORMAL v_texCoord_0",
        "TEXCOORD_OCCLUSION v_texCoord_0",
        "USE_METALLIC_ROUGHNESS",
      ]);

      const metallicRoughness = primitive.material.metallicRoughness;
      const material = primitive.material;
      const expectedUniforms = {
        u_emissiveTexture: gpuResources.getTexture(material.emissiveTexture),
        u_emissiveFactor: material.emissiveFactor,
        u_normalTexture: gpuResources.getTexture(material.normalTexture),
        u_occlusionTexture: gpuResources.getTexture(material.occlusionTexture),
        u_baseColorTexture: gpuResources.getTexture(
          metallicRoughness.baseColorTexture,
        ),
        u_metallicRoughnessTexture: gpuResources.getTexture(
          metallicRoughness.metallicRoughnessTexture,
        ),
      };
      expectUniformMap(uniformMap, expectedUniforms);
    });

    it("adds metallic roughness uniforms without defaults", async function () {
      const gpuResources = await loadGltf(boomBox);
      const primitive = gpuResources.components.nodes[0].primitives[0];

      const metallicRoughness = primitive.material.metallicRoughness;
      metallicRoughness.baseColorFactor = new Cartesian4(0.5, 0.5, 0.5, 0.5);
      metallicRoughness.metallicFactor = 0.5;
      metallicRoughness.roughnessFactor = 0.5;

      const renderResources = mockRenderResources(undefined, gpuResources);
      const { shaderBuilder, uniformMap } = renderResources;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);

      ShaderBuilderTester.expectHasVertexUniforms(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
        "uniform float u_metallicFactor;",
        "uniform float u_roughnessFactor;",
        "uniform sampler2D u_baseColorTexture;",
        "uniform sampler2D u_emissiveTexture;",
        "uniform sampler2D u_metallicRoughnessTexture;",
        "uniform sampler2D u_normalTexture;",
        "uniform sampler2D u_occlusionTexture;",
        "uniform vec3 u_emissiveFactor;",
        "uniform vec4 u_baseColorFactor;",
      ]);

      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_BASE_COLOR_FACTOR",
        "HAS_BASE_COLOR_TEXTURE",
        "HAS_EMISSIVE_FACTOR",
        "HAS_EMISSIVE_TEXTURE",
        "HAS_METALLIC_FACTOR",
        "HAS_METALLIC_ROUGHNESS_TEXTURE",
        "HAS_NORMAL_TEXTURE",
        "HAS_OCCLUSION_TEXTURE",
        "HAS_ROUGHNESS_FACTOR",
        "TEXCOORD_BASE_COLOR v_texCoord_0",
        "TEXCOORD_EMISSIVE v_texCoord_0",
        "TEXCOORD_METALLIC_ROUGHNESS v_texCoord_0",
        "TEXCOORD_NORMAL v_texCoord_0",
        "TEXCOORD_OCCLUSION v_texCoord_0",
        "USE_METALLIC_ROUGHNESS",
      ]);

      const expectedUniforms = {
        u_baseColorTexture: gpuResources.getTexture(
          metallicRoughness.baseColorTexture,
        ),
        u_baseColorFactor: metallicRoughness.baseColorFactor,
        u_metallicRoughnessTexture: gpuResources.getTexture(
          metallicRoughness.metallicRoughnessTexture,
        ),
        u_metallicFactor: metallicRoughness.metallicFactor,
        u_roughnessFactor: metallicRoughness.roughnessFactor,
      };
      expectUniformMap(uniformMap, expectedUniforms);
    });

    it("doesn't add emissive uniforms when emissive factor is default", async function () {
      const gpuResources = await loadGltf(boomBox);
      const primitive = gpuResources.components.nodes[0].primitives[0];

      const material = primitive.material;
      material.emissiveFactor = Cartesian3.clone(
        ModelComponents.Material.DEFAULT_EMISSIVE_FACTOR,
      );
      const metallicRoughness = material.metallicRoughness;

      const renderResources = mockRenderResources(undefined, gpuResources);
      const { shaderBuilder, uniformMap } = renderResources;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);

      ShaderBuilderTester.expectHasVertexUniforms(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
        "uniform sampler2D u_baseColorTexture;",
        "uniform sampler2D u_metallicRoughnessTexture;",
        "uniform sampler2D u_normalTexture;",
        "uniform sampler2D u_occlusionTexture;",
      ]);

      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_BASE_COLOR_TEXTURE",
        "HAS_METALLIC_ROUGHNESS_TEXTURE",
        "HAS_NORMAL_TEXTURE",
        "HAS_OCCLUSION_TEXTURE",
        "TEXCOORD_BASE_COLOR v_texCoord_0",
        "TEXCOORD_METALLIC_ROUGHNESS v_texCoord_0",
        "TEXCOORD_NORMAL v_texCoord_0",
        "TEXCOORD_OCCLUSION v_texCoord_0",
        "USE_METALLIC_ROUGHNESS",
      ]);

      const expectedUniforms = {
        u_normalTexture: gpuResources.getTexture(material.normalTexture),
        u_occlusionTexture: gpuResources.getTexture(material.occlusionTexture),
        u_baseColorTexture: gpuResources.getTexture(
          metallicRoughness.baseColorTexture,
        ),
        u_metallicRoughnessTexture: gpuResources.getTexture(
          metallicRoughness.metallicRoughnessTexture,
        ),
      };
      expectUniformMap(uniformMap, expectedUniforms);
    });

    it("adds emissiveStrength uniforms when KHR_materials_emissive_strength is present", async function () {
      const gpuResources = await loadGltf(boomBox);
      const primitive = gpuResources.components.nodes[0].primitives[0];

      const material = primitive.material;
      material.emissiveStrength = {
        emissiveStrength: 12,
      };
      const metallicRoughness = material.metallicRoughness;
      const renderResources = mockRenderResources(undefined, gpuResources);
      const { shaderBuilder, uniformMap } = renderResources;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);

      ShaderBuilderTester.expectHasVertexUniforms(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
        "uniform sampler2D u_baseColorTexture;",
        "uniform sampler2D u_metallicRoughnessTexture;",
        "uniform sampler2D u_normalTexture;",
        "uniform sampler2D u_occlusionTexture;",
        "uniform sampler2D u_emissiveTexture;",
        "uniform vec3 u_emissiveFactor;",
        "uniform float u_emissiveStrength;",
      ]);

      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_BASE_COLOR_TEXTURE",
        "HAS_EMISSIVE_FACTOR",
        "HAS_EMISSIVE_TEXTURE",
        "HAS_METALLIC_ROUGHNESS_TEXTURE",
        "HAS_NORMAL_TEXTURE",
        "HAS_OCCLUSION_TEXTURE",
        "TEXCOORD_BASE_COLOR v_texCoord_0",
        "TEXCOORD_METALLIC_ROUGHNESS v_texCoord_0",
        "TEXCOORD_NORMAL v_texCoord_0",
        "TEXCOORD_EMISSIVE v_texCoord_0",
        "TEXCOORD_OCCLUSION v_texCoord_0",
        "USE_METALLIC_ROUGHNESS",
        "HAS_EMISSIVE_STRENGTH",
      ]);

      const expectedUniforms = {
        u_normalTexture: gpuResources.getTexture(material.normalTexture),
        u_occlusionTexture: gpuResources.getTexture(material.occlusionTexture),
        u_baseColorTexture: gpuResources.getTexture(
          metallicRoughness.baseColorTexture,
        ),
        u_metallicRoughnessTexture: gpuResources.getTexture(
          metallicRoughness.metallicRoughnessTexture,
        ),
        u_emissiveStrength: material.emissiveStrength.emissiveStrength,
      };
      expectUniformMap(uniformMap, expectedUniforms);
    });

    it("adds specular glossiness uniforms", async function () {
      const gpuResources = await loadGltf(boomBoxSpecularGlossiness);
      const primitive = gpuResources.components.nodes[0].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      const { shaderBuilder, uniformMap } = renderResources;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);
      ShaderBuilderTester.expectHasVertexUniforms(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
        "uniform float u_glossinessFactor;",
        "uniform sampler2D u_diffuseTexture;",
        "uniform sampler2D u_emissiveTexture;",
        "uniform sampler2D u_normalTexture;",
        "uniform sampler2D u_occlusionTexture;",
        "uniform sampler2D u_specularGlossinessTexture;",
        "uniform vec3 u_emissiveFactor;",
      ]);

      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_DIFFUSE_TEXTURE",
        "HAS_EMISSIVE_FACTOR",
        "HAS_EMISSIVE_TEXTURE",
        "HAS_GLOSSINESS_FACTOR",
        "HAS_NORMAL_TEXTURE",
        "HAS_OCCLUSION_TEXTURE",
        "HAS_SPECULAR_GLOSSINESS_TEXTURE",
        "TEXCOORD_DIFFUSE v_texCoord_0",
        "TEXCOORD_EMISSIVE v_texCoord_0",
        "TEXCOORD_NORMAL v_texCoord_0",
        "TEXCOORD_OCCLUSION v_texCoord_0",
        "TEXCOORD_SPECULAR_GLOSSINESS v_texCoord_0",
        "USE_SPECULAR_GLOSSINESS",
      ]);

      const specularGlossiness = primitive.material.specularGlossiness;
      const expectedUniforms = {
        u_diffuseTexture: gpuResources.getTexture(
          specularGlossiness.diffuseTexture,
        ),
        u_specularGlossinessTexture: gpuResources.getTexture(
          specularGlossiness.specularGlossinessTexture,
        ),
        u_glossinessFactor: specularGlossiness.glossinessFactor,
      };
      expectUniformMap(uniformMap, expectedUniforms);
    });

    it("adds specular glossiness uniforms without defaults", async function () {
      const gpuResources = await loadGltf(boomBoxSpecularGlossiness);
      const primitive = gpuResources.components.nodes[0].primitives[0];

      const specularGlossiness = primitive.material.specularGlossiness;
      specularGlossiness.diffuseFactor = new Cartesian4(0.5, 0.5, 0.5, 0.5);
      specularGlossiness.specularFactor = new Cartesian3(0.5, 0.5, 0.5);

      const renderResources = mockRenderResources(undefined, gpuResources);
      const { shaderBuilder, uniformMap } = renderResources;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);

      ShaderBuilderTester.expectHasVertexUniforms(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
        "uniform float u_glossinessFactor;",
        "uniform sampler2D u_diffuseTexture;",
        "uniform sampler2D u_emissiveTexture;",
        "uniform sampler2D u_normalTexture;",
        "uniform sampler2D u_occlusionTexture;",
        "uniform sampler2D u_specularGlossinessTexture;",
        "uniform vec3 u_emissiveFactor;",
        "uniform vec3 u_legacySpecularFactor;",
        "uniform vec4 u_diffuseFactor;",
      ]);

      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_DIFFUSE_FACTOR",
        "HAS_DIFFUSE_TEXTURE",
        "HAS_EMISSIVE_FACTOR",
        "HAS_EMISSIVE_TEXTURE",
        "HAS_GLOSSINESS_FACTOR",
        "HAS_NORMAL_TEXTURE",
        "HAS_OCCLUSION_TEXTURE",
        "HAS_LEGACY_SPECULAR_FACTOR",
        "HAS_SPECULAR_GLOSSINESS_TEXTURE",
        "TEXCOORD_DIFFUSE v_texCoord_0",
        "TEXCOORD_EMISSIVE v_texCoord_0",
        "TEXCOORD_NORMAL v_texCoord_0",
        "TEXCOORD_OCCLUSION v_texCoord_0",
        "TEXCOORD_SPECULAR_GLOSSINESS v_texCoord_0",
        "USE_SPECULAR_GLOSSINESS",
      ]);

      const expectedUniforms = {
        u_diffuseTexture: gpuResources.getTexture(
          specularGlossiness.diffuseTexture,
        ),
        u_diffuseFactor: specularGlossiness.diffuseFactor,
        u_specularGlossinessTexture: gpuResources.getTexture(
          specularGlossiness.specularGlossinessTexture,
        ),
        u_legacySpecularFactor: specularGlossiness.specularFactor,
        u_glossinessFactor: specularGlossiness.glossinessFactor,
      };
      expectUniformMap(uniformMap, expectedUniforms);
    });

    it("adds uniforms and defines for KHR_materials_specular", async function () {
      const gpuResources = await loadGltf(specularTestData);

      const primitive = gpuResources.components.nodes[1].primitives[0];

      const renderResources = mockRenderResources(undefined, gpuResources);
      const { shaderBuilder, uniformMap } = renderResources;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);
      ShaderBuilderTester.expectHasVertexUniforms(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
        "uniform float u_metallicFactor;",
        "uniform float u_specularFactor;",
        "uniform sampler2D u_baseColorTexture;",
        "uniform sampler2D u_specularColorTexture;",
        "uniform sampler2D u_specularTexture;",
        "uniform vec3 u_specularColorFactor;",
      ]);

      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_BASE_COLOR_TEXTURE",
        "HAS_METALLIC_FACTOR",
        "HAS_SPECULAR_COLOR_FACTOR",
        "HAS_SPECULAR_COLOR_TEXTURE",
        "HAS_SPECULAR_FACTOR",
        "HAS_SPECULAR_TEXTURE",
        "TEXCOORD_BASE_COLOR v_texCoord_0",
        "TEXCOORD_SPECULAR v_texCoord_0",
        "TEXCOORD_SPECULAR_COLOR v_texCoord_0",
        "USE_METALLIC_ROUGHNESS",
        "USE_SPECULAR",
      ]);

      const {
        specularFactor,
        specularTexture,
        specularColorFactor,
        specularColorTexture,
      } = primitive.material.specular;
      const expectedUniforms = {
        u_specularFactor: specularFactor,
        u_specularColorFactor: specularColorFactor,
        u_specularTexture: gpuResources.getTexture(specularTexture),
        u_specularColorTexture: gpuResources.getTexture(specularColorTexture),
      };
      expectUniformMap(uniformMap, expectedUniforms);
    });

    it("adds uniforms and defines for KHR_materials_anisotropy", async function () {
      const gpuResources = await loadGltf(anisotropyTestData);

      const primitive = gpuResources.components.nodes[1].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);
      const { shaderBuilder, uniformMap } = renderResources;

      ShaderBuilderTester.expectHasVertexUniforms(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
        "uniform float u_metallicFactor;",
        "uniform sampler2D u_anisotropyTexture;",
        "uniform sampler2D u_baseColorTexture;",
        "uniform sampler2D u_normalTexture;",
        "uniform vec3 u_anisotropy;",
      ]);

      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_ANISOTROPY_TEXTURE",
        "HAS_BASE_COLOR_TEXTURE",
        "HAS_METALLIC_FACTOR",
        "HAS_NORMAL_TEXTURE",
        "TEXCOORD_ANISOTROPY v_texCoord_0",
        "TEXCOORD_BASE_COLOR v_texCoord_0",
        "TEXCOORD_NORMAL v_texCoord_0",
        "USE_ANISOTROPY",
        "USE_METALLIC_ROUGHNESS",
      ]);

      const { anisotropyStrength, anisotropyRotation, anisotropyTexture } =
        primitive.material.anisotropy;
      const expectedAnisotropy = Cartesian3.fromElements(
        Math.cos(anisotropyRotation),
        Math.sin(anisotropyRotation),
        anisotropyStrength,
      );
      const expectedUniforms = {
        u_anisotropy: expectedAnisotropy,
        u_anisotropyTexture: gpuResources.getTexture(anisotropyTexture),
      };
      expectUniformMap(uniformMap, expectedUniforms);
    });

    it("adds uniforms and defines for KHR_materials_clearcoat", async function () {
      const gpuResources = await loadGltf(clearcoatTestData);

      const primitive = gpuResources.components.nodes[1].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);
      const { shaderBuilder, uniformMap } = renderResources;

      ShaderBuilderTester.expectHasVertexUniforms(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
        "uniform float u_metallicFactor;",
        "uniform float u_clearcoatFactor;",
        "uniform float u_clearcoatNormalTextureScale;",
        "uniform float u_clearcoatRoughnessFactor;",
        "uniform sampler2D u_baseColorTexture;",
        "uniform sampler2D u_clearcoatTexture;",
        "uniform sampler2D u_clearcoatRoughnessTexture;",
        "uniform sampler2D u_clearcoatNormalTexture;",
      ]);

      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_BASE_COLOR_TEXTURE",
        "HAS_CLEARCOAT_FACTOR",
        "HAS_CLEARCOAT_NORMAL_TEXTURE",
        "HAS_CLEARCOAT_NORMAL_TEXTURE_SCALE",
        "HAS_CLEARCOAT_ROUGHNESS_FACTOR",
        "HAS_CLEARCOAT_ROUGHNESS_TEXTURE",
        "HAS_CLEARCOAT_TEXTURE",
        "HAS_METALLIC_FACTOR",
        "TEXCOORD_CLEARCOAT v_texCoord_0",
        "TEXCOORD_CLEARCOAT_ROUGHNESS v_texCoord_0",
        "TEXCOORD_CLEARCOAT_NORMAL v_texCoord_0",
        "TEXCOORD_BASE_COLOR v_texCoord_0",
        "USE_CLEARCOAT",
        "USE_METALLIC_ROUGHNESS",
      ]);

      const {
        clearcoatFactor,
        clearcoatRoughnessFactor,
        clearcoatTexture,
        clearcoatRoughnessTexture,
        clearcoatNormalTexture,
      } = primitive.material.clearcoat;
      const expectedUniforms = {
        u_clearcoatFactor: clearcoatFactor,
        u_clearcoatRoughnessFactor: clearcoatRoughnessFactor,
        u_clearcoatTexture: gpuResources.getTexture(clearcoatTexture),
        u_clearcoatRoughnessTexture: gpuResources.getTexture(
          clearcoatRoughnessTexture,
        ),
        u_clearcoatNormalTexture: gpuResources.getTexture(
          clearcoatNormalTexture,
        ),
        u_clearcoatNormalTextureScale: clearcoatNormalTexture.scale,
      };
      expectUniformMap(uniformMap, expectedUniforms);
    });

    it("adds uniforms and defines for a normal texture scalar", async function () {
      const gpuResources = await loadGltf(boxScaledNormalTexture);

      const primitive = gpuResources.components.nodes[1].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);
      const { shaderBuilder, uniformMap } = renderResources;

      ShaderBuilderTester.expectHasVertexUniforms(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
        "uniform float u_metallicFactor;",
        "uniform float u_normalTextureScale;",
        "uniform sampler2D u_baseColorTexture;",
        "uniform sampler2D u_normalTexture;",
      ]);

      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_BASE_COLOR_TEXTURE",
        "HAS_METALLIC_FACTOR",
        "HAS_NORMAL_TEXTURE",
        "HAS_NORMAL_TEXTURE_SCALE",
        "TEXCOORD_BASE_COLOR v_texCoord_0",
        "TEXCOORD_NORMAL v_texCoord_0",
        "USE_METALLIC_ROUGHNESS",
      ]);

      const { scale } = primitive.material.normalTexture;
      const expectedUniforms = {
        u_normalTextureScale: scale,
      };
      expectUniformMap(uniformMap, expectedUniforms);
    });

    it("doesn't add texture uniforms for classification models", async function () {
      const gpuResources = await loadGltf(boomBox);
      const primitive = gpuResources.components.nodes[0].primitives[0];
      const renderResources = mockRenderResources(
        ClassificationType.BOTH,
        gpuResources,
      );
      const { shaderBuilder, uniformMap } = renderResources;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);

      ShaderBuilderTester.expectHasVertexUniforms(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
        "uniform vec3 u_emissiveFactor;",
      ]);

      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_EMISSIVE_FACTOR",
        "USE_METALLIC_ROUGHNESS",
      ]);
      const material = primitive.material;
      const expectedUniforms = {
        u_emissiveFactor: material.emissiveFactor,
      };
      expectUniformMap(uniformMap, expectedUniforms);
    });

    it("doesn't add metallic roughness textures for classification models", async function () {
      const gpuResources = await loadGltf(boomBox);
      const primitive = gpuResources.components.nodes[0].primitives[0];

      const metallicRoughness = primitive.material.metallicRoughness;
      metallicRoughness.baseColorFactor = new Cartesian4(0.5, 0.5, 0.5, 0.5);
      metallicRoughness.metallicFactor = 0.5;
      metallicRoughness.roughnessFactor = 0.5;

      const renderResources = mockRenderResources(undefined, gpuResources);
      const { shaderBuilder, uniformMap } = renderResources;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);

      ShaderBuilderTester.expectHasVertexUniforms(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
        "uniform float u_metallicFactor;",
        "uniform float u_roughnessFactor;",
        "uniform sampler2D u_baseColorTexture;",
        "uniform sampler2D u_emissiveTexture;",
        "uniform sampler2D u_metallicRoughnessTexture;",
        "uniform sampler2D u_normalTexture;",
        "uniform sampler2D u_occlusionTexture;",
        "uniform vec3 u_emissiveFactor;",
        "uniform vec4 u_baseColorFactor;",
      ]);

      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_BASE_COLOR_FACTOR",
        "HAS_BASE_COLOR_TEXTURE",
        "HAS_EMISSIVE_FACTOR",
        "HAS_EMISSIVE_TEXTURE",
        "HAS_METALLIC_FACTOR",
        "HAS_METALLIC_ROUGHNESS_TEXTURE",
        "HAS_NORMAL_TEXTURE",
        "HAS_OCCLUSION_TEXTURE",
        "HAS_ROUGHNESS_FACTOR",
        "TEXCOORD_BASE_COLOR v_texCoord_0",
        "TEXCOORD_EMISSIVE v_texCoord_0",
        "TEXCOORD_METALLIC_ROUGHNESS v_texCoord_0",
        "TEXCOORD_NORMAL v_texCoord_0",
        "TEXCOORD_OCCLUSION v_texCoord_0",
        "USE_METALLIC_ROUGHNESS",
      ]);

      const expectedUniforms = {
        u_baseColorFactor: metallicRoughness.baseColorFactor,
        u_metallicFactor: metallicRoughness.metallicFactor,
        u_roughnessFactor: metallicRoughness.roughnessFactor,
      };
      expectUniformMap(uniformMap, expectedUniforms);
    });

    it("enables PBR lighting for metallic roughness materials", async function () {
      const gpuResources = await loadGltf(boomBox);
      const primitive = gpuResources.components.nodes[0].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      const lightingOptions = renderResources.lightingOptions;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);
      expect(lightingOptions.lightingModel).toBe(LightingModel.PBR);
    });

    it("enables PBR lighting for specular glossiness materials", async function () {
      const gpuResources = await loadGltf(boomBox);
      const primitive = gpuResources.components.nodes[0].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      const lightingOptions = renderResources.lightingOptions;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);
      expect(lightingOptions.lightingModel).toBe(LightingModel.PBR);
    });

    it("enables unlit lighting when KHR_materials_unlit is present", async function () {
      const gpuResources = await loadGltf(boxUnlit);
      const primitive = gpuResources.components.nodes[1].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      const lightingOptions = renderResources.lightingOptions;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);
      expect(lightingOptions.lightingModel).toBe(LightingModel.UNLIT);
    });

    it("enables unlit lighting for classification models", async function () {
      const gpuResources = await loadGltf(boxUnlit);
      const primitive = gpuResources.components.nodes[1].primitives[0];
      const renderResources = mockRenderResources(
        ClassificationType.BOTH,
        gpuResources,
      );
      const lightingOptions = renderResources.lightingOptions;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);
      expect(lightingOptions.lightingModel).toBe(LightingModel.UNLIT);
    });

    it("gracefully falls back to unlit shading for models without normals", async function () {
      const gpuResources = await loadGltf(boxNoNormals);
      const primitive = gpuResources.components.nodes[1].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      const lightingOptions = renderResources.lightingOptions;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);
      expect(lightingOptions.lightingModel).toBe(LightingModel.UNLIT);
    });

    it("handles opaque material", async function () {
      const gpuResources = await loadGltf(boomBox);
      const primitive = gpuResources.components.nodes[0].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);

      expect(renderResources.alphaOptions.pass).not.toBeDefined();
      expect(renderResources.alphaOptions.alphaCutoff).not.toBeDefined();
    });

    it("handles alpha mask material", async function () {
      const gpuResources = await loadGltf(boomBox);
      const cutoff = 0.6;
      const primitive = gpuResources.components.nodes[0].primitives[0];
      primitive.material.alphaMode = AlphaMode.MASK;
      primitive.material.alphaCutoff = cutoff;

      const renderResources = mockRenderResources(undefined, gpuResources);
      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);

      expect(renderResources.alphaOptions.pass).not.toBeDefined();
      expect(renderResources.alphaOptions.alphaCutoff).toBe(cutoff);
    });

    it("handles translucent material", async function () {
      const gpuResources = await loadGltf(boomBox);
      const primitive = gpuResources.components.nodes[0].primitives[0];
      primitive.material.alphaMode = AlphaMode.BLEND;

      const renderResources = mockRenderResources(undefined, gpuResources);
      renderResources.pass = Pass.OPAQUE;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);

      expect(renderResources.alphaOptions.pass).toBe(Pass.TRANSLUCENT);
      expect(renderResources.alphaOptions.alphaCutoff).not.toBeDefined();
    });

    it("disables back-face culling if model.backFaceCulling is false", async function () {
      const gpuResources = await loadGltf(boxUnlit);
      const primitive = gpuResources.components.nodes[1].primitives[0];

      const renderResources = mockRenderResources(undefined, gpuResources);
      const renderStateOptions = renderResources.renderStateOptions;
      renderResources.model.backFaceCulling = false;
      renderResources.cull = true;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);
      expect(renderStateOptions.cull.enabled).toBe(false);
    });

    it("enables back-face culling if material is not double-sided", async function () {
      const gpuResources = await loadGltf(boxUnlit);
      const primitive = gpuResources.components.nodes[1].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      const renderStateOptions = renderResources.renderStateOptions;
      renderResources.model.backFaceCulling = true;
      renderResources.cull = true;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);
      expect(renderStateOptions.cull.enabled).toBe(true);
    });

    it("disables back-face culling if material is double-sided", async function () {
      const gpuResources = await loadGltf(boxUnlit);
      const primitive = gpuResources.components.nodes[1].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      renderResources.model.backFaceCulling = true;
      const renderStateOptions = renderResources.renderStateOptions;

      primitive.material.doubleSided = true;
      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);

      expect(renderStateOptions.cull.enabled).toBe(false);
    });

    it("adds material stage functions to the fragment shader", async function () {
      const gpuResources = await loadGltf(boxUnlit);
      const primitive = gpuResources.components.nodes[1].primitives[0];
      primitive.material.doubleSided = true;

      const renderResources = mockRenderResources(undefined, gpuResources);
      const shaderBuilder = renderResources.shaderBuilder;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);

      ShaderBuilderTester.expectVertexLinesEqual(shaderBuilder, []);
      ShaderBuilderTester.expectFragmentLinesEqual(shaderBuilder, [
        _shadersMaterialStageFS,
      ]);
    });

    it("adds define to shader if material is double-sided", async function () {
      const gpuResources = await loadGltf(twoSidedPlane);
      const primitive = gpuResources.components.nodes[0].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      const shaderBuilder = renderResources.shaderBuilder;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);

      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, [
        "HAS_DOUBLE_SIDED_MATERIAL",
      ]);
      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_BASE_COLOR_TEXTURE",
        "HAS_DOUBLE_SIDED_MATERIAL",
        "HAS_METALLIC_ROUGHNESS_TEXTURE",
        "HAS_NORMAL_TEXTURE",
        "TEXCOORD_BASE_COLOR v_texCoord_0",
        "TEXCOORD_METALLIC_ROUGHNESS v_texCoord_0",
        "TEXCOORD_NORMAL v_texCoord_0",
        "USE_METALLIC_ROUGHNESS",
      ]);
    });

    it("_processTextureTransform updates the shader and uniform map", function () {
      const shaderBuilder = new ShaderBuilder();
      const uniformMap = {};
      const matrix = new Matrix3(0.5, 0, 0.5, 0, 0.5, 0, 0, 0, 1);
      const textureReader = {
        transform: matrix,
      };
      MaterialPipelineStage._processTextureTransform(
        shaderBuilder,
        uniformMap,
        textureReader,
        "u_testTexture",
        "TEST",
      );

      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_TEST_TEXTURE_TRANSFORM",
      ]);
      ShaderBuilderTester.expectHasVertexUniforms(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
        "uniform mat3 u_testTextureTransform;",
      ]);
      expectUniformMap(uniformMap, {
        u_testTextureTransform: matrix,
      });
    });

    it("_processTexture processes texture transforms if present", function () {
      const renderResources = mockRenderResources();
      const { shaderBuilder, uniformMap } = renderResources;
      const matrix = new Matrix3(0.5, 0, 0.5, 0, 0.5, 0, 0, 0, 1);
      const mockTexture = {};
      const textureReader = {
        transform: matrix,
        texture: mockTexture,
        texCoord: 1,
      };
      MaterialPipelineStage._processTexture(
        renderResources,
        textureReader,
        "u_testTexture",
        "TEST",
        mockFrameState.context.defaultTexture,
      );

      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_TEST_TEXTURE",
        "TEXCOORD_TEST v_texCoord_1",
        "HAS_TEST_TEXTURE_TRANSFORM",
      ]);
      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
        "uniform sampler2D u_testTexture;",
        "uniform mat3 u_testTextureTransform;",
      ]);
      expectUniformMap(uniformMap, {
        u_testTextureTransform: matrix,
      });
    });

    it("_processTexture creates texture uniforms with a default value", function () {
      const renderResources = mockRenderResources();
      const { uniformMap } = renderResources;
      const matrix = new Matrix3(0.5, 0, 0.5, 0, 0.5, 0, 0, 0, 1);
      const mockTexture = {};
      const textureReader = {
        transform: matrix,
        texture: mockTexture,
        texCoord: 1,
      };
      MaterialPipelineStage._processTexture(
        renderResources,
        textureReader,
        "u_testTexture",
        "TEST",
        mockFrameState.context.defaultTexture,
      );

      expectUniformMap(uniformMap, {
        u_testTexture: mockTexture,
      });
    });

    it("processes BENTLEY_materials_line_style with lineWidth", function () {
      const renderResources = mockRenderResources();

      const material = new ModelComponents.Material();
      material.lineStyle = new ModelComponents.LineStyle();
      material.lineStyle.width = 3.0;

      const primitive = new ModelComponents.Primitive();
      primitive.material = material;

      const frameState = {
        context: scene.context,
        pixelRatio: 2.0,
      };

      MaterialPipelineStage.process(renderResources, primitive, frameState);

      ShaderBuilderTester.expectHasFragmentDefines(
        renderResources.shaderBuilder,
        ["USE_METALLIC_ROUGHNESS"],
      );
      ShaderBuilderTester.expectHasVertexUniforms(
        renderResources.shaderBuilder,
        ["uniform float u_lineWidth;"],
      );

      expect(renderResources.uniformMap.u_lineWidth).toBeDefined();
      expect(renderResources.uniformMap.u_lineWidth()).toBe(6.0); // 3.0 * 2.0 pixelRatio
    });

    it("processes BENTLEY_materials_line_style with linePattern", function () {
      const renderResources = mockRenderResources();

      const material = new ModelComponents.Material();
      material.lineStyle = new ModelComponents.LineStyle();
      material.lineStyle.pattern = 0xaaaa; // dotted pattern

      const primitive = new ModelComponents.Primitive();
      primitive.material = material;

      const frameState = {
        context: scene.context,
        pixelRatio: 1.0,
      };

      MaterialPipelineStage.process(renderResources, primitive, frameState);

      ShaderBuilderTester.expectHasFragmentDefines(
        renderResources.shaderBuilder,
        ["HAS_LINE_PATTERN", "USE_METALLIC_ROUGHNESS"],
      );
      ShaderBuilderTester.expectHasFragmentUniforms(
        renderResources.shaderBuilder,
        ["uniform float u_linePattern;"],
      );

      expect(renderResources.uniformMap.u_linePattern).toBeDefined();
      expect(renderResources.uniformMap.u_linePattern()).toBe(0xaaaa);
    });

    it("processes BENTLEY_materials_line_style with both lineWidth and linePattern", function () {
      const renderResources = mockRenderResources();

      const material = new ModelComponents.Material();
      material.lineStyle = new ModelComponents.LineStyle();
      material.lineStyle.width = 2.5;
      material.lineStyle.pattern = 0xf0f0; // dashed pattern

      const primitive = new ModelComponents.Primitive();
      primitive.material = material;

      const frameState = {
        context: scene.context,
        pixelRatio: 1.5,
      };

      MaterialPipelineStage.process(renderResources, primitive, frameState);

      ShaderBuilderTester.expectHasFragmentDefines(
        renderResources.shaderBuilder,
        ["HAS_LINE_PATTERN", "USE_METALLIC_ROUGHNESS"],
      );

      expect(renderResources.uniformMap.u_lineWidth).toBeDefined();
      expect(renderResources.uniformMap.u_lineWidth()).toBe(3.75); // 2.5 * 1.5

      expect(renderResources.uniformMap.u_linePattern).toBeDefined();
      expect(renderResources.uniformMap.u_linePattern()).toBe(0xf0f0);
    });

    it("adds point diameter uniforms for BENTLEY_materials_point_style extension", async function () {
      const gpuResources = await loadGltf(pointStyleTestData);
      const primitive = gpuResources.components.nodes[0].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      const { shaderBuilder, uniformMap } = renderResources;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);

      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, [
        "HAS_POINT_DIAMETER",
      ]);
      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_BASE_COLOR_FACTOR",
        "HAS_METALLIC_FACTOR",
        "HAS_POINT_DIAMETER",
        "USE_METALLIC_ROUGHNESS",
      ]);
      ShaderBuilderTester.expectHasVertexUniforms(shaderBuilder, [
        "uniform float u_pointDiameter;",
      ]);

      // The first primitive has pointDiameter of 5, and mockFrameState.pixelRatio is 1.0
      const expectedPointDiameter = 5 * mockFrameState.pixelRatio;
      expectUniformMap(uniformMap, {
        u_pointDiameter: expectedPointDiameter,
      });
    });

    it("does not add point diameter uniforms when pointDiameter is undefined", async function () {
      // Use triangle model which has no BENTLEY_materials_point_style extension
      const gpuResources = await loadGltf(triangle);
      const primitive = gpuResources.components.nodes[0].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      const { shaderBuilder, uniformMap } = renderResources;

      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);

      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, []);
      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "USE_METALLIC_ROUGHNESS",
      ]);
      expect(uniformMap.u_pointDiameter).toBeUndefined();
    });

    const planarFillTestData =
      "./Data/Models/glTF-2.0/PlanarFill/glTF/planar-fill-polygons.gltf";

    it("adds planar fill depth define for BENTLEY_materials_planar_fill extension", async function () {
      const gpuResources = await loadGltf(planarFillTestData);
      // Node 0 has planarFill with behind: false
      const primitive = gpuResources.components.nodes[0].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      const { shaderBuilder } = renderResources;

      const frameStateWithPlanarFill = Object.assign({}, mockFrameState);
      MaterialPipelineStage.process(
        renderResources,
        primitive,
        frameStateWithPlanarFill,
      );

      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_BASE_COLOR_FACTOR",
        "HAS_METALLIC_FACTOR",
        "HAS_PLANAR_FILL_DEPTH",
        "HAS_PLANAR_FILL_ID_PASS",
        "PLANAR_FILL_FEATURE_ID featureId_0",
        "USE_METALLIC_ROUGHNESS",
      ]);

      // Should signal that planar fill is requested
      expect(frameStateWithPlanarFill.planarFillRequested).toBe(true);
    });

    it("adds planar fill behind defines for primitives with behind: true", async function () {
      const gpuResources = await loadGltf(planarFillTestData);
      // Node 1 has planarFill with behind: true
      const primitive = gpuResources.components.nodes[1].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      const { shaderBuilder } = renderResources;

      const frameStateWithPlanarFill = Object.assign({}, mockFrameState);
      MaterialPipelineStage.process(
        renderResources,
        primitive,
        frameStateWithPlanarFill,
      );

      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_BASE_COLOR_FACTOR",
        "HAS_METALLIC_FACTOR",
        "HAS_PLANAR_FILL_BEHIND",
        "HAS_PLANAR_FILL_DEPTH",
        "PLANAR_FILL_FEATURE_ID featureId_0",
        "USE_METALLIC_ROUGHNESS",
      ]);
    });

    it("adds background fill define for primitives with backgroundFill: true", async function () {
      const gpuResources = await loadGltf(planarFillTestData);
      // Node 2 has planarFill with backgroundFill: true but NO feature IDs
      const primitive = gpuResources.components.nodes[2].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      const { shaderBuilder, lightingOptions } = renderResources;

      const frameStateWithPlanarFill = Object.assign({}, mockFrameState);
      MaterialPipelineStage.process(
        renderResources,
        primitive,
        frameStateWithPlanarFill,
      );

      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_BACKGROUND_FILL",
        "HAS_BASE_COLOR_FACTOR",
        "HAS_METALLIC_FACTOR",
        "HAS_PLANAR_FILL_DEPTH",
        "USE_METALLIC_ROUGHNESS",
      ]);

      // Background fill should force unlit lighting
      expect(lightingOptions.lightingModel).toBe(LightingModel.UNLIT);
    });

    it("sets planarFillIdPass on renderResources for non-behind primitives with feature IDs", async function () {
      const gpuResources = await loadGltf(planarFillTestData);
      // Node 0 has planarFill with behind: false and has feature IDs
      const primitive = gpuResources.components.nodes[0].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      const { uniformMap } = renderResources;

      const frameStateWithPlanarFill = Object.assign({}, mockFrameState);
      MaterialPipelineStage.process(
        renderResources,
        primitive,
        frameStateWithPlanarFill,
      );

      // Non-behind primitives with feature IDs should be marked for the ID pass
      expect(renderResources.planarFillIdPass).toBe(true);

      // Should have the uniform for the ID pass
      expect(uniformMap.u_isPlanarFillIdPass).toBeDefined();
      expect(uniformMap.u_isPlanarFillIdPass()).toBe(false);
    });

    it("does not add planar fill defines when extension is not present", async function () {
      const gpuResources = await loadGltf(triangle);
      const primitive = gpuResources.components.nodes[0].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      const { shaderBuilder } = renderResources;

      const frameStateWithPlanarFill = Object.assign({}, mockFrameState);
      MaterialPipelineStage.process(
        renderResources,
        primitive,
        frameStateWithPlanarFill,
      );

      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "USE_METALLIC_ROUGHNESS",
      ]);

      // Should not signal planar fill requested
      expect(frameStateWithPlanarFill.planarFillRequested).toBeUndefined();
      expect(renderResources.planarFillIdPass).toBeUndefined();
    });

    it("processes EXT_textureInfo_constant_lod extension", async function () {
      const gpuResources = await loadGltf(constantLodTestData);

      const primitive = gpuResources.components.nodes[0].primitives[0];
      const renderResources = mockRenderResources(undefined, gpuResources);
      const { shaderBuilder, uniformMap } = renderResources;

      // Add required function, outside a test this would already exist
      shaderBuilder.addFunction(
        "setDynamicVaryingsVS",
        "void setDynamicVaryingsVS()\n{\n}",
        ShaderDestination.VERTEX,
      );
      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);

      ShaderBuilderTester.expectHasVertexDefines(shaderBuilder, [
        "HAS_CONSTANT_LOD",
        "HAS_BASE_COLOR_CONSTANT_LOD",
      ]);
      ShaderBuilderTester.expectHasFragmentDefines(shaderBuilder, [
        "HAS_BASE_COLOR_TEXTURE",
        "HAS_BASE_COLOR_CONSTANT_LOD",
        "HAS_METALLIC_FACTOR",
        "TEXCOORD_BASE_COLOR v_texCoord_0",
        "HAS_CONSTANT_LOD",
        "USE_METALLIC_ROUGHNESS",
      ]);

      ShaderBuilderTester.expectHasVertexUniforms(shaderBuilder, [
        "uniform vec2 u_constantLodOffset;",
        "uniform float u_constantLodDistance;",
        "uniform mat4 u_constantLodWorldToEnu;",
      ]);

      ShaderBuilderTester.expectHasFragmentUniforms(shaderBuilder, [
        "uniform float u_metallicFactor;",
        "uniform sampler2D u_baseColorTexture;",
        "uniform vec3 u_baseColorTextureConstantLodParams;",
      ]);

      // Get the actual texture and constant LOD data from the loaded primitive
      const baseColorTexture = gpuResources.getTexture(
        primitive.material.metallicRoughness.baseColorTexture,
      );
      const constantLodData =
        primitive.material.metallicRoughness.baseColorTexture.constantLod;

      const expectedUniforms = {
        u_baseColorTexture: baseColorTexture,
        u_constantLodOffset: constantLodData.offset,
        u_baseColorTextureConstantLodParams: new Cartesian3(
          constantLodData.minClampDistance,
          constantLodData.maxClampDistance,
          constantLodData.repetitions,
        ),
      };
      expectUniformMap(uniformMap, expectedUniforms);
    });

    it("uses the base color texture's constant LOD settings for the normal texture when both have them", async function () {
      const gpuResources = await loadGltf(constantLodNormalMap);

      const primitive = gpuResources.components.nodes[0].primitives[0];
      const { normalTexture, metallicRoughness } = primitive.material;
      const { baseColorTexture } = metallicRoughness;
      normalTexture.constantLod.repetitions = 5.0;
      expect(baseColorTexture.constantLod.repetitions).toBe(3.0);

      const renderResources = mockRenderResources(undefined, gpuResources);
      const { shaderBuilder, uniformMap } = renderResources;

      // Add required function, outside a test this would already exist
      shaderBuilder.addFunction(
        "setDynamicVaryingsVS",
        "void setDynamicVaryingsVS()\n{\n}",
        ShaderDestination.VERTEX,
      );
      MaterialPipelineStage.process(renderResources, primitive, mockFrameState);

      expect(uniformMap.u_normalTextureConstantLodParams().z).toBe(3.0);

      // The texture is looked up by the component tree's own texture reader
      const getTexture = spyOn(gpuResources, "getTexture").and.callThrough();
      expect(uniformMap.u_normalTexture()).toBeDefined();
      expect(getTexture.calls.mostRecent().args[0]).toBe(normalTexture);
    });
  },
  "WebGL",
);
