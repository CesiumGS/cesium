import {
  Cartesian3,
  Math as CesiumMath,
  Matrix3,
  Matrix4,
  clone,
} from "@cesium/core";
import {
  Cesium3DTilesVoxelProvider,
  ClippingPlane,
  ClippingPlaneCollection,
  CustomShader,
  Transforms,
  VoxelBoxShape,
  VoxelCylinderShape,
  VoxelEllipsoidShape,
  VoxelPrimitive,
} from "../../index.js";
import createScene from "../../../../Specs/createScene.js";
import pollToPromise from "../../../../Specs/pollToPromise.js";

describe(
  "Scene/VoxelPrimitive",
  function () {
    let scene;
    let provider;

    beforeEach(async function () {
      scene = createScene();

      const camera = scene.camera;
      camera.position = Cartesian3.fromElements(-10, -10, -10);
      camera.direction = Cartesian3.fromElements(1, 1, 1);

      provider = await Cesium3DTilesVoxelProvider.fromUrl(
        "./Data/Cesium3DTiles/Voxel/VoxelEllipsoid3DTiles/tileset.json",
      );
      return provider;
    });

    afterEach(function () {
      scene.destroyForSpecs();
    });

    it("constructs a primitive", function () {
      const primitive = new VoxelPrimitive();
      expect(primitive.geometryInstances).not.toBeDefined();
      expect(primitive.appearance).not.toBeDefined();
      expect(primitive.depthFailAppearance).not.toBeDefined();
      expect(primitive.modelMatrix).toEqual(Matrix4.IDENTITY);
      expect(primitive.show).toEqual(true);
    });

    it("constructs with options", async function () {
      const primitive = new VoxelPrimitive({ provider });
      scene.primitives.add(primitive);

      expect(primitive.provider).toBe(provider);
      await pollToPromise(() => {
        scene.renderForSpecs();
        return primitive.ready;
      });

      expect(primitive.shape._type).toBe(provider.shape._type);
      expect(primitive.dimensions.equals(provider.dimensions)).toBe(true);
      expect(primitive._tileCount).toBe(provider._tileCount);
      expect(primitive._traversal).toBeDefined();
      expect(primitive.minimumValues).toBe(provider.minimumValues);
      expect(primitive.maximumValues).toBe(provider.maximumValues);
    });

    it("loads tiles from a minimal procedural provider", async function () {
      const spyUpdate = jasmine.createSpy("listener");
      const primitive = new VoxelPrimitive();
      primitive.initialTilesLoaded.addEventListener(spyUpdate);
      scene.primitives.add(primitive);
      await pollToPromise(() => {
        scene.renderForSpecs();
        return primitive._traversal._initialTilesLoaded;
      });
      expect(spyUpdate.calls.count()).toEqual(1);
    });

    it("initial tiles loaded and all tiles loaded events are raised", async function () {
      const spyUpdate1 = jasmine.createSpy("listener");
      const spyUpdate2 = jasmine.createSpy("listener");
      const primitive = new VoxelPrimitive({ provider });
      primitive.allTilesLoaded.addEventListener(spyUpdate1);
      primitive.initialTilesLoaded.addEventListener(spyUpdate2);
      scene.primitives.add(primitive);
      await pollToPromise(() => {
        scene.renderForSpecs();
        return primitive._traversal._initialTilesLoaded;
      });
      expect(spyUpdate1.calls.count()).toEqual(1);
      expect(spyUpdate2.calls.count()).toEqual(1);
    });

    it("statistics are updated when event listeners are assigned", async function () {
      const spyUpdate1 = jasmine.createSpy("listener");
      const spyUpdate2 = jasmine.createSpy("listener");
      const primitive = new VoxelPrimitive({ provider });
      scene.primitives.add(primitive);
      primitive.allTilesLoaded.addEventListener(spyUpdate1);
      primitive.initialTilesLoaded.addEventListener(spyUpdate2);
      await pollToPromise(() => {
        scene.renderForSpecs();
        return primitive._traversal._initialTilesLoaded;
      });
      expect(primitive.statistics.numberOfTilesWithContentReady).toEqual(1);
      expect(primitive.statistics.visited).toEqual(1);
      expect(primitive.statistics.texturesByteLength).toEqual(32);
    });

    it("statistics are updated when constructor option is true", async function () {
      const primitive = new VoxelPrimitive({
        provider,
        calculateStatistics: true,
      });
      scene.primitives.add(primitive);
      await pollToPromise(() => {
        scene.renderForSpecs();
        return primitive.ready;
      });
      await pollToPromise(() => {
        scene.renderForSpecs();
        return primitive._traversal._initialTilesLoaded;
      });
      expect(primitive.statistics.numberOfTilesWithContentReady).toEqual(1);
      expect(primitive.statistics.visited).toEqual(1);
    });

    it("statistics are not updated when constructor option is false", async function () {
      const primitive = new VoxelPrimitive({ provider });
      scene.primitives.add(primitive);
      await pollToPromise(() => {
        scene.renderForSpecs();
        return primitive.ready;
      });
      for (let i = 0; i < 10; i++) {
        scene.renderForSpecs();
      }
      expect(primitive.statistics.numberOfTilesWithContentReady).toEqual(0);
      expect(primitive.statistics.visited).toEqual(0);
    });

    it("tile load, load progress and tile visible events are raised", async function () {
      const spyUpdate1 = jasmine.createSpy("listener");
      const spyUpdate2 = jasmine.createSpy("listener");
      const spyUpdate3 = jasmine.createSpy("listener");
      const primitive = new VoxelPrimitive({ provider });
      primitive.tileLoad.addEventListener(spyUpdate1);
      primitive.loadProgress.addEventListener(spyUpdate2);
      primitive.tileVisible.addEventListener(spyUpdate3);
      scene.primitives.add(primitive);
      await pollToPromise(() => {
        scene.renderForSpecs();
        return primitive._traversal._initialTilesLoaded;
      });
      expect(spyUpdate1.calls.count()).toEqual(1);
      expect(spyUpdate2.calls.count()).toBeGreaterThan(0);
      expect(spyUpdate3.calls.count()).toEqual(1);
    });

    it("toggles render options that require shader rebuilds", async function () {
      const primitive = new VoxelPrimitive({ provider });
      scene.primitives.add(primitive);

      function toggleOption(option, defaultValue, newValue) {
        expect(primitive[option]).toBe(defaultValue);
        primitive[option] = newValue;
        expect(primitive._shaderDirty).toBe(true);
        primitive.update(scene.frameState);
        expect(primitive[option]).toBe(newValue);
        expect(primitive._shaderDirty).toBe(false);
      }

      await pollToPromise(function () {
        scene.renderForSpecs();
        const traversal = primitive._traversal;
        return traversal.isRenderable(traversal.rootNode);
      });

      toggleOption("depthTest", true, false);
    });

    it("sets render parameters", async function () {
      const primitive = new VoxelPrimitive({ provider });
      scene.primitives.add(primitive);

      function setParameter(parameter, defaultValue, newValue) {
        expect(primitive[parameter]).toBe(defaultValue);
        primitive[parameter] = newValue;
        primitive.update(scene.frameState);
        expect(primitive[parameter]).toBe(newValue);
      }

      await pollToPromise(function () {
        scene.renderForSpecs();
        const traversal = primitive._traversal;
        return traversal.isRenderable(traversal.rootNode);
      });

      setParameter("levelBlendFactor", 0.0, 0.5);
      setParameter("screenSpaceError", 4.0, 2.0);
      setParameter("stepSize", 1.0, 0.5);
      setParameter("debugDraw", false, true);
    });

    it("sets clipping range extrema when given valid range between 0 and 1", function () {
      const primitive = new VoxelPrimitive({ provider });
      scene.primitives.add(primitive);
      scene.renderForSpecs();

      const setValue = Cartesian3.fromElements(0.1, 0.5, 0.3);
      expect(primitive.minClippingBounds.equals(setValue)).toBe(false);
      primitive.minClippingBounds = setValue;
      expect(primitive.minClippingBounds.equals(setValue)).toBe(true);
      expect(primitive.maxClippingBounds.equals(setValue)).toBe(false);
      primitive.maxClippingBounds = setValue;
      expect(primitive.maxClippingBounds.equals(setValue)).toBe(true);
    });

    it("vertically exaggerates height bounds for ellipsoid-shaped voxels", function () {
      const primitive = new VoxelPrimitive({ provider });
      scene.primitives.add(primitive);
      scene.renderForSpecs();

      const { minBounds, maxBounds, minClippingBounds, maxClippingBounds } =
        primitive;

      const exaggerationFactor = 2.0;

      const shapeTransform = provider.shapeTransform ?? Matrix4.IDENTITY;
      const globalTransform = provider.globalTransform ?? Matrix4.IDENTITY;
      const expectedCompoundMatrix = Matrix4.multiplyTransformation(
        globalTransform,
        primitive.modelMatrix,
        new Matrix4(),
      );
      Matrix4.multiplyTransformation(
        expectedCompoundMatrix,
        shapeTransform,
        expectedCompoundMatrix,
      );

      const expectedMinBounds = minBounds.clone();
      expectedMinBounds.z *= exaggerationFactor;
      const expectedMaxBounds = maxBounds.clone();
      expectedMaxBounds.z *= exaggerationFactor;
      const expectedMinClippingBounds = minClippingBounds.clone();
      expectedMinClippingBounds.z *= exaggerationFactor;
      const expectedMaxClippingBounds = maxClippingBounds.clone();
      expectedMaxClippingBounds.z *= exaggerationFactor;

      scene.verticalExaggeration = exaggerationFactor;
      spyOn(VoxelEllipsoidShape.prototype, "update").and.callFake(
        function (
          modelMatrix,
          minBounds,
          maxBounds,
          minClippingBounds,
          maxClippingBounds,
        ) {
          expect(modelMatrix).toEqual(expectedCompoundMatrix);
          expect(minBounds).toEqual(expectedMinBounds);
          expect(maxBounds).toEqual(expectedMaxBounds);
          expect(minClippingBounds).toEqual(expectedMinClippingBounds);
          expect(maxClippingBounds).toEqual(expectedMaxClippingBounds);
        },
      );

      scene.renderForSpecs();
    });

    it("applies vertical exaggeration to box-shaped voxels by scaling the model matrix", async function () {
      const boxProvider = await Cesium3DTilesVoxelProvider.fromUrl(
        "./Data/Cesium3DTiles/Voxel/VoxelBox3DTiles/tileset.json",
      );
      const primitive = new VoxelPrimitive({ provider: boxProvider });
      scene.primitives.add(primitive);
      scene.renderForSpecs();

      const { minBounds, maxBounds, minClippingBounds, maxClippingBounds } =
        primitive;

      const exaggerationFactor = 2.0;

      const expectedMinBounds = minBounds.clone();
      const expectedMaxBounds = maxBounds.clone();
      const expectedMinClippingBounds = minClippingBounds.clone();
      const expectedMaxClippingBounds = maxClippingBounds.clone();

      const scalar = Cartesian3.fromElements(1.0, 1.0, exaggerationFactor);
      const exaggeratedModelMatrix = Matrix4.multiplyByScale(
        primitive.modelMatrix,
        scalar,
        new Matrix4(),
      );
      const shapeTransform = boxProvider.shapeTransform ?? Matrix4.IDENTITY;
      const globalTransform = boxProvider.globalTransform ?? Matrix4.IDENTITY;
      const expectedCompoundMatrix = Matrix4.multiplyTransformation(
        globalTransform,
        exaggeratedModelMatrix,
        new Matrix4(),
      );
      Matrix4.multiplyTransformation(
        expectedCompoundMatrix,
        shapeTransform,
        expectedCompoundMatrix,
      );

      scene.verticalExaggeration = exaggerationFactor;

      spyOn(VoxelBoxShape.prototype, "update").and.callFake(
        function (
          modelMatrix,
          minBounds,
          maxBounds,
          minClippingBounds,
          maxClippingBounds,
        ) {
          expect(modelMatrix).toEqual(expectedCompoundMatrix);
          expect(minBounds).toEqual(expectedMinBounds);
          expect(maxBounds).toEqual(expectedMaxBounds);
          expect(minClippingBounds).toEqual(expectedMinClippingBounds);
          expect(maxClippingBounds).toEqual(expectedMaxClippingBounds);
        },
      );

      scene.renderForSpecs();
    });

    it("applies vertical exaggeration to cylinder-shaped voxels by scaling the model matrix", async function () {
      const cylinderProvider = await Cesium3DTilesVoxelProvider.fromUrl(
        "./Data/Cesium3DTiles/Voxel/VoxelCylinder3DTiles/tileset.json",
      );
      const primitive = new VoxelPrimitive({ provider: cylinderProvider });
      scene.primitives.add(primitive);
      scene.renderForSpecs();

      const { minBounds, maxBounds, minClippingBounds, maxClippingBounds } =
        primitive;

      const exaggerationFactor = 2.0;

      const expectedMinBounds = minBounds.clone();
      const expectedMaxBounds = maxBounds.clone();
      const expectedMinClippingBounds = minClippingBounds.clone();
      const expectedMaxClippingBounds = maxClippingBounds.clone();

      const scalar = Cartesian3.fromElements(1.0, 1.0, exaggerationFactor);
      const exaggeratedModelMatrix = Matrix4.multiplyByScale(
        primitive.modelMatrix,
        scalar,
        new Matrix4(),
      );
      const shapeTransform =
        cylinderProvider.shapeTransform ?? Matrix4.IDENTITY;
      const globalTransform =
        cylinderProvider.globalTransform ?? Matrix4.IDENTITY;
      const expectedCompoundMatrix = Matrix4.multiplyTransformation(
        globalTransform,
        exaggeratedModelMatrix,
        new Matrix4(),
      );
      Matrix4.multiplyTransformation(
        expectedCompoundMatrix,
        shapeTransform,
        expectedCompoundMatrix,
      );

      scene.verticalExaggeration = exaggerationFactor;

      spyOn(VoxelCylinderShape.prototype, "update").and.callFake(
        function (
          modelMatrix,
          minBounds,
          maxBounds,
          minClippingBounds,
          maxClippingBounds,
        ) {
          expect(modelMatrix).toEqual(expectedCompoundMatrix);
          expect(minBounds).toEqual(expectedMinBounds);
          expect(maxBounds).toEqual(expectedMaxBounds);
          expect(minClippingBounds).toEqual(expectedMinClippingBounds);
          expect(maxClippingBounds).toEqual(expectedMaxClippingBounds);
        },
      );

      scene.renderForSpecs();
    });

    describe("clipping planes", function () {
      let primitive;

      beforeEach(async function () {
        const boxProvider = await Cesium3DTilesVoxelProvider.fromUrl(
          "./Data/Cesium3DTiles/Voxel/VoxelBox3DTiles/tileset.json",
        );
        // A georeferenced box that spans -1 to 1 on each local axis
        const modelMatrix = Transforms.eastNorthUpToFixedFrame(
          Cartesian3.fromDegrees(-76.0, 35.0, 60.0),
        );
        primitive = new VoxelPrimitive({
          provider: boxProvider,
          modelMatrix,
          customShader: new CustomShader({
            fragmentShaderText: `void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material)
{
    material.diffuse = vec3(1.0);
    material.alpha = 1.0;
}`,
          }),
        });
        scene.primitives.add(primitive);

        // Look along the local x axis, through the half of the box with y > 0
        const direction = Cartesian3.normalize(
          new Cartesian3(1.0, -0.02, 0.0),
          new Cartesian3(),
        );
        scene.camera.setView({
          destination: Matrix4.multiplyByPoint(
            modelMatrix,
            new Cartesian3(-5.0, 0.5, 0.1),
            new Cartesian3(),
          ),
          orientation: {
            direction: Matrix4.multiplyByPointAsVector(
              modelMatrix,
              direction,
              new Cartesian3(),
            ),
            up: Matrix4.multiplyByPointAsVector(
              modelMatrix,
              Cartesian3.UNIT_Z,
              new Cartesian3(),
            ),
          },
        });

        await pollToPromise(() => {
          scene.renderForSpecs();
          const traversal = primitive._traversal;
          return traversal.isRenderable(traversal.rootNode);
        });
      });

      function verifyClipping(planeCount, unionClippingRegions) {
        expect(scene).toRender([255, 255, 255, 255]);

        const planes = [];
        for (let i = 0; i < planeCount; i++) {
          planes.push(new ClippingPlane(Cartesian3.UNIT_X, 0.0));
        }
        const clippingPlanes = new ClippingPlaneCollection({
          planes,
          unionClippingRegions,
        });
        primitive.clippingPlanes = clippingPlanes;

        // Without a model matrix, the plane goes through the center of the box
        expect(scene).toRender([255, 255, 255, 255]);

        // Rotated to clip the half with y > 0
        clippingPlanes.modelMatrix = Matrix4.fromRotationTranslation(
          Matrix3.fromRotationZ(CesiumMath.PI_OVER_TWO),
        );
        expect(scene).toRender([0, 0, 0, 255]);

        // In front of the box
        clippingPlanes.modelMatrix = Matrix4.fromTranslation(
          new Cartesian3(-2.0, 0.0, 0.0),
        );
        expect(scene).toRender([0, 0, 0, 255]);

        // Behind the box
        clippingPlanes.modelMatrix = Matrix4.fromTranslation(
          new Cartesian3(2.0, 0.0, 0.0),
        );
        expect(scene).toRender([255, 255, 255, 255]);
      }

      it("applies model matrices to a single plane", function () {
        verifyClipping(1, false);
      });

      it("applies model matrices to an intersection of planes", function () {
        verifyClipping(2, false);
      });

      it("applies model matrices to a union of planes", function () {
        verifyClipping(2, true);
      });
    });

    it("accepts a new Custom Shader", async function () {
      const primitive = new VoxelPrimitive({ provider });
      scene.primitives.add(primitive);
      scene.renderForSpecs();

      await pollToPromise(() => {
        scene.renderForSpecs();
        return primitive.ready;
      });

      const defaultShader = clone(primitive.customShader);

      // If new shader is undefined, we should get the default shader again
      primitive.customShader = undefined;
      scene.renderForSpecs();
      expect(primitive.customShader.fragmentShaderText).toBe(
        defaultShader.fragmentShaderText,
      );
      const modifiedShader = new CustomShader({
        fragmentShaderText: `void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material)
{
    material.diffuse = vec3(1.0, 1.0, 0.0);
    material.alpha = 0.8;
}`,
      });
      primitive.customShader = modifiedShader;
      scene.renderForSpecs();
      expect(primitive.customShader).toBe(modifiedShader);
    });

    it("destroys", async function () {
      const primitive = new VoxelPrimitive({ provider });
      scene.primitives.add(primitive);
      scene.renderForSpecs();
      expect(primitive.isDestroyed()).toBe(false);

      await pollToPromise(() => {
        scene.renderForSpecs();
        return primitive.ready;
      });

      primitive.update(scene.frameState);
      expect(primitive.isDestroyed()).toBe(false);
      expect(primitive._pickId).toBeDefined();
      expect(primitive._traversal).toBeDefined();

      scene.primitives.remove(primitive);
      expect(primitive.isDestroyed()).toBe(true);
      expect(primitive._pickId).toBeUndefined();
      expect(primitive._traversal).toBeUndefined();
      expect(primitive.statistics).toBeDefined();
    });
  },
  "WebGL",
);
