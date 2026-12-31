import {
  Cartesian2,
  Cartesian3,
  Cartographic,
  Color,
  Ellipsoid,
  FixedFrameTransforms,
  GeometryInstance,
  HeadingPitchRange,
  Math as CesiumMath,
  Matrix4,
  OrthographicFrustum,
  PerspectiveFrustum,
  Ray,
  Rectangle,
  RectangleGeometry,
  ShowGeometryInstanceAttribute,
  WebGLConstants,
} from "@cesium/core";
import {
  Cesium3DTilesVoxelProvider,
  Cesium3DTileStyle,
  EllipsoidSurfaceAppearance,
  Globe,
  MetadataComponentType,
  MetadataType,
  ModelFeature,
  PointPrimitiveCollection,
  Primitive,
  SceneMode,
  VoxelContent,
  VoxelPrimitive,
  VoxelShapeType,
  Sync,
} from "../../index.js";
import Cesium3DTilesTester from "../../../../Specs/Cesium3DTilesTester.js";
import createCanvas from "../../../../Specs/createCanvas.js";
import createScene from "../../../../Specs/createScene.js";
import pollToPromise from "../../../../Specs/pollToPromise.js";
import createWebglVersionHelper from "../createWebglVersionHelper.js";
import loadAndZoomToModelAsync from "./Model/loadAndZoomToModelAsync.js";

describe(
  "Scene/Pick",
  function () {
    // It's not easily possible to mock the most detailed pick functions
    // so don't run those tests when using the WebGL stub
    const webglStub = !!window.webglStub;

    createWebglVersionHelper(createPickingSpecs);

    function createPickingSpecs(contextOptions) {
      let scene;
      let primitives;
      let camera;
      const largeRectangle = Rectangle.fromDegrees(-1.0, -1.0, 1.0, 1.0);
      const smallRectangle = Rectangle.fromDegrees(
        -0.0001,
        -0.0001,
        0.0001,
        0.0001,
      );
      const offscreenRectangle = Rectangle.fromDegrees(
        -45.0002,
        -1.0002,
        -45.0001,
        -1.0001,
      );
      let primitiveRay;
      let offscreenRay;

      const batchedTilesetUrl =
        "Data/Cesium3DTiles/Batched/BatchedWithTransformBox/tileset.json";
      const pointCloudTilesetUrl =
        "Data/Cesium3DTiles/PointCloud/PointCloudWithTransform/tileset.json";
      const voxelTilesetUrl =
        "Data/Cesium3DTiles/Voxel/VoxelBox3DTiles/tileset.json";

      beforeAll(function () {
        scene = createScene({
          canvas: createCanvas(10, 10),
          contextOptions: contextOptions,
        });
        primitives = scene.primitives;
        camera = scene.camera;

        camera.setView({
          destination: largeRectangle,
        });
        primitiveRay = new Ray(camera.positionWC, camera.directionWC);

        camera.setView({
          destination: offscreenRectangle,
        });
        offscreenRay = new Ray(camera.positionWC, camera.directionWC);
      });

      afterAll(function () {
        scene.destroyForSpecs();
      });

      beforeEach(function () {
        scene.mode = SceneMode.SCENE3D;
        scene.morphTime = SceneMode.getMorphTime(scene.mode);

        // Note: Important the camera.frustum is set before camera.setView
        camera.frustum = new PerspectiveFrustum();
        camera.frustum.fov = CesiumMath.toRadians(60.0);
        camera.frustum.aspectRatio = 1.0;

        camera.setView({
          destination: largeRectangle,
        });
      });

      afterEach(function () {
        primitives.removeAll();
        scene.globe = undefined;
      });

      function createRectangle(height, rectangle) {
        const e = new Primitive({
          geometryInstances: new GeometryInstance({
            geometry: new RectangleGeometry({
              rectangle: rectangle,
              vertexFormat: EllipsoidSurfaceAppearance.VERTEX_FORMAT,
              granularity: CesiumMath.toRadians(20.0),
              height: height,
            }),
          }),
          appearance: new EllipsoidSurfaceAppearance({
            aboveGround: false,
          }),
          asynchronous: false,
        });

        primitives.add(e);

        return e;
      }

      function createLargeRectangle(height) {
        return createRectangle(height, largeRectangle);
      }

      function createSmallRectangle(height) {
        return createRectangle(height, smallRectangle);
      }

      async function createTileset(url) {
        const options = {
          maximumScreenSpaceError: 0,
          // Dynamic screen space error seems to cause a race condition in
          // waitForTilesLoaded.
          // See https://github.com/CesiumGS/cesium/issues/11732
          dynamicScreenSpaceError: false,
        };
        const tileset = await Cesium3DTilesTester.loadTileset(
          scene,
          url,
          options,
        );
        // The tilesets used in these tests have transforms that are not
        // what we want for our camera setup. Re-position the tileset
        // in view of the camera
        const cartographic = Rectangle.center(largeRectangle);
        const cartesian = Cartographic.toCartesian(cartographic);
        tileset.root.transform = Matrix4.IDENTITY;
        tileset.modelMatrix =
          FixedFrameTransforms.eastNorthUpToFixedFrame(cartesian);
        return Cesium3DTilesTester.waitForTilesLoaded(scene, tileset);
      }

      function createGlobe() {
        const globe = new Globe();
        scene.globe = globe;
        globe.depthTestAgainstTerrain = true;
        return pollToPromise(function () {
          scene.renderForSpecs();
          return globe.tilesLoaded;
        });
      }

      describe("pick", function () {
        it("throws when window position is undefined", function () {
          expect(function () {
            scene.pick(undefined);
          }).toThrowDeveloperError();
        });

        it("picks a primitive", function () {
          const rectangle = createLargeRectangle(0.0);
          expect(scene).toPickPrimitive(rectangle);
        });

        it("picks a primitive with a modified pick search area", function () {
          camera.setView({
            destination: Rectangle.fromDegrees(-10.0, -10.0, 10.0, 10.0),
          });

          const rectangle = createLargeRectangle(0.0);

          expect(scene).toPickPrimitive(rectangle, 7, 7, 5);
          expect(scene).notToPick(7, 7, 3);
        });

        it("does not pick primitives when show is false", function () {
          const rectangle = createLargeRectangle(0.0);
          rectangle.show = false;

          expect(scene).notToPick();
        });

        it("does not pick primitives when alpha is zero", function () {
          const rectangle = createLargeRectangle(0.0);
          rectangle.appearance.material.uniforms.color.alpha = 0.0;

          expect(scene).notToPick();
        });

        it("picks the top primitive", function () {
          createLargeRectangle(0.0);
          const rectangle2 = createLargeRectangle(1.0);

          expect(scene).toPickPrimitive(rectangle2);
        });

        it("picks in 2D", function () {
          scene.morphTo2D(0.0);
          camera.setView({ destination: largeRectangle });
          const rectangle = createLargeRectangle(0.0);
          scene.renderForSpecs();
          expect(scene).toPickPrimitive(rectangle);
        });

        it("picks in 3D with orthographic projection", function () {
          const frustum = new OrthographicFrustum();
          frustum.aspectRatio = 1.0;
          frustum.width = 20.0;
          camera.frustum = frustum;

          // force off center update
          expect(frustum.projectionMatrix).toBeDefined();

          camera.setView({ destination: largeRectangle });
          const rectangle = createLargeRectangle(0.0);
          scene.renderForSpecs();
          expect(scene).toPickPrimitive(rectangle);
        });

        it("picks a primitive async", async function () {
          if (webglStub) {
            return;
          }
          const rectangle = createLargeRectangle(0.0);
          const windowPosition = new Cartesian2(0, 0);

          let actual;
          let ready = false;
          scene._picking
            .pickAsync(scene, windowPosition, undefined, undefined, 1)
            .then((result) => {
              actual = result[0];
              ready = true;
            });

          await pollToPromise(function () {
            scene.renderForSpecs();
            return ready;
          });

          expect(actual).toBeDefined();
          expect(actual.primitive).toEqual(rectangle);
        });

        it("picks async throws timeout if too slow", async function () {
          if (webglStub) {
            return;
          }
          if (!scene.context.webgl2) {
            return;
          }
          spyOn(Sync.prototype, "getStatus").and.callFake(function () {
            return WebGLConstants.UNSIGNALED; // simulate never being signaled
          });
          const windowPosition = new Cartesian2(0, 0);

          let ready = false;
          let threw = false;
          scene._picking
            .pickAsync(scene, windowPosition, undefined, undefined, 1)
            .then((_result) => {
              ready = true;
            })
            .catch((_error) => {
              threw = true;
            });

          await pollToPromise(function () {
            scene.renderForSpecs();
            return ready || threw;
          });

          expect(threw).toBe(true);
          expect(ready).toBe(false);
        });
      });

      describe("pickVoxelCoordinate", function () {
        it("throws when window position is undefined", function () {
          if (!scene.context.webgl2) {
            return;
          }
          expect(function () {
            scene._picking.pickVoxelCoordinate(undefined);
          }).toThrowDeveloperError();
        });

        it("picks a voxel coordinate from a VoxelPrimitive", async function () {
          if (!scene.context.webgl2) {
            return;
          }
          const provider =
            await Cesium3DTilesVoxelProvider.fromUrl(voxelTilesetUrl);
          const primitive = new VoxelPrimitive({ provider });
          scene.primitives.add(primitive);
          scene.renderForSpecs();
          const voxelCoordinate = scene._picking.pickVoxelCoordinate(
            scene,
            new Cartesian2(0, 0),
          );
          expect(voxelCoordinate).toEqual(new Uint8Array(4));
        });
      });

      describe("pickVoxel", function () {
        it("does not pick undefined window positions", function () {
          if (!scene.context.webgl2) {
            return;
          }
          expect(function () {
            scene.pickVoxel(undefined);
          }).toThrowDeveloperError();
        });

        it("picks a voxel cell from a VoxelPrimitive", async function () {
          if (!scene.context.webgl2) {
            return;
          }
          const provider =
            await Cesium3DTilesVoxelProvider.fromUrl(voxelTilesetUrl);
          const modelMatrix = Matrix4.fromUniformScale(
            Ellipsoid.WGS84.maximumRadius,
          );
          const primitive = new VoxelPrimitive({ provider, modelMatrix });
          scene.primitives.add(primitive);
          await pollToPromise(function () {
            scene.renderForSpecs();
            const traversal = primitive._traversal;
            return traversal.isRenderable(traversal.rootNode);
          });
          expect(scene).toPickAndCall(function (result) {
            expect(result.primitive).toBe(primitive);
          });
          // Sample 3 of the 2 x 2 x 2 tile is rendered at the canvas center
          expect(scene).toPickVoxelAndCall(
            function (voxelCell) {
              expect(voxelCell.tileIndex).toBe(0);
              expect(voxelCell.sampleIndex).toBe(3);
              expect(voxelCell.hasProperty("a")).toBe(true);
              expect(voxelCell.getProperty("a")).toEqual(new Float32Array(1));
            },
            new Cartesian2(5, 5),
          );
        });

        // A single tile of procedural data in a 2 km x 2 km x 20 m box. Each
        // sample stores its own sample index.
        const voxelTransform = Matrix4.multiplyByScale(
          FixedFrameTransforms.eastNorthUpToFixedFrame(
            Cartesian3.fromDegrees(0.0, 0.0),
          ),
          new Cartesian3(1000.0, 1000.0, 10.0),
          new Matrix4(),
        );
        const canvasCenter = new Cartesian2(5, 5);

        function createSingleTileProvider(options) {
          const {
            dimensions,
            paddingBefore = Cartesian3.ZERO,
            paddingAfter = Cartesian3.ZERO,
            componentType = MetadataComponentType.FLOAT32,
          } = options;
          const { x, y, z } = Cartesian3.add(
            Cartesian3.add(dimensions, paddingBefore, new Cartesian3()),
            paddingAfter,
            new Cartesian3(),
          );
          return {
            shape: VoxelShapeType.BOX,
            dimensions,
            paddingBefore,
            paddingAfter,
            names: ["index"],
            types: [MetadataType.SCALAR],
            componentTypes: [componentType],
            globalTransform: voxelTransform,
            maximumTileCount: 1,
            requestData: function () {
              const sampleCount = x * y * z;
              const data =
                componentType === MetadataComponentType.UINT8
                  ? new Uint8Array(sampleCount)
                  : new Float32Array(sampleCount);
              for (let i = 0; i < sampleCount; i++) {
                data[i] = i;
              }
              return Promise.resolve(VoxelContent.fromMetadataArray([data]));
            },
          };
        }

        async function addVoxelPrimitive(provider) {
          const primitive = new VoxelPrimitive({ provider });
          primitive.nearestSampling = true;
          scene.primitives.add(primitive);
          await pollToPromise(function () {
            scene.renderForSpecs();
            const traversal = primitive._traversal;
            return traversal.isRenderable(traversal.rootNode);
          });
          return primitive;
        }

        // Looks straight down at the top face of a cell from 2 m above it, so
        // the cell fills the whole canvas.
        function lookAtCell(dimensions, x, y) {
          const local = new Cartesian3(
            (2.0 * (x + 0.5)) / dimensions.x - 1.0,
            (2.0 * (y + 0.5)) / dimensions.y - 1.0,
            1.2,
          );
          camera.setView({
            destination: Matrix4.multiplyByPoint(
              voxelTransform,
              local,
              new Cartesian3(),
            ),
            orientation: {
              heading: 0.0,
              pitch: -CesiumMath.PI_OVER_TWO,
              roll: 0.0,
            },
          });
        }

        it("picks samples whose pick ids do not fit in 16 bits", async function () {
          if (!scene.context.webgl2) {
            return;
          }
          const dimensions = new Cartesian3(256, 256, 1);
          const primitive = await addVoxelPrimitive(
            createSingleTileProvider({ dimensions }),
          );
          const cells = [
            [0, 0],
            [255, 254], // 65279
            [0, 255], // 65280
            [255, 255], // 65535, pick id 2^16
          ];
          for (const [x, y] of cells) {
            const sampleIndex = x + y * dimensions.x;
            lookAtCell(dimensions, x, y);
            expect(scene).toPickVoxelAndCall(function (voxelCell) {
              expect(voxelCell).toBeDefined();
              expect(voxelCell.primitive).toBe(primitive);
              expect(voxelCell.tileIndex).toBe(0);
              expect(voxelCell.sampleIndex).toBe(sampleIndex);
              expect(voxelCell.getProperty("index")).toEqual(
                new Float32Array([sampleIndex]),
              );
            }, canvasCenter);
          }
        });

        it("picks samples whose pick ids do not fit in 24 bits", async function () {
          if (!scene.context.webgl2) {
            return;
          }
          // The last sample has index 2^24 - 1, so its pick id is 2^24
          const dimensions = new Cartesian3(256, 256, 256);
          await addVoxelPrimitive(
            createSingleTileProvider({
              dimensions,
              componentType: MetadataComponentType.UINT8,
            }),
          );
          const topLayer = 255 * dimensions.x * dimensions.y;
          for (const [x, y] of [
            [0, 0],
            [255, 255],
          ]) {
            const sampleIndex = topLayer + x + y * dimensions.x;
            lookAtCell(dimensions, x, y);
            expect(scene).toPickVoxelAndCall(function (voxelCell) {
              expect(voxelCell).toBeDefined();
              expect(voxelCell.sampleIndex).toBe(sampleIndex);
            }, canvasCenter);
          }
        });

        it("picks sample indices in padded tiles", async function () {
          if (!scene.context.webgl2) {
            return;
          }
          // No padding after along y, so the last row of cells has sample
          // indices of at least 65280
          const dimensions = new Cartesian3(254, 255, 1);
          await addVoxelPrimitive(
            createSingleTileProvider({
              dimensions,
              paddingBefore: new Cartesian3(1, 1, 0),
              paddingAfter: new Cartesian3(1, 0, 0),
            }),
          );
          for (const [x, y] of [
            [0, 0],
            [0, 254], // 65281
            [253, 254], // 65534
          ]) {
            // Sample indices count the padding: the tile is 256 x 256 x 1
            const sampleIndex = x + 1 + (y + 1) * 256;
            lookAtCell(dimensions, x, y);
            expect(scene).toPickVoxelAndCall(function (voxelCell) {
              expect(voxelCell).toBeDefined();
              expect(voxelCell.sampleIndex).toBe(sampleIndex);
              expect(voxelCell.getProperty("index")).toEqual(
                new Float32Array([sampleIndex]),
              );
            }, canvasCenter);
          }
        });

        it("decodes the tile index from the pick", async function () {
          if (!scene.context.webgl2) {
            return;
          }
          const primitive = await addVoxelPrimitive(
            await Cesium3DTilesVoxelProvider.fromUrl(voxelTilesetUrl),
          );
          const traversal = primitive._traversal;
          const keyframeNode = traversal.findKeyframeNode(0);
          const findKeyframeNode = spyOn(
            traversal,
            "findKeyframeNode",
          ).and.returnValue(keyframeNode);
          // The tileset has a single 2 x 2 x 2 tile. Tile 2^21 does not exist,
          // but the decoding does not depend on it, and the pick id,
          // 2^21 * 8 + 7 + 1 = 2^24 + 8, is above 2^24.
          const tileIndex = 2097152;
          const sampleIndex = 7;
          spyOn(scene, "pick").and.returnValue({ primitive });
          spyOn(scene._picking, "pickVoxelCoordinate").and.returnValue(
            new Uint8Array([1, 0, 0, 8]),
          );

          const voxelCell = scene.pickVoxel(canvasCenter);
          expect(findKeyframeNode).toHaveBeenCalledWith(tileIndex);
          expect(voxelCell.tileIndex).toBe(tileIndex);
          expect(voxelCell.sampleIndex).toBe(sampleIndex);
        });

        it("returns undefined when no voxel sample is rendered at the pick position", async function () {
          if (!scene.context.webgl2) {
            return;
          }
          const primitive = await addVoxelPrimitive(
            await Cesium3DTilesVoxelProvider.fromUrl(voxelTilesetUrl),
          );
          const findKeyframeNode = spyOn(
            primitive._traversal,
            "findKeyframeNode",
          ).and.callThrough();
          spyOn(scene, "pick").and.returnValue({ primitive });
          spyOn(scene._picking, "pickVoxelCoordinate").and.returnValue(
            new Uint8Array(4),
          );

          expect(scene.pickVoxel(canvasCenter)).toBeUndefined();
          expect(findKeyframeNode).not.toHaveBeenCalled();
        });
      });

      describe("drillPick", function () {
        it("drill picks a primitive with a modified pick search area", function () {
          camera.setView({
            destination: Rectangle.fromDegrees(-10.0, -10.0, 10.0, 10.0),
          });

          const rectangle = createLargeRectangle(0.0);

          expect(scene).toDrillPickPrimitive(rectangle, 7, 7, 5);
          expect(scene).notToDrillPick(7, 7, 3);
        });

        it("does not drill pick undefined window positions", function () {
          expect(function () {
            scene.pick(undefined);
          }).toThrowDeveloperError();
        });

        it("drill picks multiple objects", function () {
          const rectangle1 = createLargeRectangle(0.0);
          const rectangle2 = createLargeRectangle(1.0);

          expect(scene).toDrillPickAndCall(function (pickedObjects) {
            expect(pickedObjects.length).toEqual(2);
            expect(pickedObjects[0].primitive).toEqual(rectangle2);
            expect(pickedObjects[1].primitive).toEqual(rectangle1);
          });
        });

        it("does not drill pick when show is false", function () {
          const rectangle1 = createLargeRectangle(0.0);
          const rectangle2 = createLargeRectangle(1.0);
          rectangle2.show = false;

          expect(scene).toDrillPickAndCall(function (pickedObjects) {
            expect(pickedObjects.length).toEqual(1);
            expect(pickedObjects[0].primitive).toEqual(rectangle1);
          });
        });

        it("does not drill pick when alpha is zero", function () {
          const rectangle1 = createLargeRectangle(0.0);
          const rectangle2 = createLargeRectangle(1.0);
          rectangle2.appearance.material.uniforms.color.alpha = 0.0;

          expect(scene).toDrillPickAndCall(function (pickedObjects) {
            expect(pickedObjects.length).toEqual(1);
            expect(pickedObjects[0].primitive).toEqual(rectangle1);
          });
        });

        it("can drill pick batched Primitives with show attribute", function () {
          const geometry = new RectangleGeometry({
            rectangle: Rectangle.fromDegrees(-50.0, -50.0, 50.0, 50.0),
            granularity: CesiumMath.toRadians(20.0),
            vertexFormat: EllipsoidSurfaceAppearance.VERTEX_FORMAT,
            height: 0.0,
          });

          const geometryWithHeight = new RectangleGeometry({
            rectangle: Rectangle.fromDegrees(-50.0, -50.0, 50.0, 50.0),
            granularity: CesiumMath.toRadians(20.0),
            vertexFormat: EllipsoidSurfaceAppearance.VERTEX_FORMAT,
            height: 20.0,
          });

          const instance1 = new GeometryInstance({
            id: 1,
            geometry: geometry,
            attributes: {
              show: new ShowGeometryInstanceAttribute(true),
            },
          });

          const instance2 = new GeometryInstance({
            id: 2,
            geometry: geometry,
            attributes: {
              show: new ShowGeometryInstanceAttribute(false),
            },
          });

          const instance3 = new GeometryInstance({
            id: 3,
            geometry: geometryWithHeight,
            attributes: {
              show: new ShowGeometryInstanceAttribute(true),
            },
          });

          const primitive = primitives.add(
            new Primitive({
              geometryInstances: [instance1, instance2, instance3],
              asynchronous: false,
              appearance: new EllipsoidSurfaceAppearance(),
            }),
          );

          expect(scene).toDrillPickAndCall(function (pickedObjects) {
            expect(pickedObjects.length).toEqual(2);
            expect(pickedObjects[0].primitive).toEqual(primitive);
            expect(pickedObjects[0].id).toEqual(3);
            expect(pickedObjects[1].primitive).toEqual(primitive);
            expect(pickedObjects[1].id).toEqual(1);
          });
        });

        it("can drill pick without ID", function () {
          const geometry = new RectangleGeometry({
            rectangle: Rectangle.fromDegrees(-50.0, -50.0, 50.0, 50.0),
            granularity: CesiumMath.toRadians(20.0),
            vertexFormat: EllipsoidSurfaceAppearance.VERTEX_FORMAT,
          });

          const instance1 = new GeometryInstance({
            geometry: geometry,
            attributes: {
              show: new ShowGeometryInstanceAttribute(true),
            },
          });

          const instance2 = new GeometryInstance({
            geometry: geometry,
            attributes: {
              show: new ShowGeometryInstanceAttribute(true),
            },
          });

          const primitive = primitives.add(
            new Primitive({
              geometryInstances: [instance1, instance2],
              asynchronous: false,
              appearance: new EllipsoidSurfaceAppearance(),
            }),
          );

          expect(scene).toDrillPickAndCall(function (pickedObjects) {
            expect(pickedObjects.length).toEqual(1);
            expect(pickedObjects[0].primitive).toEqual(primitive);
          });
        });

        it("can drill pick batched Primitives without show attribute", function () {
          const geometry = new RectangleGeometry({
            rectangle: Rectangle.fromDegrees(-50.0, -50.0, 50.0, 50.0),
            granularity: CesiumMath.toRadians(20.0),
            vertexFormat: EllipsoidSurfaceAppearance.VERTEX_FORMAT,
            height: 0.0,
          });

          const geometryWithHeight = new RectangleGeometry({
            rectangle: Rectangle.fromDegrees(-50.0, -50.0, 50.0, 50.0),
            granularity: CesiumMath.toRadians(20.0),
            vertexFormat: EllipsoidSurfaceAppearance.VERTEX_FORMAT,
            height: 20.0,
          });

          const instance1 = new GeometryInstance({
            id: 1,
            geometry: geometry,
          });

          const instance2 = new GeometryInstance({
            id: 2,
            geometry: geometry,
          });

          const instance3 = new GeometryInstance({
            id: 3,
            geometry: geometryWithHeight,
          });

          const primitive = primitives.add(
            new Primitive({
              geometryInstances: [instance1, instance2, instance3],
              asynchronous: false,
              appearance: new EllipsoidSurfaceAppearance(),
            }),
          );

          expect(scene).toDrillPickAndCall(function (pickedObjects) {
            expect(pickedObjects.length).toEqual(1);
            expect(pickedObjects[0].primitive).toEqual(primitive);
            expect(pickedObjects[0].id).toEqual(3);
          });
        });

        it("stops drill picking when the limit is reached.", function () {
          createLargeRectangle(0.0);
          const rectangle2 = createLargeRectangle(1.0);
          const rectangle3 = createLargeRectangle(2.0);
          const rectangle4 = createLargeRectangle(3.0);

          expect(scene).toDrillPickAndCall(function (pickedObjects) {
            expect(pickedObjects.length).toEqual(3);
            expect(pickedObjects[0].primitive).toEqual(rectangle4);
            expect(pickedObjects[1].primitive).toEqual(rectangle3);
            expect(pickedObjects[2].primitive).toEqual(rectangle2);
          }, 3);
        });

        it("stops drill picking when a picked object cannot be hidden", function () {
          const rectangle = createLargeRectangle(0.0);
          Object.defineProperty(rectangle, "show", {
            get: () => true,
            set: () => {},
          });

          expect(scene).toDrillPickAndCall(function (pickedObjects) {
            expect(pickedObjects.length).toEqual(1);
            expect(pickedObjects[0].primitive).toEqual(rectangle);
          });
        });

        it("drill picks each feature of a model without hiding the model", function () {
          const model = { show: true };
          const shows = [true, true];
          const featureTable = {
            getShow: (featureId) => shows[featureId],
            setShow: (featureId, show) => (shows[featureId] = show),
          };
          const features = [0, 1].map(
            (featureId) => new ModelFeature({ model, featureTable, featureId }),
          );
          spyOn(scene._picking, "pick").and.callFake(() =>
            model.show
              ? features.filter((feature) => feature.show).slice(0, 1)
              : [],
          );

          expect(scene.drillPick(new Cartesian2(0, 0))).toEqual(features);
          expect(model.show).toBe(true);
          expect(shows).toEqual([true, true]);
        });

        describe("glTF model features", function () {
          const buildingsUrl =
            "./Data/Models/glTF-2.0/BuildingsMetadata/glTF/buildings-metadata.gltf";
          let modelScene;

          beforeEach(function () {
            modelScene = createScene({
              canvas: createCanvas(64, 64),
              contextOptions: contextOptions,
            });
          });

          afterEach(function () {
            modelScene.destroyForSpecs();
          });

          async function loadBuildings() {
            const model = await loadAndZoomToModelAsync(
              { url: buildingsUrl },
              modelScene,
            );
            const { center, radius } = model.boundingSphere;
            modelScene.camera.lookAt(
              center,
              new HeadingPitchRange(0.0, -0.2, radius * 2.5),
            );
            modelScene.renderForSpecs();
            return model;
          }

          function findOverlappingFeatures(model) {
            for (let y = 4; y < 64; y += 8) {
              for (let x = 4; x < 64; x += 8) {
                const windowPosition = new Cartesian2(x, y);
                const features = modelScene
                  .drillPick(windowPosition, undefined, 1, 1)
                  .filter(
                    (object) =>
                      object instanceof ModelFeature &&
                      object.primitive === model,
                  );
                if (features.length >= 2) {
                  return { windowPosition, features };
                }
              }
            }
            return undefined;
          }

          it("drill picks overlapping features of a model and restores them", async function () {
            if (webglStub) {
              return;
            }
            const model = await loadBuildings();
            const overlap = findOverlappingFeatures(model);
            expect(overlap).toBeDefined();
            const [front, back] = overlap.features;
            expect(front.featureId).not.toEqual(back.featureId);

            const ray = modelScene.camera.getPickRay(overlap.windowPosition);
            const behind = modelScene.pickFromRay(ray, [front]);
            expect(behind.object.primitive).toBe(model);
            expect(behind.object).not.toBe(front);

            expect(model.show).toBe(true);
            expect(front.show).toBe(true);
            expect(modelScene.pick(overlap.windowPosition, 1, 1)).toBe(front);
          });

          it("passes through a model excluded as a whole in one step", async function () {
            if (webglStub) {
              return;
            }
            const model = await loadBuildings();
            const overlap = findOverlappingFeatures(model);
            expect(overlap).toBeDefined();

            const ray = modelScene.camera.getPickRay(overlap.windowPosition);
            spyOn(modelScene, "updateAndExecuteCommands").and.callThrough();
            const result = modelScene.pickFromRay(ray, [model]);
            expect(result?.object?.primitive).not.toBe(model);
            expect(modelScene.updateAndExecuteCommands.calls.count()).toEqual(
              2,
            );
            expect(model.show).toBe(true);
          });
        });
      });

      async function picksFromRayTileset(style) {
        const tileset = await createTileset(batchedTilesetUrl);
        tileset.style = style;
        expect(scene).toPickFromRayAndCall(function (result) {
          const primitive = result.object.primitive;
          const position = result.position;

          expect(primitive).toBe(tileset);

          if (scene.context.depthTexture) {
            const minimumHeight = Cartesian3.fromRadians(0.0, 0.0).x;
            const maximumHeight = minimumHeight + 20.0; // Rough height of tile
            expect(position.x).toBeGreaterThan(minimumHeight);
            expect(position.x).toBeLessThan(maximumHeight);
            expect(position.y).toEqualEpsilon(0.0, CesiumMath.EPSILON5);
            expect(position.z).toEqualEpsilon(0.0, CesiumMath.EPSILON5);
          }
        }, primitiveRay);
      }

      describe("pickFromRay", function () {
        it("picks a tileset", function () {
          return picksFromRayTileset();
        });

        it("picks a translucent tileset", function () {
          const style = new Cesium3DTileStyle({
            color: 'color("white", 0.5)',
          });
          return picksFromRayTileset(style);
        });

        it("picks the globe", async function () {
          if (!scene.context.depthTexture) {
            return;
          }
          await createGlobe();
          expect(scene).toPickFromRayAndCall(function (result) {
            expect(result.object).toBeUndefined();
            expect(result.position).toBeDefined();
            expect(result.position.x).toBeGreaterThan(
              Ellipsoid.WGS84.minimumRadius,
            );
            expect(result.position.y).toEqualEpsilon(0.0, CesiumMath.EPSILON5);
            expect(result.position.z).toEqualEpsilon(0.0, CesiumMath.EPSILON5);
          }, primitiveRay);
        });

        it("picks a primitive", function () {
          const rectangle = createSmallRectangle(0.0);
          expect(scene).toPickFromRayAndCall(function (result) {
            const primitive = result.object.primitive;
            const position = result.position;

            expect(primitive).toBe(rectangle);

            if (scene.context.depthTexture) {
              const expectedPosition = Cartesian3.fromRadians(0.0, 0.0);
              expect(position).toEqualEpsilon(
                expectedPosition,
                CesiumMath.EPSILON5,
              );
            }
          }, primitiveRay);
        });

        it("returns undefined if no primitives are picked", function () {
          createLargeRectangle(0.0);
          expect(scene).toPickFromRayAndCall(function (result) {
            expect(result).toBeUndefined();
          }, offscreenRay);
        });

        it("does not pick primitives when show is false", function () {
          const rectangle = createLargeRectangle(0.0);
          rectangle.show = false;
          expect(scene).toPickFromRayAndCall(function (result) {
            expect(result).toBeUndefined();
          }, primitiveRay);
        });

        it("does not pick primitives when alpha is zero", function () {
          const rectangle = createLargeRectangle(0.0);
          rectangle.appearance.material.uniforms.color.alpha = 0.0;
          expect(scene).toPickFromRayAndCall(function (result) {
            expect(result).toBeUndefined();
          }, primitiveRay);
        });

        it("picks the top primitive", function () {
          createLargeRectangle(0.0);
          const rectangle2 = createLargeRectangle(1.0);
          expect(scene).toPickFromRayAndCall(function (result) {
            expect(result.object.primitive).toBe(rectangle2);
          }, primitiveRay);
        });

        it("excludes objects", function () {
          const rectangle1 = createLargeRectangle(0.0);
          const rectangle2 = createLargeRectangle(1.0);
          const rectangle3 = createLargeRectangle(2.0);
          const rectangle4 = createLargeRectangle(3.0);
          rectangle4.show = false;

          expect(scene).toPickFromRayAndCall(
            function (result) {
              expect(result.object.primitive).toBe(rectangle1);
            },
            primitiveRay,
            [rectangle2, rectangle3, rectangle4],
          );

          // Tests that rectangle4 does not get un-hidden
          expect(scene).toPickFromRayAndCall(function (result) {
            expect(result.object.primitive).toBe(rectangle3);
          }, primitiveRay);
        });

        it("picks primitive that doesn't write depth", function () {
          const collection = scene.primitives.add(
            new PointPrimitiveCollection(),
          );
          const point = collection.add({
            position: Cartographic.fromRadians(0.0, 0.0, 100.0),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          });
          expect(scene).toPickFromRayAndCall(
            function (result) {
              expect(result.object.primitive).toBe(point);
              expect(result.position).toBeUndefined();
            },
            primitiveRay,
            [],
            0.01,
          );
        });

        it("changes width", async function () {
          await createTileset(pointCloudTilesetUrl);
          expect(scene).toPickFromRayAndCall(
            function (result) {
              expect(result).toBeUndefined();
            },
            primitiveRay,
            [],
            0.1,
          );
          expect(scene).toPickFromRayAndCall(
            function (result) {
              expect(result).toBeDefined();
            },
            primitiveRay,
            [],
            1.0,
          );
        });

        it("throws if ray is undefined", function () {
          expect(function () {
            scene.pickFromRay(undefined);
          }).toThrowDeveloperError();
        });

        it("throws if scene camera is in 2D", function () {
          scene.morphTo2D(0.0);
          expect(function () {
            scene.pickFromRay(primitiveRay);
          }).toThrowDeveloperError();
        });

        it("throws if scene camera is in CV", function () {
          scene.morphToColumbusView(0.0);
          expect(function () {
            scene.pickFromRay(primitiveRay);
          }).toThrowDeveloperError();
        });
      });

      describe("drillPickFromRay", function () {
        it("drill picks a primitive", function () {
          const rectangle = createSmallRectangle(0.0);
          expect(scene).toDrillPickFromRayAndCall(function (results) {
            expect(results.length).toBe(1);

            const primitive = results[0].object.primitive;
            const position = results[0].position;

            expect(primitive).toBe(rectangle);

            if (scene.context.depthTexture) {
              const expectedPosition = Cartesian3.fromRadians(0.0, 0.0);
              expect(position).toEqualEpsilon(
                expectedPosition,
                CesiumMath.EPSILON5,
              );
            } else {
              expect(position).toBeUndefined();
            }
          }, primitiveRay);
        });

        it("drill picks multiple primitives", function () {
          const rectangle1 = createSmallRectangle(0.0);
          const rectangle2 = createSmallRectangle(1.0);
          expect(scene).toDrillPickFromRayAndCall(function (results) {
            expect(results.length).toBe(2);

            // rectangle2 is picked before rectangle1
            expect(results[0].object.primitive).toBe(rectangle2);
            expect(results[1].object.primitive).toBe(rectangle1);

            if (scene.context.depthTexture) {
              const rectangleCenter1 = Cartesian3.fromRadians(0.0, 0.0, 0.0);
              const rectangleCenter2 = Cartesian3.fromRadians(0.0, 0.0, 1.0);
              expect(results[0].position).toEqualEpsilon(
                rectangleCenter2,
                CesiumMath.EPSILON5,
              );
              expect(results[1].position).toEqualEpsilon(
                rectangleCenter1,
                CesiumMath.EPSILON5,
              );
            } else {
              expect(results[0].position).toBeUndefined();
              expect(results[1].position).toBeUndefined();
            }
          }, primitiveRay);
        });

        it("does not drill pick when show is false", function () {
          const rectangle1 = createLargeRectangle(0.0);
          const rectangle2 = createLargeRectangle(1.0);
          rectangle2.show = false;
          expect(scene).toDrillPickFromRayAndCall(function (results) {
            expect(results.length).toEqual(1);
            expect(results[0].object.primitive).toEqual(rectangle1);
          }, primitiveRay);
        });

        it("does not drill pick when alpha is zero", function () {
          const rectangle1 = createLargeRectangle(0.0);
          const rectangle2 = createLargeRectangle(1.0);
          rectangle2.appearance.material.uniforms.color.alpha = 0.0;
          expect(scene).toDrillPickFromRayAndCall(function (results) {
            expect(results.length).toEqual(1);
            expect(results[0].object.primitive).toEqual(rectangle1);
          }, primitiveRay);
        });

        it("returns empty array if no primitives are picked", function () {
          createLargeRectangle(0.0);
          createLargeRectangle(1.0);
          expect(scene).toDrillPickFromRayAndCall(function (results) {
            expect(results.length).toEqual(0);
          }, offscreenRay);
        });

        it("can drill pick batched Primitives with show attribute", function () {
          const geometry = new RectangleGeometry({
            rectangle: Rectangle.fromDegrees(-50.0, -50.0, 50.0, 50.0),
            granularity: CesiumMath.toRadians(20.0),
            vertexFormat: EllipsoidSurfaceAppearance.VERTEX_FORMAT,
            height: 0.0,
          });

          const geometryWithHeight = new RectangleGeometry({
            rectangle: Rectangle.fromDegrees(-50.0, -50.0, 50.0, 50.0),
            granularity: CesiumMath.toRadians(20.0),
            vertexFormat: EllipsoidSurfaceAppearance.VERTEX_FORMAT,
            height: 1.0,
          });

          const instance1 = new GeometryInstance({
            id: 1,
            geometry: geometry,
            attributes: {
              show: new ShowGeometryInstanceAttribute(true),
            },
          });

          const instance2 = new GeometryInstance({
            id: 2,
            geometry: geometry,
            attributes: {
              show: new ShowGeometryInstanceAttribute(false),
            },
          });

          const instance3 = new GeometryInstance({
            id: 3,
            geometry: geometryWithHeight,
            attributes: {
              show: new ShowGeometryInstanceAttribute(true),
            },
          });

          const primitive = primitives.add(
            new Primitive({
              geometryInstances: [instance1, instance2, instance3],
              asynchronous: false,
              appearance: new EllipsoidSurfaceAppearance(),
            }),
          );

          expect(scene).toDrillPickFromRayAndCall(function (results) {
            expect(results.length).toEqual(2);
            expect(results[0].object.primitive).toEqual(primitive);
            expect(results[0].object.id).toEqual(3);
            expect(results[1].object.primitive).toEqual(primitive);
            expect(results[1].object.id).toEqual(1);
          }, primitiveRay);
        });

        it("can drill pick without ID", function () {
          const geometry = new RectangleGeometry({
            rectangle: Rectangle.fromDegrees(-50.0, -50.0, 50.0, 50.0),
            granularity: CesiumMath.toRadians(20.0),
            vertexFormat: EllipsoidSurfaceAppearance.VERTEX_FORMAT,
          });

          const instance1 = new GeometryInstance({
            geometry: geometry,
            attributes: {
              show: new ShowGeometryInstanceAttribute(true),
            },
          });

          const instance2 = new GeometryInstance({
            geometry: geometry,
            attributes: {
              show: new ShowGeometryInstanceAttribute(true),
            },
          });

          const primitive = primitives.add(
            new Primitive({
              geometryInstances: [instance1, instance2],
              asynchronous: false,
              appearance: new EllipsoidSurfaceAppearance(),
            }),
          );

          expect(scene).toDrillPickFromRayAndCall(function (results) {
            expect(results.length).toEqual(1);
            expect(results[0].object.primitive).toEqual(primitive);
          }, primitiveRay);
        });

        it("can drill pick batched Primitives without show attribute", function () {
          const geometry = new RectangleGeometry({
            rectangle: Rectangle.fromDegrees(-50.0, -50.0, 50.0, 50.0),
            granularity: CesiumMath.toRadians(20.0),
            vertexFormat: EllipsoidSurfaceAppearance.VERTEX_FORMAT,
            height: 0.0,
          });

          const geometryWithHeight = new RectangleGeometry({
            rectangle: Rectangle.fromDegrees(-50.0, -50.0, 50.0, 50.0),
            granularity: CesiumMath.toRadians(20.0),
            vertexFormat: EllipsoidSurfaceAppearance.VERTEX_FORMAT,
            height: 1.0,
          });

          const instance1 = new GeometryInstance({
            id: 1,
            geometry: geometry,
          });

          const instance2 = new GeometryInstance({
            id: 2,
            geometry: geometry,
          });

          const instance3 = new GeometryInstance({
            id: 3,
            geometry: geometryWithHeight,
          });

          const primitive = primitives.add(
            new Primitive({
              geometryInstances: [instance1, instance2, instance3],
              asynchronous: false,
              appearance: new EllipsoidSurfaceAppearance(),
            }),
          );

          expect(scene).toDrillPickFromRayAndCall(function (results) {
            expect(results.length).toEqual(1);
            expect(results[0].object.primitive).toEqual(primitive);
            expect(results[0].object.id).toEqual(3);
          }, primitiveRay);
        });

        it("stops drill picking when the limit is reached.", function () {
          createLargeRectangle(0.0);
          const rectangle2 = createLargeRectangle(1.0);
          const rectangle3 = createLargeRectangle(2.0);
          const rectangle4 = createLargeRectangle(3.0);

          expect(scene).toDrillPickFromRayAndCall(
            function (results) {
              expect(results.length).toEqual(3);
              expect(results[0].object.primitive).toEqual(rectangle4);
              expect(results[1].object.primitive).toEqual(rectangle3);
              expect(results[2].object.primitive).toEqual(rectangle2);
            },
            primitiveRay,
            3,
          );
        });

        it("excludes objects", function () {
          createLargeRectangle(0.0);
          const rectangle2 = createLargeRectangle(1.0);
          const rectangle3 = createLargeRectangle(2.0);
          const rectangle4 = createLargeRectangle(3.0);
          const rectangle5 = createLargeRectangle(4.0);
          expect(scene).toDrillPickFromRayAndCall(
            function (results) {
              expect(results.length).toBe(2);
              expect(results[0].object.primitive).toBe(rectangle4);
              expect(results[1].object.primitive).toBe(rectangle2);
            },
            primitiveRay,
            2,
            [rectangle5, rectangle3],
          );
        });

        it("changes width", async function () {
          await createTileset(pointCloudTilesetUrl);
          expect(scene).toDrillPickFromRayAndCall(
            function (result) {
              expect(result.length).toBe(0);
            },
            primitiveRay,
            [],
            0.1,
          );
          expect(scene).toDrillPickFromRayAndCall(
            function (result) {
              expect(result.length).toBe(1);
            },
            primitiveRay,
            Number.POSITIVE_INFINITY,
            [],
            1.0,
          );
        });

        it("throws if ray is undefined", function () {
          expect(function () {
            scene.drillPickFromRay(undefined);
          }).toThrowDeveloperError();
        });

        it("throws if scene camera is in 2D", function () {
          scene.morphTo2D(0.0);
          expect(function () {
            scene.drillPickFromRay(primitiveRay);
          }).toThrowDeveloperError();
        });

        it("throws if scene camera is in CV", function () {
          scene.morphToColumbusView(0.0);
          expect(function () {
            scene.drillPickFromRay(primitiveRay);
          }).toThrowDeveloperError();
        });
      });

      describe("sampleHeight", function () {
        it("samples height from tileset", async function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          const cartographic = new Cartographic(0.0, 0.0);
          await createTileset(batchedTilesetUrl);
          expect(scene).toSampleHeightAndCall(function (height) {
            expect(height).toBeGreaterThan(0.0);
            expect(height).toBeLessThan(20.0); // Rough height of tile
          }, cartographic);
        });

        it("samples height from the globe", async function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          const cartographic = new Cartographic(0.0, 0.0);
          await createGlobe();
          expect(scene).toSampleHeightAndCall(function (height) {
            expect(height).toBeDefined();
          }, cartographic);
        });

        it("samples height from primitive", function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          createSmallRectangle(0.0);
          const cartographic = new Cartographic(0.0, 0.0);
          expect(scene).toSampleHeightAndCall(function (height) {
            expect(height).toEqualEpsilon(0.0, CesiumMath.EPSILON3);
          }, cartographic);
        });

        it("samples height from the top primitive", function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          createSmallRectangle(0.0);
          createSmallRectangle(1.0);
          const cartographic = new Cartographic(0.0, 0.0);
          expect(scene).toSampleHeightAndCall(function (height) {
            expect(height).toEqualEpsilon(1.0, CesiumMath.EPSILON3);
          }, cartographic);
        });

        it("returns undefined if no height is sampled", function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          createSmallRectangle(0.0);
          const cartographic = new Cartographic(1.0, 0.0);
          expect(scene).toSampleHeightAndCall(function (height) {
            expect(height).toBeUndefined();
          }, cartographic);
        });

        it("excludes objects", function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          createSmallRectangle(0.0);
          const rectangle2 = createSmallRectangle(1.0);
          const rectangle3 = createSmallRectangle(2.0);
          const cartographic = new Cartographic(0.0, 0.0);
          expect(scene).toSampleHeightAndCall(
            function (height) {
              expect(height).toEqualEpsilon(0.0, CesiumMath.EPSILON3);
            },
            cartographic,
            [rectangle2, rectangle3],
          );
        });

        it("excludes primitive that doesn't write depth", function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          const rectangle = createSmallRectangle(0.0);
          const height = 100.0;
          const cartographic = new Cartographic(0.0, 0.0, height);
          const collection = scene.primitives.add(
            new PointPrimitiveCollection(),
          );
          const point = collection.add({
            position: Cartographic.toCartesian(cartographic),
          });

          expect(scene).toSampleHeightAndCall(function (height) {
            expect(height).toEqualEpsilon(height, CesiumMath.EPSILON3);
          }, cartographic);

          point.disableDepthTestDistance = Number.POSITIVE_INFINITY;
          expect(scene).toSampleHeightAndCall(function (height) {
            expect(height).toEqualEpsilon(0.0, CesiumMath.EPSILON3);
          }, cartographic);

          rectangle.show = false;
          expect(scene).toSampleHeightAndCall(function (height) {
            expect(height).toBeUndefined();
          }, cartographic);
        });

        it("changes width", async function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          const cartographic = new Cartographic(0.0, 0.0);
          await createTileset(pointCloudTilesetUrl);
          expect(scene).toSampleHeightAndCall(
            function (height) {
              expect(height).toBeUndefined();
            },
            cartographic,
            [],
            0.1,
          );
          expect(scene).toSampleHeightAndCall(
            function (height) {
              expect(height).toBeDefined();
            },
            cartographic,
            [],
            1.0,
          );
        });

        it("throws if position is undefined", function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          expect(function () {
            scene.sampleHeight(undefined);
          }).toThrowDeveloperError();
        });

        it("throws if scene camera is in 2D", function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          scene.morphTo2D(0.0);
          const cartographic = new Cartographic(0.0, 0.0);
          expect(function () {
            scene.sampleHeight(cartographic);
          }).toThrowDeveloperError();
        });

        it("throws if scene camera is in CV", function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          scene.morphToColumbusView(0.0);
          const cartographic = new Cartographic(0.0, 0.0);
          expect(function () {
            scene.sampleHeight(cartographic);
          }).toThrowDeveloperError();
        });

        it("throws if sampleHeight is not supported", function () {
          if (!scene.sampleHeightSupported || scene.context.webgl2) {
            return;
          }
          // Disable extension
          const depthTexture = scene.context._depthTexture;
          scene.context._depthTexture = false;

          const cartographic = new Cartographic(0.0, 0.0);
          expect(function () {
            scene.sampleHeight(cartographic);
          }).toThrowDeveloperError();

          // Re-enable extension
          scene.context._depthTexture = depthTexture;
        });
      });

      describe("clampToHeight", function () {
        it("clamps to tileset", async function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          const cartesian = Cartesian3.fromRadians(0.0, 0.0, 100000.0);
          await createTileset(batchedTilesetUrl);
          expect(scene).toClampToHeightAndCall(function (position) {
            const minimumHeight = Cartesian3.fromRadians(0.0, 0.0).x;
            const maximumHeight = minimumHeight + 20.0; // Rough height of tile
            expect(position.x).toBeGreaterThan(minimumHeight);
            expect(position.x).toBeLessThan(maximumHeight);
            expect(position.y).toEqualEpsilon(0.0, CesiumMath.EPSILON5);
            expect(position.z).toEqualEpsilon(0.0, CesiumMath.EPSILON5);
          }, cartesian);
        });

        it("clamps to the globe", async function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          const cartesian = Cartesian3.fromRadians(0.0, 0.0, 100000.0);
          await createGlobe();
          expect(scene).toClampToHeightAndCall(function (position) {
            expect(position).toBeDefined();
          }, cartesian);
        });

        it("clamps to primitive", function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          createSmallRectangle(0.0);
          const cartesian = Cartesian3.fromRadians(0.0, 0.0, 100000.0);
          expect(scene).toClampToHeightAndCall(function (cartesian) {
            const expectedCartesian = Cartesian3.fromRadians(0.0, 0.0);
            expect(cartesian).toEqualEpsilon(
              expectedCartesian,
              CesiumMath.EPSILON5,
            );
          }, cartesian);
        });

        it("clamps to top primitive", function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          createSmallRectangle(0.0);
          createSmallRectangle(1.0);
          const cartesian = Cartesian3.fromRadians(0.0, 0.0, 100000.0);
          expect(scene).toClampToHeightAndCall(function (cartesian) {
            const expectedCartesian = Cartesian3.fromRadians(0.0, 0.0, 1.0);
            expect(cartesian).toEqualEpsilon(
              expectedCartesian,
              CesiumMath.EPSILON5,
            );
          }, cartesian);
        });

        it("returns undefined if there was nothing to clamp to", function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          createSmallRectangle(0.0);
          const cartesian = Cartesian3.fromRadians(1.0, 0.0, 100000.0);
          expect(scene).toClampToHeightAndCall(function (cartesian) {
            expect(cartesian).toBeUndefined();
          }, cartesian);
        });

        it("excludes objects", function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          createSmallRectangle(0.0);
          const rectangle2 = createSmallRectangle(1.0);
          const rectangle3 = createSmallRectangle(2.0);
          const cartesian = Cartesian3.fromRadians(0.0, 0.0, 100000.0);
          expect(scene).toClampToHeightAndCall(
            function (cartesian) {
              const expectedCartesian = Cartesian3.fromRadians(0.0, 0.0);
              expect(cartesian).toEqualEpsilon(
                expectedCartesian,
                CesiumMath.EPSILON5,
              );
            },
            cartesian,
            [rectangle2, rectangle3],
          );
        });

        it("excludes primitive that doesn't write depth", function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          const rectangle = createSmallRectangle(0.0);
          const cartesian = Cartesian3.fromRadians(0.0, 0.0, 100.0);
          const collection = scene.primitives.add(
            new PointPrimitiveCollection(),
          );
          const point = collection.add({
            position: cartesian,
          });

          expect(scene).toClampToHeightAndCall(function (clampedCartesian) {
            expect(clampedCartesian).toEqualEpsilon(
              cartesian,
              CesiumMath.EPSILON3,
            );
          }, cartesian);

          point.disableDepthTestDistance = Number.POSITIVE_INFINITY;
          expect(scene).toClampToHeightAndCall(function (clampedCartesian) {
            expect(clampedCartesian).toEqualEpsilon(
              cartesian,
              CesiumMath.EPSILON3,
            );
          }, cartesian);

          rectangle.show = false;
          expect(scene).toClampToHeightAndCall(function (clampedCartesian) {
            expect(clampedCartesian).toBeUndefined();
          }, cartesian);
        });

        it("changes width", async function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          const cartesian = Cartesian3.fromRadians(0.0, 0.0, 100.0);
          await createTileset(pointCloudTilesetUrl);
          expect(scene).toClampToHeightAndCall(
            function (clampedCartesian) {
              expect(clampedCartesian).toBeUndefined();
            },
            cartesian,
            [],
            0.1,
          );
          expect(scene).toClampToHeightAndCall(
            function (clampedCartesian) {
              expect(clampedCartesian).toBeDefined();
            },
            cartesian,
            [],
            1.0,
          );
        });

        it("throws if cartesian is undefined", function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          expect(function () {
            scene.clampToHeight(undefined);
          }).toThrowDeveloperError();
        });

        it("throws if scene camera is in 2D", function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          scene.morphTo2D(0.0);
          const cartesian = Cartesian3.fromRadians(0.0, 0.0, 100000.0);
          expect(function () {
            scene.clampToHeight(cartesian);
          }).toThrowDeveloperError();
        });

        it("throws if scene camera is in CV", function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          scene.morphToColumbusView(0.0);
          const cartesian = Cartesian3.fromRadians(0.0, 0.0, 100000.0);
          expect(function () {
            scene.clampToHeight(cartesian);
          }).toThrowDeveloperError();
        });

        it("throws if clampToHeight is not supported", function () {
          if (!scene.clampToHeightSupported || scene.context.webgl2) {
            return;
          }
          // Disable extension
          const depthTexture = scene.context._depthTexture;
          scene.context._depthTexture = false;

          const cartesian = Cartesian3.fromRadians(0.0, 0.0, 100000.0);
          expect(function () {
            scene.clampToHeight(cartesian);
          }).toThrowDeveloperError();

          // Re-enable extension
          scene.context._depthTexture = depthTexture;
        });
      });

      function pickFromRayMostDetailed(ray, objectsToExclude, width) {
        let result;
        let completed = false;
        scene
          .pickFromRayMostDetailed(ray, objectsToExclude, width)
          .then(function (pickResult) {
            result = pickResult;
            completed = true;
          });
        return pollToPromise(function () {
          // Scene requires manual updates in the tests to move along the promise
          scene.renderForSpecs();
          return completed;
        }).then(function () {
          return result;
        });
      }

      function drillPickFromRayMostDetailed(
        ray,
        limit,
        objectsToExclude,
        width,
      ) {
        let result;
        let completed = false;
        scene
          .drillPickFromRayMostDetailed(ray, limit, objectsToExclude, width)
          .then(function (pickResult) {
            result = pickResult;
            completed = true;
          });
        return pollToPromise(function () {
          // Scene requires manual updates in the tests to move along the promise
          scene.renderForSpecs();
          return completed;
        }).then(function () {
          return result;
        });
      }

      function sampleHeightMostDetailed(
        cartographics,
        objectsToExclude,
        width,
      ) {
        let result;
        let completed = false;
        scene
          .sampleHeightMostDetailed(cartographics, objectsToExclude, width)
          .then(function (pickResult) {
            result = pickResult;
            completed = true;
          });
        return pollToPromise(function () {
          // Scene requires manual updates in the tests to move along the promise
          scene.renderForSpecs();
          return completed;
        }).then(function () {
          return result;
        });
      }

      function clampToHeightMostDetailed(cartesians, objectsToExclude, width) {
        let result;
        let completed = false;
        scene
          .clampToHeightMostDetailed(cartesians, objectsToExclude, width)
          .then(function (pickResult) {
            result = pickResult;
            completed = true;
          });
        return pollToPromise(function () {
          // Scene requires manual updates in the tests to move along the promise
          scene.renderForSpecs();
          return completed;
        }).then(function () {
          return result;
        });
      }

      describe("pickFromRayMostDetailed", function () {
        it("picks a tileset", async function () {
          if (webglStub) {
            return;
          }
          scene.camera.setView({ destination: offscreenRectangle });
          const tileset = await createTileset(batchedTilesetUrl);
          const result = await pickFromRayMostDetailed(primitiveRay);
          const primitive = result.object.primitive;
          const position = result.position;

          expect(primitive).toBe(tileset);

          if (scene.context.depthTexture) {
            const minimumHeight = Cartesian3.fromRadians(0.0, 0.0).x;
            const maximumHeight = minimumHeight + 20.0; // Rough height of tile
            expect(position.x).toBeGreaterThan(minimumHeight);
            expect(position.x).toBeLessThan(maximumHeight);
            expect(position.y).toEqualEpsilon(0.0, CesiumMath.EPSILON5);
            expect(position.z).toEqualEpsilon(0.0, CesiumMath.EPSILON5);
          }
        });

        it("excludes tileset in objectsToExclude list", async function () {
          if (webglStub) {
            return;
          }
          scene.camera.setView({ destination: offscreenRectangle });
          const tileset = await createTileset(batchedTilesetUrl);
          const objectsToExclude = [tileset];
          const result = await pickFromRayMostDetailed(
            primitiveRay,
            objectsToExclude,
          );
          expect(result).toBeUndefined();
        });

        it("excludes tileset whose show is false", async function () {
          if (webglStub) {
            return;
          }
          scene.camera.setView({ destination: offscreenRectangle });
          const tileset = await createTileset(batchedTilesetUrl);
          tileset.show = false;
          const result = await pickFromRayMostDetailed(primitiveRay);
          expect(result).toBeUndefined();
        });

        it("picks a primitive", async function () {
          if (webglStub) {
            return;
          }
          const rectangle = createSmallRectangle(0.0);
          scene.camera.setView({ destination: offscreenRectangle });
          const result = await pickFromRayMostDetailed(primitiveRay);
          const primitive = result.object.primitive;
          const position = result.position;

          expect(primitive).toBe(rectangle);

          if (scene.context.depthTexture) {
            const expectedPosition = Cartesian3.fromRadians(0.0, 0.0);
            expect(position).toEqualEpsilon(
              expectedPosition,
              CesiumMath.EPSILON5,
            );
          }
        });

        it("returns undefined if no primitives are picked", async function () {
          if (webglStub) {
            return;
          }
          createLargeRectangle(0.0);
          scene.camera.setView({ destination: offscreenRectangle });
          const result = await pickFromRayMostDetailed(offscreenRay);
          expect(result).toBeUndefined();
        });

        it("picks the top primitive", async function () {
          if (webglStub) {
            return;
          }
          createLargeRectangle(0.0);
          const rectangle2 = createLargeRectangle(1.0);
          scene.camera.setView({ destination: offscreenRectangle });
          const result = await pickFromRayMostDetailed(primitiveRay);
          expect(result.object.primitive).toBe(rectangle2);
        });

        it("excludes objects", async function () {
          if (webglStub) {
            return;
          }
          const rectangle1 = createLargeRectangle(0.0);
          const rectangle2 = createLargeRectangle(1.0);
          const rectangle3 = createLargeRectangle(2.0);
          const rectangle4 = createLargeRectangle(3.0);
          rectangle4.show = false;

          scene.camera.setView({ destination: offscreenRectangle });
          const result1 = await pickFromRayMostDetailed(primitiveRay, [
            rectangle2,
            rectangle3,
            rectangle4,
          ]);
          expect(result1.object.primitive).toBe(rectangle1);
          const result2 = await pickFromRayMostDetailed(primitiveRay);
          expect(result2.object.primitive).toBe(rectangle3);
        });

        it("picks primitive that doesn't write depth", async function () {
          if (webglStub) {
            return;
          }
          const collection = scene.primitives.add(
            new PointPrimitiveCollection(),
          );
          const point = collection.add({
            position: Cartographic.fromRadians(0.0, 0.0, 100.0),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          });

          scene.camera.setView({ destination: offscreenRectangle });
          const result = await pickFromRayMostDetailed(primitiveRay, [], 0.01);
          expect(result.object.primitive).toBe(point);
          expect(result.position).toBeUndefined();
        });

        it("changes width", async function () {
          if (webglStub) {
            return;
          }
          await createTileset(pointCloudTilesetUrl);
          const result1 = await pickFromRayMostDetailed(primitiveRay, [], 0.1);
          expect(result1).toBeUndefined();
          const result2 = await pickFromRayMostDetailed(primitiveRay, [], 1.0);
          expect(result2).toBeDefined();
        });

        it("throws if ray is undefined", function () {
          expect(function () {
            scene.pickFromRayMostDetailed(undefined);
          }).toThrowDeveloperError();
        });

        it("throws if scene camera is in 2D", function () {
          scene.morphTo2D(0.0);
          expect(function () {
            scene.pickFromRayMostDetailed(undefined);
          }).toThrowDeveloperError();
        });

        it("throws if scene camera is in CV", function () {
          scene.morphToColumbusView(0.0);
          expect(function () {
            scene.pickFromRayMostDetailed(undefined);
          }).toThrowDeveloperError();
        });
      });

      describe("drillPickFromRayMostDetailed", function () {
        it("drill picks a primitive", async function () {
          if (webglStub) {
            return;
          }
          const rectangle = createSmallRectangle(0.0);
          scene.camera.setView({ destination: offscreenRectangle });
          const results = await drillPickFromRayMostDetailed(primitiveRay);
          expect(results.length).toBe(1);

          const primitive = results[0].object.primitive;
          const position = results[0].position;

          expect(primitive).toBe(rectangle);

          if (scene.context.depthTexture) {
            const expectedPosition = Cartesian3.fromRadians(0.0, 0.0);
            expect(position).toEqualEpsilon(
              expectedPosition,
              CesiumMath.EPSILON5,
            );
          } else {
            expect(position).toBeUndefined();
          }
        });

        it("drill picks multiple primitives", async function () {
          if (webglStub) {
            return;
          }
          const rectangle1 = createSmallRectangle(0.0);
          const rectangle2 = createSmallRectangle(1.0);
          scene.camera.setView({ destination: offscreenRectangle });
          const results = await drillPickFromRayMostDetailed(primitiveRay);
          expect(results.length).toBe(2);

          // rectangle2 is picked before rectangle1
          expect(results[0].object.primitive).toBe(rectangle2);
          expect(results[1].object.primitive).toBe(rectangle1);

          if (scene.context.depthTexture) {
            const rectangleCenter1 = Cartesian3.fromRadians(0.0, 0.0, 0.0);
            const rectangleCenter2 = Cartesian3.fromRadians(0.0, 0.0, 1.0);
            expect(results[0].position).toEqualEpsilon(
              rectangleCenter2,
              CesiumMath.EPSILON5,
            );
            expect(results[1].position).toEqualEpsilon(
              rectangleCenter1,
              CesiumMath.EPSILON5,
            );
          } else {
            expect(results[0].position).toBeUndefined();
            expect(results[1].position).toBeUndefined();
          }
        });

        it("does not drill pick when show is false", async function () {
          if (webglStub) {
            return;
          }
          const rectangle1 = createLargeRectangle(0.0);
          const rectangle2 = createLargeRectangle(1.0);
          rectangle2.show = false;
          scene.camera.setView({ destination: offscreenRectangle });
          const results = await drillPickFromRayMostDetailed(primitiveRay);
          expect(results.length).toEqual(1);
          expect(results[0].object.primitive).toEqual(rectangle1);
        });

        it("does not drill pick when alpha is zero", async function () {
          if (webglStub) {
            return;
          }
          const rectangle1 = createLargeRectangle(0.0);
          const rectangle2 = createLargeRectangle(1.0);
          rectangle2.appearance.material.uniforms.color.alpha = 0.0;
          scene.camera.setView({ destination: offscreenRectangle });
          const results = await drillPickFromRayMostDetailed(primitiveRay);
          expect(results.length).toEqual(1);
          expect(results[0].object.primitive).toEqual(rectangle1);
        });

        it("returns empty array if no primitives are picked", async function () {
          if (webglStub) {
            return;
          }
          createLargeRectangle(0.0);
          createLargeRectangle(1.0);
          scene.camera.setView({ destination: offscreenRectangle });
          const results = await drillPickFromRayMostDetailed(offscreenRay);
          expect(results.length).toEqual(0);
        });

        it("can drill pick batched Primitives with show attribute", async function () {
          if (webglStub) {
            return;
          }
          const geometry = new RectangleGeometry({
            rectangle: Rectangle.fromDegrees(-50.0, -50.0, 50.0, 50.0),
            granularity: CesiumMath.toRadians(20.0),
            vertexFormat: EllipsoidSurfaceAppearance.VERTEX_FORMAT,
            height: 0.0,
          });

          const geometryWithHeight = new RectangleGeometry({
            rectangle: Rectangle.fromDegrees(-50.0, -50.0, 50.0, 50.0),
            granularity: CesiumMath.toRadians(20.0),
            vertexFormat: EllipsoidSurfaceAppearance.VERTEX_FORMAT,
            height: 1.0,
          });

          const instance1 = new GeometryInstance({
            id: 1,
            geometry: geometry,
            attributes: {
              show: new ShowGeometryInstanceAttribute(true),
            },
          });

          const instance2 = new GeometryInstance({
            id: 2,
            geometry: geometry,
            attributes: {
              show: new ShowGeometryInstanceAttribute(false),
            },
          });

          const instance3 = new GeometryInstance({
            id: 3,
            geometry: geometryWithHeight,
            attributes: {
              show: new ShowGeometryInstanceAttribute(true),
            },
          });

          const primitive = primitives.add(
            new Primitive({
              geometryInstances: [instance1, instance2, instance3],
              asynchronous: false,
              appearance: new EllipsoidSurfaceAppearance(),
            }),
          );

          scene.camera.setView({ destination: offscreenRectangle });
          const results = await drillPickFromRayMostDetailed(primitiveRay);
          expect(results.length).toEqual(2);
          expect(results[0].object.primitive).toEqual(primitive);
          expect(results[0].object.id).toEqual(3);
          expect(results[1].object.primitive).toEqual(primitive);
          expect(results[1].object.id).toEqual(1);
        });

        it("can drill pick without ID", async function () {
          if (webglStub) {
            return;
          }
          const geometry = new RectangleGeometry({
            rectangle: Rectangle.fromDegrees(-50.0, -50.0, 50.0, 50.0),
            granularity: CesiumMath.toRadians(20.0),
            vertexFormat: EllipsoidSurfaceAppearance.VERTEX_FORMAT,
          });

          const instance1 = new GeometryInstance({
            geometry: geometry,
            attributes: {
              show: new ShowGeometryInstanceAttribute(true),
            },
          });

          const instance2 = new GeometryInstance({
            geometry: geometry,
            attributes: {
              show: new ShowGeometryInstanceAttribute(true),
            },
          });

          const primitive = primitives.add(
            new Primitive({
              geometryInstances: [instance1, instance2],
              asynchronous: false,
              appearance: new EllipsoidSurfaceAppearance(),
            }),
          );

          scene.camera.setView({ destination: offscreenRectangle });
          const results = await drillPickFromRayMostDetailed(primitiveRay);
          expect(results.length).toEqual(1);
          expect(results[0].object.primitive).toEqual(primitive);
        });

        it("can drill pick batched Primitives without show attribute", async function () {
          if (webglStub) {
            return;
          }
          const geometry = new RectangleGeometry({
            rectangle: Rectangle.fromDegrees(-50.0, -50.0, 50.0, 50.0),
            granularity: CesiumMath.toRadians(20.0),
            vertexFormat: EllipsoidSurfaceAppearance.VERTEX_FORMAT,
            height: 0.0,
          });

          const geometryWithHeight = new RectangleGeometry({
            rectangle: Rectangle.fromDegrees(-50.0, -50.0, 50.0, 50.0),
            granularity: CesiumMath.toRadians(20.0),
            vertexFormat: EllipsoidSurfaceAppearance.VERTEX_FORMAT,
            height: 1.0,
          });

          const instance1 = new GeometryInstance({
            id: 1,
            geometry: geometry,
          });

          const instance2 = new GeometryInstance({
            id: 2,
            geometry: geometry,
          });

          const instance3 = new GeometryInstance({
            id: 3,
            geometry: geometryWithHeight,
          });

          const primitive = primitives.add(
            new Primitive({
              geometryInstances: [instance1, instance2, instance3],
              asynchronous: false,
              appearance: new EllipsoidSurfaceAppearance(),
            }),
          );

          scene.camera.setView({ destination: offscreenRectangle });
          const results = await drillPickFromRayMostDetailed(primitiveRay);
          expect(results.length).toEqual(1);
          expect(results[0].object.primitive).toEqual(primitive);
          expect(results[0].object.id).toEqual(3);
        });

        it("stops drill picking when the limit is reached.", async function () {
          if (webglStub) {
            return;
          }
          createLargeRectangle(0.0);
          const rectangle2 = createLargeRectangle(1.0);
          const rectangle3 = createLargeRectangle(2.0);
          const rectangle4 = createLargeRectangle(3.0);

          scene.camera.setView({ destination: offscreenRectangle });
          const results = await drillPickFromRayMostDetailed(primitiveRay, 3);
          expect(results.length).toEqual(3);
          expect(results[0].object.primitive).toEqual(rectangle4);
          expect(results[1].object.primitive).toEqual(rectangle3);
          expect(results[2].object.primitive).toEqual(rectangle2);
        });

        it("excludes objects", async function () {
          if (webglStub) {
            return;
          }
          createLargeRectangle(0.0);
          const rectangle2 = createLargeRectangle(1.0);
          const rectangle3 = createLargeRectangle(2.0);
          const rectangle4 = createLargeRectangle(3.0);
          const rectangle5 = createLargeRectangle(4.0);
          scene.camera.setView({ destination: offscreenRectangle });
          const results = await drillPickFromRayMostDetailed(primitiveRay, 2, [
            rectangle5,
            rectangle3,
          ]);
          expect(results.length).toBe(2);
          expect(results[0].object.primitive).toBe(rectangle4);
          expect(results[1].object.primitive).toBe(rectangle2);
        });

        it("changes width", async function () {
          if (webglStub) {
            return;
          }
          await createTileset(pointCloudTilesetUrl);
          const result1 = await drillPickFromRayMostDetailed(
            primitiveRay,
            1,
            [],
            0.1,
          );
          expect(result1.length).toBe(0);
          const result2 = await drillPickFromRayMostDetailed(
            primitiveRay,
            1,
            [],
            1.0,
          );
          expect(result2.length).toBe(1);
        });

        it("throws if ray is undefined", function () {
          expect(function () {
            scene.drillPickFromRayMostDetailed(undefined);
          }).toThrowDeveloperError();
        });

        it("throws if scene camera is in 2D", function () {
          scene.morphTo2D(0.0);
          expect(function () {
            scene.drillPickFromRayMostDetailed(primitiveRay);
          }).toThrowDeveloperError();
        });

        it("throws if scene camera is in CV", function () {
          scene.morphToColumbusView(0.0);
          expect(function () {
            scene.drillPickFromRayMostDetailed(primitiveRay);
          }).toThrowDeveloperError();
        });
      });

      describe("sampleHeightMostDetailed", function () {
        it("samples height from tileset", async function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          const cartographics = [new Cartographic(0.0, 0.0)];
          await createTileset(batchedTilesetUrl);
          const updatedCartographics =
            await sampleHeightMostDetailed(cartographics);
          const height = updatedCartographics[0].height;
          expect(height).toBeGreaterThan(0.0);
          expect(height).toBeLessThan(20.0); // Rough height of tile
        });

        it("samples height from the globe", async function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          const cartographics = [
            new Cartographic(0.0, 0.0),
            new Cartographic(0.0001, 0.0001),
            new Cartographic(0.0002, 0.0002),
          ];
          const clonedCartographics = [
            new Cartographic(0.0, 0.0),
            new Cartographic(0.0001, 0.0001),
            new Cartographic(0.0002, 0.0002),
          ];
          await createGlobe();
          const updatedCartographics =
            await sampleHeightMostDetailed(cartographics);
          expect(updatedCartographics).toBe(cartographics);
          expect(updatedCartographics.length).toBe(3);
          let previousHeight;
          for (let i = 0; i < 3; ++i) {
            const longitude = updatedCartographics[i].longitude;
            const latitude = updatedCartographics[i].latitude;
            const height = updatedCartographics[i].height;
            expect(longitude).toBe(clonedCartographics[i].longitude);
            expect(latitude).toBe(clonedCartographics[i].latitude);
            expect(height).toBeDefined();
            expect(height).not.toBe(previousHeight);
            previousHeight = height;
          }
        });

        it("does not sample offscreen globe tiles", async function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          const cartographics = [new Cartographic(0.0, 0.0)];
          scene.camera.setView({ destination: offscreenRectangle });
          await createGlobe();
          const updatedCartographics =
            await sampleHeightMostDetailed(cartographics);
          expect(updatedCartographics[0].height).toBeUndefined();
        });

        it("samples height from multiple primitives", async function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          createRectangle(0.0, smallRectangle);
          createRectangle(0.0, offscreenRectangle);

          const cartographics = [
            Rectangle.center(smallRectangle),
            Rectangle.center(offscreenRectangle),
            new Cartographic(-2.0, -2.0),
          ];
          scene.camera.setView({ destination: offscreenRectangle });
          const updatedCartographics =
            await sampleHeightMostDetailed(cartographics);
          expect(updatedCartographics[0].height).toBeDefined();
          expect(updatedCartographics[1].height).toBeDefined();
          expect(updatedCartographics[2].height).toBeUndefined(); // No primitive occupies this space
        });

        it("samples multiple heights from primitive", async function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          createSmallRectangle(0.0);
          const cartographics = [
            new Cartographic(0.0, 0.0),
            new Cartographic(-0.000001, -0.000001),
            new Cartographic(0.0000005, 0.0000005),
          ];
          scene.camera.setView({ destination: offscreenRectangle });
          const updatedCartographics =
            await sampleHeightMostDetailed(cartographics);
          let previousHeight;
          for (let i = 0; i < 3; ++i) {
            const height = updatedCartographics[i].height;
            expect(height).toEqualEpsilon(0.0, CesiumMath.EPSILON3);
            expect(height).not.toBe(previousHeight);
            previousHeight = height;
          }
        });

        it("samples height from the top primitive", async function () {
          if (!scene.sampleHeightSupported) {
            return;
          }
          createSmallRectangle(0.0);
          createSmallRectangle(1.0);
          const cartographics = [new Cartographic(0.0, 0.0)];
          scene.camera.setView({ destination: offscreenRectangle });
          const updatedCartographics =
            await sampleHeightMostDetailed(cartographics);
          expect(updatedCartographics[0].height).toEqualEpsilon(
            1.0,
            CesiumMath.EPSILON3,
          );
        });

        it("excludes objects", async function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          const rectangle1 = createRectangle(0.0, smallRectangle);
          createRectangle(0.0, offscreenRectangle);
          const rectangle3 = createRectangle(1.0, offscreenRectangle);

          const cartographics = [
            Rectangle.center(smallRectangle),
            Rectangle.center(offscreenRectangle),
            new Cartographic(-2.0, -2.0),
          ];
          scene.camera.setView({ destination: offscreenRectangle });
          const updatedCartographics = await sampleHeightMostDetailed(
            cartographics,
            [rectangle1, rectangle3],
          );
          expect(updatedCartographics[0].height).toBeUndefined(); // This rectangle was excluded
          expect(updatedCartographics[1].height).toEqualEpsilon(
            0.0,
            CesiumMath.EPSILON2,
          );
          expect(updatedCartographics[2].height).toBeUndefined(); // No primitive occupies this space
        });

        it("excludes primitive that doesn't write depth", async function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          const rectangle = createSmallRectangle(0.0);

          const height = 100.0;
          const cartographics = [new Cartographic(0.0, 0.0, height)];
          const collection = scene.primitives.add(
            new PointPrimitiveCollection(),
          );
          const point = collection.add({
            position: Cartographic.toCartesian(cartographics[0]),
          });

          scene.camera.setView({ destination: offscreenRectangle });
          let updatedCartographics =
            await sampleHeightMostDetailed(cartographics);
          expect(updatedCartographics[0].height).toEqualEpsilon(
            height,
            CesiumMath.EPSILON3,
          );
          point.disableDepthTestDistance = Number.POSITIVE_INFINITY;
          updatedCartographics = await sampleHeightMostDetailed(cartographics);
          expect(updatedCartographics[0].height).toEqualEpsilon(
            0.0,
            CesiumMath.EPSILON3,
          );
          rectangle.show = false;
          updatedCartographics = await sampleHeightMostDetailed(cartographics);
          expect(updatedCartographics[0].height).toBeUndefined();
        });

        it("changes width", async function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          const cartographics1 = [new Cartographic(0.0, 0.0)];
          const cartographics2 = [new Cartographic(0.0, 0.0)];
          await createTileset(pointCloudTilesetUrl);
          const updatedCartographics1 = await sampleHeightMostDetailed(
            cartographics1,
            [],
            0.1,
          );
          expect(updatedCartographics1[0].height).toBeUndefined();
          const updatedCartographics2 = await sampleHeightMostDetailed(
            cartographics2,
            [],
            1.0,
          );
          expect(updatedCartographics2[0].height).toBeDefined();
        });

        it("handles empty array", async function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          const cartographics = [];
          const updatedCartographics =
            await sampleHeightMostDetailed(cartographics);
          expect(updatedCartographics.length).toBe(0);
        });

        it("throws if positions is undefined", function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          expect(function () {
            scene.sampleHeightMostDetailed(undefined);
          }).toThrowDeveloperError();
        });

        it("throws if scene camera is in 2D", function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          scene.morphTo2D(0.0);
          const cartographics = [new Cartographic(0.0, 0.0)];
          expect(function () {
            scene.sampleHeightMostDetailed(cartographics);
          }).toThrowDeveloperError();
        });

        it("throws if scene camera is in CV", function () {
          if (!scene.sampleHeightSupported) {
            return;
          }

          scene.morphToColumbusView(0.0);
          const cartographics = [new Cartographic(0.0, 0.0)];
          expect(function () {
            scene.sampleHeightMostDetailed(cartographics);
          }).toThrowDeveloperError();
        });

        it("throws if sampleHeight is not supported", function () {
          if (!scene.sampleHeightSupported || scene.context.webgl2) {
            return;
          }
          // Disable extension
          const depthTexture = scene.context._depthTexture;
          scene.context._depthTexture = false;

          const cartographics = [new Cartographic(0.0, 0.0)];
          expect(function () {
            scene.sampleHeightMostDetailed(cartographics);
          }).toThrowDeveloperError();

          // Re-enable extension
          scene.context._depthTexture = depthTexture;
        });
      });

      describe("clampToHeightMostDetailed", function () {
        it("clamps to tileset", async function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          const cartesians = [Cartesian3.fromRadians(0.0, 0.0, 100000.0)];
          await createTileset(batchedTilesetUrl);
          const updatedCartesians = await clampToHeightMostDetailed(cartesians);
          const minimumHeight = Cartesian3.fromRadians(0.0, 0.0).x;
          const maximumHeight = minimumHeight + 20.0; // Rough height of tile
          const position = updatedCartesians[0];
          expect(position.x).toBeGreaterThan(minimumHeight);
          expect(position.x).toBeLessThan(maximumHeight);
          expect(position.y).toEqualEpsilon(0.0, CesiumMath.EPSILON5);
          expect(position.z).toEqualEpsilon(0.0, CesiumMath.EPSILON5);
        });

        it("clamps to the globe", async function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          const cartesians = [
            Cartesian3.fromRadians(0.0, 0.0, 100000.0),
            Cartesian3.fromRadians(0.0001, 0.0001, 100000.0),
            Cartesian3.fromRadians(0.0002, 0.0002, 100000.0),
          ];
          const clonedCartesians = [
            Cartesian3.fromRadians(0.0, 0.0, 100000.0),
            Cartesian3.fromRadians(0.0001, 0.0001, 100000.0),
            Cartesian3.fromRadians(0.0002, 0.0002, 100000.0),
          ];
          await createGlobe();
          const updatedCartesians = await clampToHeightMostDetailed(cartesians);
          expect(updatedCartesians).toBe(cartesians);
          expect(updatedCartesians.length).toBe(3);
          let previousCartesian;
          for (let i = 0; i < 3; ++i) {
            expect(updatedCartesians[i]).not.toEqual(clonedCartesians[i]);
            expect(updatedCartesians[i]).not.toEqual(previousCartesian);
            previousCartesian = updatedCartesians[i];
          }
        });

        it("does not clamp to offscreen globe tiles", async function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          const cartesians = [Cartesian3.fromRadians(0.0, 0.0, 100000.0)];
          scene.camera.setView({ destination: offscreenRectangle });
          await createGlobe();
          const updatedCartesians = await clampToHeightMostDetailed(cartesians);
          expect(updatedCartesians[0]).toBeUndefined();
        });

        it("clamps to multiple primitives", async function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          createRectangle(0.0, smallRectangle);
          createRectangle(0.0, offscreenRectangle);

          const cartesians = [
            Cartographic.toCartesian(Rectangle.center(smallRectangle)),
            Cartographic.toCartesian(Rectangle.center(offscreenRectangle)),
            Cartesian3.fromRadians(-2.0, -2.0),
          ];
          scene.camera.setView({ destination: offscreenRectangle });
          const updatedCartesians = await clampToHeightMostDetailed(cartesians);
          expect(updatedCartesians[0]).toBeDefined();
          expect(updatedCartesians[1]).toBeDefined();
          expect(updatedCartesians[2]).toBeUndefined(); // No primitive occupies this space
        });

        it("clamps to primitive", async function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          createSmallRectangle(0.0);
          const cartesians = [
            Cartesian3.fromRadians(0.0, 0.0, 100000.0),
            Cartesian3.fromRadians(-0.000001, -0.000001, 100000.0),
            Cartesian3.fromRadians(0.0000005, 0.0000005, 100000.0),
          ];
          const expectedCartesians = [
            Cartesian3.fromRadians(0.0, 0.0, 0.0),
            Cartesian3.fromRadians(-0.000001, -0.000001, 0.0),
            Cartesian3.fromRadians(0.0000005, 0.0000005, 0.0),
          ];
          scene.camera.setView({ destination: offscreenRectangle });
          const updatedCartesians = await clampToHeightMostDetailed(cartesians);
          let previousCartesian;
          for (let i = 0; i < 3; ++i) {
            expect(updatedCartesians[i]).toEqualEpsilon(
              expectedCartesians[i],
              CesiumMath.EPSILON5,
            );
            expect(updatedCartesians[i]).not.toEqual(previousCartesian);
            previousCartesian = updatedCartesians[i];
          }
        });

        it("clamps to top primitive", async function () {
          if (!scene.clampToHeightSupported) {
            return;
          }
          createSmallRectangle(0.0);
          createSmallRectangle(1.0);
          const cartesians = [Cartesian3.fromRadians(0.0, 0.0)];
          scene.camera.setView({ destination: offscreenRectangle });
          const updatedCartesians = await clampToHeightMostDetailed(cartesians);
          const expectedCartesian = Cartesian3.fromRadians(0.0, 0.0, 1.0);
          expect(updatedCartesians[0]).toEqualEpsilon(
            expectedCartesian,
            CesiumMath.EPSILON5,
          );
        });

        it("excludes objects", async function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          const rectangle1 = createRectangle(0.0, smallRectangle);
          createRectangle(0.0, offscreenRectangle);
          const rectangle3 = createRectangle(1.0, offscreenRectangle);

          const cartesians = [
            Cartographic.toCartesian(Rectangle.center(smallRectangle)),
            Cartographic.toCartesian(Rectangle.center(offscreenRectangle)),
            Cartesian3.fromRadians(-2.0, -2.0),
          ];
          scene.camera.setView({ destination: offscreenRectangle });
          const updatedCartesians = await clampToHeightMostDetailed(
            cartesians,
            [rectangle1, rectangle3],
          );
          const expectedCartesian = Cartographic.toCartesian(
            Rectangle.center(offscreenRectangle),
          );
          expect(updatedCartesians[0]).toBeUndefined(); // This rectangle was excluded
          expect(updatedCartesians[1]).toEqualEpsilon(
            expectedCartesian,
            CesiumMath.EPSILON2,
          );
          expect(updatedCartesians[2]).toBeUndefined(); // No primitive occupies this space
        });

        it("excludes primitive that doesn't write depth", async function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          const rectangle = createSmallRectangle(0.0);

          const height = 100.0;
          const cartesian = Cartesian3.fromRadians(0.0, 0.0, height);
          const cartesians1 = [Cartesian3.clone(cartesian)];
          const cartesians2 = [Cartesian3.clone(cartesian)];
          const cartesians3 = [Cartesian3.clone(cartesian)];
          const collection = scene.primitives.add(
            new PointPrimitiveCollection(),
          );
          const point = collection.add({
            position: cartesian,
          });

          scene.camera.setView({ destination: offscreenRectangle });
          let updatedCartesians = await clampToHeightMostDetailed(cartesians1);
          expect(updatedCartesians[0]).toEqualEpsilon(
            cartesian,
            CesiumMath.EPSILON3,
          );
          point.disableDepthTestDistance = Number.POSITIVE_INFINITY;
          updatedCartesians = await clampToHeightMostDetailed(cartesians2);
          expect(updatedCartesians[0]).toEqualEpsilon(
            cartesian,
            CesiumMath.EPSILON3,
          );
          rectangle.show = false;
          updatedCartesians = await clampToHeightMostDetailed(cartesians3);
          expect(updatedCartesians[0]).toBeUndefined();
        });

        it("changes width", async function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          const cartesian = Cartesian3.fromRadians(0.0, 0.0, 100.0);
          const cartesians1 = [Cartesian3.clone(cartesian)];
          const cartesians2 = [Cartesian3.clone(cartesian)];
          await createTileset(pointCloudTilesetUrl);
          const clampedCartesians1 = await clampToHeightMostDetailed(
            cartesians1,
            [],
            0.1,
          );
          expect(clampedCartesians1[0]).toBeUndefined();
          const clampedCartesians2 = await clampToHeightMostDetailed(
            cartesians2,
            [],
            1.0,
          );
          expect(clampedCartesians2[0]).toBeDefined();
        });

        it("handles empty array", async function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          const cartesians = [];
          const updatedCartesians = await clampToHeightMostDetailed(cartesians);
          expect(updatedCartesians.length).toBe(0);
        });

        it("throws if cartesians is undefined", function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          expect(function () {
            scene.clampToHeightMostDetailed(undefined);
          }).toThrowDeveloperError();
        });

        it("throws if scene camera is in 2D", function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          scene.morphTo2D(0.0);
          const cartesians = [Cartesian3.fromRadians(0.0, 0.0)];
          expect(function () {
            scene.clampToHeightMostDetailed(cartesians);
          }).toThrowDeveloperError();
        });

        it("throws if scene camera is in CV", function () {
          if (!scene.clampToHeightSupported) {
            return;
          }

          scene.morphToColumbusView(0.0);
          const cartesians = [Cartesian3.fromRadians(0.0, 0.0)];
          expect(function () {
            scene.clampToHeightMostDetailed(cartesians);
          }).toThrowDeveloperError();
        });

        it("throws if clampToHeight is not supported", function () {
          if (!scene.clampToHeightSupported || scene.context.webgl2) {
            return;
          }
          // Disable extension
          const depthTexture = scene.context._depthTexture;
          scene.context._depthTexture = false;

          const cartesians = [Cartesian3.fromRadians(0.0, 0.0)];
          expect(function () {
            scene.clampToHeightMostDetailed(cartesians);
          }).toThrowDeveloperError();

          // Re-enable extension
          scene.context._depthTexture = depthTexture;
        });
      });

      it("calls multiple picking functions within the same frame", async function () {
        if (!scene.clampToHeightSupported || !scene.pickPositionSupported) {
          return;
        }

        createSmallRectangle(0.0);
        const offscreenRectanglePrimitive = createRectangle(
          0.0,
          offscreenRectangle,
        );
        offscreenRectanglePrimitive.appearance.material.uniforms.color =
          new Color(1.0, 0.0, 0.0, 1.0);

        scene.camera.setView({ destination: offscreenRectangle });

        // Call render. Lays down depth for the pickPosition call
        scene.renderForSpecs();

        const cartographic = Cartographic.fromRadians(0.0, 0.0, 100000.0);
        const cartesian = Cartographic.toCartesian(cartographic);
        const cartesians = [Cartesian3.clone(cartesian)];
        const cartographics = [cartographic];

        // Call clampToHeight
        expect(scene).toClampToHeightAndCall(function (cartesian) {
          const expectedCartesian = Cartesian3.fromRadians(0.0, 0.0);
          expect(cartesian).toEqualEpsilon(
            expectedCartesian,
            CesiumMath.EPSILON5,
          );
        }, cartesian);

        // Call pickPosition
        expect(scene).toPickPositionAndCall(function (cartesian) {
          const expectedCartesian = Cartographic.toCartesian(
            Rectangle.center(offscreenRectangle),
          );
          expect(cartesian).toEqualEpsilon(
            expectedCartesian,
            CesiumMath.EPSILON5,
          );
        });

        // Call clampToHeight again
        expect(scene).toClampToHeightAndCall(function (cartesian) {
          const expectedCartesian = Cartesian3.fromRadians(0.0, 0.0);
          expect(cartesian).toEqualEpsilon(
            expectedCartesian,
            CesiumMath.EPSILON5,
          );
        }, cartesian);

        // Call pick
        expect(scene).toPickPrimitive(offscreenRectanglePrimitive);

        // Call clampToHeight again
        expect(scene).toClampToHeightAndCall(function (cartesian) {
          const expectedCartesian = Cartesian3.fromRadians(0.0, 0.0);
          expect(cartesian).toEqualEpsilon(
            expectedCartesian,
            CesiumMath.EPSILON5,
          );
        }, cartesian);

        // Call pickPosition on translucent primitive and returns undefined
        offscreenRectanglePrimitive.appearance.material.uniforms.color =
          new Color(1.0, 0.0, 0.0, 0.5);
        scene.renderForSpecs();
        expect(scene).toPickPositionAndCall(function (cartesian) {
          expect(cartesian).toBeUndefined();
        });

        // Call clampToHeight again
        expect(scene).toClampToHeightAndCall(function (cartesian) {
          const expectedCartesian = Cartesian3.fromRadians(0.0, 0.0);
          expect(cartesian).toEqualEpsilon(
            expectedCartesian,
            CesiumMath.EPSILON5,
          );
        }, cartesian);

        // Call pickPosition on translucent primitive with pickTranslucentDepth
        scene.pickTranslucentDepth = true;
        scene.renderForSpecs();
        expect(scene).toPickPositionAndCall(function (cartesian) {
          const expectedCartesian = Cartographic.toCartesian(
            Rectangle.center(offscreenRectangle),
          );
          expect(cartesian).toEqualEpsilon(
            expectedCartesian,
            CesiumMath.EPSILON5,
          );
        });

        // Mix async and sync requests
        const results = [];
        let completed = 0;
        scene
          .clampToHeightMostDetailed(cartesians)
          .then(function (updatedCartesians) {
            results.push(updatedCartesians);
            completed++;
          });
        scene
          .sampleHeightMostDetailed(cartographics)
          .then(function (updatedCartographics) {
            results.push(updatedCartographics);
            completed++;
          });

        // Call clampToHeight again
        expect(scene).toClampToHeightAndCall(function (cartesian) {
          const expectedCartesian = Cartesian3.fromRadians(0.0, 0.0);
          expect(cartesian).toEqualEpsilon(
            expectedCartesian,
            CesiumMath.EPSILON5,
          );
        }, cartesian);

        return pollToPromise(function () {
          // Scene requires manual updates in the tests to move along the promise
          scene.renderForSpecs();
          return completed === 2;
        }).then(function () {
          expect(results[0][0]).toBeDefined();
          expect(results[1][0].height).toBeDefined();
        });
      });
    }
  },
  "WebGL",
);
