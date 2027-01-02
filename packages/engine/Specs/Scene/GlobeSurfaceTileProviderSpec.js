import {
  Cartesian3,
  Cartesian4,
  Color,
  Ellipsoid,
  GeographicProjection,
  HeadingPitchRoll,
  Rectangle,
  WebMercatorProjection,
  defined,
} from "@cesium/core";
import {
  BufferPolygon,
  BufferPolygonCollection,
  BufferPolygonMaterial,
  BufferPolyline,
  BufferPolylineCollection,
  CesiumTerrainProvider,
  Credit,
  CreditDisplay,
  EllipsoidTerrainProvider,
  ContextLimits,
  RenderState,
  BlendingState,
  ClippingPlane,
  ClippingPlaneCollection,
  ClippingPolygon,
  ClippingPolygonCollection,
  Fog,
  Globe,
  GlobeSurfaceShaderSet,
  GlobeSurfaceTileProvider,
  HeightReference,
  ImageryLayer,
  ImageryLayerCollection,
  Model,
  QuadtreeTile,
  QuadtreeTileProvider,
  SceneMode,
  SingleTileImageryProvider,
  SplitDirection,
  VectorProvider,
  WebMapServiceImageryProvider,
} from "../../index.js";
import createScene from "../../../../Specs/createScene.js";
import pollToPromise from "../../../../Specs/pollToPromise.js";

describe(
  "Scene/GlobeSurfaceTileProvider",
  function () {
    let scene;

    function forEachRenderedTile(
      quadtreePrimitive,
      minimumTiles,
      maximumTiles,
      callback,
    ) {
      let tileCount = 0;
      quadtreePrimitive.forEachRenderedTile(function (tile) {
        ++tileCount;
        callback(tile);
      });

      if (defined(minimumTiles)) {
        expect(tileCount).not.toBeLessThan(minimumTiles);
      }

      if (defined(maximumTiles)) {
        expect(tileCount).not.toBeGreaterThan(maximumTiles);
      }
    }

    /**
     * Repeatedly calls update until the load queue is empty.  You must wrap any code to follow
     * this in a "runs" function.
     */
    function updateUntilDone(globe) {
      // update until the load queue is empty.
      return pollToPromise(function () {
        scene.renderForSpecs();
        return (
          globe._surface._tileLoadQueueHigh.length === 0 &&
          globe._surface._tileLoadQueueMedium.length === 0 &&
          globe._surface._tileLoadQueueLow.length === 0 &&
          globe._surface._debug.tilesWaitingForChildren === 0
        );
      });
    }

    const cameraDestination = new Rectangle(0.0001, 0.0001, 0.003, 0.003);
    function switchViewMode(mode, projection) {
      scene.mode = mode;
      scene.frameState.mapProjection = projection;
      scene.camera.update(scene.mode);
      scene.camera.setView({
        destination: cameraDestination,
      });
    }

    beforeAll(function () {
      scene = createScene();
      scene.frameState.scene3DOnly = false;
    });

    afterAll(function () {
      scene.destroyForSpecs();
    });

    beforeEach(function () {
      scene.globe = new Globe();
    });

    afterEach(function () {
      scene.imageryLayers.removeAll();
      scene.primitives.removeAll();
    });

    it("conforms to QuadtreeTileProvider interface", function () {
      expect(GlobeSurfaceTileProvider).toConformToInterface(
        QuadtreeTileProvider,
      );
    });

    describe(
      "construction",
      function () {
        it("throws if a terrainProvider is not provided", function () {
          function constructWithoutTerrainProvider() {
            return new GlobeSurfaceTileProvider({
              imageryLayers: new ImageryLayerCollection(),
              surfaceShaderSet: new GlobeSurfaceShaderSet(),
            });
          }
          expect(constructWithoutTerrainProvider).toThrowDeveloperError();
        });

        it("throws if a imageryLayers is not provided", function () {
          function constructWithoutImageryLayerCollection() {
            return new GlobeSurfaceTileProvider({
              terrainProvider: new EllipsoidTerrainProvider(),
              surfaceShaderSet: new GlobeSurfaceShaderSet(),
            });
          }
          expect(
            constructWithoutImageryLayerCollection,
          ).toThrowDeveloperError();
        });

        it("throws if a surfaceShaderSet is not provided", function () {
          function constructWithoutImageryLayerCollection() {
            return new GlobeSurfaceTileProvider({
              terrainProvider: new EllipsoidTerrainProvider(),
              imageryLayers: new ImageryLayerCollection(),
            });
          }
          expect(
            constructWithoutImageryLayerCollection,
          ).toThrowDeveloperError();
        });
      },
      "WebGL",
    );

    describe(
      "layer updating",
      function () {
        it("removing a layer removes it from all tiles", async function () {
          const provider = await SingleTileImageryProvider.fromUrl(
            "Data/Images/Red16x16.png",
          );
          const layer = scene.imageryLayers.addImageryProvider(provider);

          await updateUntilDone(scene.globe);
          // All tiles should have one or more associated images.
          forEachRenderedTile(
            scene.globe._surface,
            1,
            undefined,
            function (tile) {
              expect(tile.data.imagery.length).toBeGreaterThan(0);
              for (let i = 0; i < tile.data.imagery.length; ++i) {
                const imagery =
                  tile.data.imagery[i].readyImagery ??
                  tile.data.imagery[i].loadingImagery;
                expect(imagery.imageryLayer).toEqual(layer);
              }
            },
          );

          scene.imageryLayers.remove(layer);

          // All associated images should be gone.
          forEachRenderedTile(
            scene.globe._surface,
            1,
            undefined,
            function (tile) {
              expect(tile.data.imagery.length).toEqual(0);
            },
          );
        });

        it("removing a layer as it becomes ready removes it from all tiles", async function () {
          await updateUntilDone(scene.globe);

          let resolveProvider;
          const layer = ImageryLayer.fromProviderAsync(
            new Promise((resolve) => {
              resolveProvider = resolve;
            }),
          );
          scene.imageryLayers.add(layer);
          const layer2 = scene.imageryLayers.addImageryProvider(
            await SingleTileImageryProvider.fromUrl("Data/Images/Green4x4.png"),
          );

          // Becoming ready adds TileImagery instances for the layer after those of layer2,
          // so on each tile they are not next to the layer's placeholder.
          const removed = new Promise((resolve) => {
            layer.readyEvent.addEventListener(() => {
              scene.imageryLayers.remove(layer);
              resolve();
            });
          });
          resolveProvider(
            await SingleTileImageryProvider.fromUrl("Data/Images/Red16x16.png"),
          );
          await removed;

          let tileCount = 0;
          scene.globe._surface.forEachLoadedTile(function (tile) {
            ++tileCount;
            const imageryLayers = tile.data.imagery.map(
              (tileImagery) =>
                (tileImagery.readyImagery ?? tileImagery.loadingImagery)
                  .imageryLayer,
            );
            expect(imageryLayers.includes(layer)).toBe(false);
            expect(imageryLayers.includes(layer2)).toBe(true);
          });
          expect(tileCount).toBeGreaterThan(0);

          await updateUntilDone(scene.globe);
        });

        it("adding a layer adds it to all tiles after update", async function () {
          const provider = await SingleTileImageryProvider.fromUrl(
            "Data/Images/Red16x16.png",
          );
          scene.imageryLayers.addImageryProvider(provider);

          await updateUntilDone(scene.globe);
          const provider2 = await SingleTileImageryProvider.fromUrl(
            "Data/Images/Green4x4.png",
          );
          // Add another layer
          const layer2 = scene.imageryLayers.addImageryProvider(provider2);

          await updateUntilDone(scene.globe);
          // All tiles should have one or more associated images.
          forEachRenderedTile(
            scene.globe._surface,
            1,
            undefined,
            function (tile) {
              expect(tile.data.imagery.length).toBeGreaterThan(0);
              let hasImageFromLayer2 = false;
              for (let i = 0; i < tile.data.imagery.length; ++i) {
                let imageryTile = tile.data.imagery[i].readyImagery;
                if (!defined(imageryTile)) {
                  imageryTile = tile.data.imagery[i].loadingImagery;
                }
                if (imageryTile.imageryLayer === layer2) {
                  hasImageFromLayer2 = true;
                }
              }
              expect(hasImageFromLayer2).toEqual(true);
            },
          );
        });

        it("moving a layer moves the corresponding TileImagery instances on every tile", async function () {
          const provider1 = await SingleTileImageryProvider.fromUrl(
            "Data/Images/Red16x16.png",
          );
          const layer1 = scene.imageryLayers.addImageryProvider(provider1);
          const provider2 = await SingleTileImageryProvider.fromUrl(
            "Data/Images/Green4x4.png",
          );
          const layer2 = scene.imageryLayers.addImageryProvider(provider2);

          await updateUntilDone(scene.globe);
          forEachRenderedTile(
            scene.globe._surface,
            1,
            undefined,
            function (tile) {
              expect(tile.data.imagery.length).toBeGreaterThan(0);
              let indexOfFirstLayer1 = tile.data.imagery.length;
              let indexOfLastLayer1 = -1;
              let indexOfFirstLayer2 = tile.data.imagery.length;
              for (let i = 0; i < tile.data.imagery.length; ++i) {
                const imagery =
                  tile.data.imagery[i].readyImagery ??
                  tile.data.imagery[i].loadingImagery;
                if (imagery.imageryLayer === layer1) {
                  indexOfFirstLayer1 = Math.min(indexOfFirstLayer1, i);
                  indexOfLastLayer1 = i;
                } else {
                  expect(imagery.imageryLayer).toEqual(layer2);
                  indexOfFirstLayer2 = Math.min(indexOfFirstLayer2, i);
                }
              }
              expect(indexOfFirstLayer1).toBeLessThan(indexOfFirstLayer2);
              expect(indexOfLastLayer1).toBeLessThan(indexOfFirstLayer2);
            },
          );

          scene.imageryLayers.raiseToTop(layer1);

          await updateUntilDone(scene.globe);
          forEachRenderedTile(
            scene.globe._surface,
            1,
            undefined,
            function (tile) {
              expect(tile.data.imagery.length).toBeGreaterThan(0);
              let indexOfFirstLayer2 = tile.data.imagery.length;
              let indexOfLastLayer2 = -1;
              let indexOfFirstLayer1 = tile.data.imagery.length;
              for (let i = 0; i < tile.data.imagery.length; ++i) {
                if (tile.data.imagery[i].readyImagery.imageryLayer === layer2) {
                  indexOfFirstLayer2 = Math.min(indexOfFirstLayer2, i);
                  indexOfLastLayer2 = i;
                } else {
                  expect(
                    tile.data.imagery[i].readyImagery.imageryLayer,
                  ).toEqual(layer1);
                  indexOfFirstLayer1 = Math.min(indexOfFirstLayer1, i);
                }
              }
              expect(indexOfFirstLayer2).toBeLessThan(indexOfFirstLayer1);
              expect(indexOfLastLayer2).toBeLessThan(indexOfFirstLayer1);
            },
          );
        });

        it("adding a layer creates its skeletons only once", async function () {
          const provider1 = await SingleTileImageryProvider.fromUrl(
            "Data/Images/Red16x16.png",
          );
          scene.imageryLayers.addImageryProvider(provider1);

          await updateUntilDone(scene.globe);
          // Add another layer
          const provider2 = await SingleTileImageryProvider.fromUrl(
            "Data/Images/Green4x4.png",
          );
          const layer2 = scene.imageryLayers.addImageryProvider(provider2);

          await updateUntilDone(scene.globe);
          // All tiles should have one or more associated images.
          forEachRenderedTile(
            scene.globe._surface,
            1,
            undefined,
            function (tile) {
              expect(tile.data.imagery.length).toBeGreaterThan(0);
              let tilesFromLayer2 = 0;
              for (let i = 0; i < tile.data.imagery.length; ++i) {
                let imageryTile = tile.data.imagery[i].readyImagery;
                if (!defined(imageryTile)) {
                  imageryTile = tile.data.imagery[i].loadingImagery;
                }
                if (imageryTile.imageryLayer === layer2) {
                  ++tilesFromLayer2;
                }
              }
              expect(tilesFromLayer2).toBe(1);
            },
          );
        });

        it("calling _reload adds a callback per layer per tile", async function () {
          const provider1 = await SingleTileImageryProvider.fromUrl(
            "Data/Images/Red16x16.png",
          );
          const layer1 = scene.imageryLayers.addImageryProvider(provider1);

          const provider2 = await SingleTileImageryProvider.fromUrl(
            "Data/Images/Green4x4.png",
          );
          const layer2 = scene.imageryLayers.addImageryProvider(provider2);

          await updateUntilDone(scene.globe);
          // Verify that each tile has 2 imagery objects and no loaded callbacks
          forEachRenderedTile(
            scene.globe._surface,
            1,
            undefined,
            function (tile) {
              expect(tile.data.imagery.length).toBe(2);
              expect(Object.keys(tile._loadedCallbacks).length).toBe(0);
            },
          );

          // Reload each layer
          layer1._imageryProvider._reload();
          layer2._imageryProvider._reload();

          // These should be ignored
          layer1._imageryProvider._reload();
          layer2._imageryProvider._reload();

          // Verify that each tile has 4 imagery objects (the old imagery and the reloaded imagery for each layer)
          //  and also has 2 callbacks so the old imagery will be removed once loaded.
          forEachRenderedTile(
            scene.globe._surface,
            1,
            undefined,
            function (tile) {
              expect(tile.data.imagery.length).toBe(4);
              expect(Object.keys(tile._loadedCallbacks).length).toBe(2);
            },
          );

          await updateUntilDone(scene.globe);
          // Verify the old imagery was removed and the callbacks are no longer there
          forEachRenderedTile(
            scene.globe._surface,
            1,
            undefined,
            function (tile) {
              expect(tile.data.imagery.length).toBe(2);
              expect(Object.keys(tile._loadedCallbacks).length).toBe(0);
            },
          );
        });
      },
      "WebGL",
    );

    it("renders in 2D geographic", async function () {
      expect(scene).toRender([0, 0, 0, 255]);

      const provider = await SingleTileImageryProvider.fromUrl(
        "Data/Images/Red16x16.png",
      );
      scene.imageryLayers.addImageryProvider(provider);

      switchViewMode(
        SceneMode.SCENE2D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      await updateUntilDone(scene.globe);
      expect(scene).notToRender([0, 0, 0, 255]);
    });

    it("renders in 2D web mercator", async function () {
      expect(scene).toRender([0, 0, 0, 255]);

      const provider = await SingleTileImageryProvider.fromUrl(
        "Data/Images/Red16x16.png",
      );
      scene.imageryLayers.addImageryProvider(provider);

      switchViewMode(
        SceneMode.SCENE2D,
        new WebMercatorProjection(Ellipsoid.WGS84),
      );

      await updateUntilDone(scene.globe);
      expect(scene).notToRender([0, 0, 0, 255]);
    });

    it("renders in Columbus View geographic", async function () {
      expect(scene).toRender([0, 0, 0, 255]);

      const provider = await SingleTileImageryProvider.fromUrl(
        "Data/Images/Red16x16.png",
      );
      scene.imageryLayers.addImageryProvider(provider);

      switchViewMode(
        SceneMode.COLUMBUS_VIEW,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      await updateUntilDone(scene.globe);
      expect(scene).notToRender([0, 0, 0, 255]);
    });

    it("renders in Columbus View web mercator", async function () {
      expect(scene).toRender([0, 0, 0, 255]);

      const provider = await SingleTileImageryProvider.fromUrl(
        "Data/Images/Red16x16.png",
      );
      scene.imageryLayers.addImageryProvider(provider);

      switchViewMode(
        SceneMode.COLUMBUS_VIEW,
        new WebMercatorProjection(Ellipsoid.WGS84),
      );

      await updateUntilDone(scene.globe);
      expect(scene).notToRender([0, 0, 0, 255]);
    });

    it("renders in 3D", async function () {
      expect(scene).toRender([0, 0, 0, 255]);

      const provider = await SingleTileImageryProvider.fromUrl(
        "Data/Images/Red16x16.png",
      );
      scene.imageryLayers.addImageryProvider(provider);

      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      await updateUntilDone(scene.globe);
      expect(scene).notToRender([0, 0, 0, 255]);
    });

    it("renders in 3D (2)", async function () {
      expect(scene).toRender([0, 0, 0, 255]);

      const provider = await SingleTileImageryProvider.fromUrl(
        "Data/Images/Red16x16.png",
      );
      scene.imageryLayers.addImageryProvider(provider);

      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      await updateUntilDone(scene.globe);
      expect(scene).notToRender([0, 0, 0, 255]);
    });

    it("renders imagery layers according to show property", async function () {
      await updateUntilDone(scene.globe);
      let renderedRed;
      expect(scene).toRenderAndCall((rgba) => (renderedRed = rgba[0]));

      const provider = await SingleTileImageryProvider.fromUrl(
        "Data/Images/Red16x16.png",
      );
      const layer = scene.imageryLayers.addImageryProvider(provider);

      await updateUntilDone(scene.globe);
      expect(scene).toRenderAndCall((rgba) =>
        expect(rgba[0]).toBeGreaterThan(renderedRed),
      );

      layer.show = false;

      await updateUntilDone(scene.globe);
      expect(scene).toRenderAndCall((rgba) =>
        expect(rgba[0]).toEqual(renderedRed),
      );
    });

    it("adds imagery credits to the CreditDisplay based on show property", async function () {
      const CreditDisplayElement = CreditDisplay.CreditDisplayElement;
      const imageryCredit = new Credit("imagery credit");

      const provider = await SingleTileImageryProvider.fromUrl(
        "Data/Images/Red16x16.png",
        {
          credit: imageryCredit,
        },
      );
      const layer = scene.imageryLayers.addImageryProvider(provider);

      await updateUntilDone(scene.globe);

      const creditDisplay = scene.frameState.creditDisplay;
      creditDisplay.showLightbox();
      expect(
        creditDisplay._currentFrameCredits.lightboxCredits.values,
      ).toContain(new CreditDisplayElement(imageryCredit));

      layer.show = false;
      await updateUntilDone(scene.globe);
      expect(
        creditDisplay._currentFrameCredits.lightboxCredits.values,
      ).not.toContain(new CreditDisplayElement(imageryCredit));

      creditDisplay.hideLightbox();
    });

    describe("fog", function () {
      it("culls tiles in full fog", async function () {
        expect(scene).toRender([0, 0, 0, 255]);
        const provider = await SingleTileImageryProvider.fromUrl(
          "Data/Images/Red16x16.png",
        );
        scene.imageryLayers.addImageryProvider(provider);
        const oldFog = scene.fog;
        scene.fog = new Fog();
        switchViewMode(
          SceneMode.SCENE3D,
          new GeographicProjection(Ellipsoid.WGS84),
        );
        scene.camera.lookUp(1.2); // Horizon-view

        await updateUntilDone(scene.globe);
        expect(scene).notToRender([0, 0, 0, 255]);

        scene.fog.enabled = true;
        scene.fog.density = 1.0;
        scene.fog.screenSpaceErrorFactor = 0.0;

        expect(scene).toRender([0, 0, 0, 255]);

        scene.fog = oldFog;
      });

      it("culls tiles but does not render fog visuals when renderable is false", async function () {
        expect(scene).toRender([0, 0, 0, 255]);
        const provider = await SingleTileImageryProvider.fromUrl(
          "Data/Images/Red16x16.png",
        );
        scene.imageryLayers.addImageryProvider(provider);
        const oldFog = scene.fog;
        scene.fog = new Fog();
        switchViewMode(
          SceneMode.SCENE3D,
          new GeographicProjection(Ellipsoid.WGS84),
        );
        scene.camera.lookUp(1.2); // Horizon-view

        await updateUntilDone(scene.globe);
        expect(scene).notToRender([0, 0, 0, 255]);

        scene.fog.enabled = true;
        scene.fog.density = 0.001;
        scene.fog.screenSpaceErrorFactor = 0.0;

        let result;
        expect(scene).toRenderAndCall(function (rgba) {
          result = rgba;
          expect(rgba).not.toEqual([0, 0, 0, 255]);
        });

        scene.fog.renderable = false;
        expect(scene).notToRender(result);
        expect(scene).notToRender([0, 0, 0, 255]);

        scene.fog = oldFog;
      });

      it("culls tiles because of increased SSE", async function () {
        expect(scene).toRender([0, 0, 0, 255]);
        const provider = await SingleTileImageryProvider.fromUrl(
          "Data/Images/Red16x16.png",
        );
        scene.imageryLayers.addImageryProvider(provider);
        const oldFog = scene.fog;
        scene.fog = new Fog();
        switchViewMode(
          SceneMode.SCENE3D,
          new GeographicProjection(Ellipsoid.WGS84),
        );
        scene.camera.lookUp(1.2); // Horizon-view

        await updateUntilDone(scene.globe);
        expect(scene).notToRender([0, 0, 0, 255]);

        scene.fog.enabled = true;
        scene.fog.density = 0.001;
        scene.fog.screenSpaceErrorFactor = 0.0;
        let result;
        expect(scene).toRenderAndCall(function (rgba) {
          result = rgba;
          expect(rgba).not.toEqual([0, 0, 0, 255]);
        });

        scene.fog.screenSpaceErrorFactor = 10000.0;

        expect(scene).notToRender(result);

        scene.fog = oldFog;
      });
    });

    it("can change baseColor", function () {
      expect(scene).toRender([0, 0, 0, 255]);
      scene.globe.baseColor = Color.RED;
      scene.fog.enabled = false;
      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      return updateUntilDone(scene.globe).then(function () {
        expect(scene).toRender([255, 0, 0, 255]);
      });
    });

    it("renders in 3D and then Columbus View", async function () {
      const provider = await SingleTileImageryProvider.fromUrl(
        "Data/Images/Red16x16.png",
      );
      scene.imageryLayers.addImageryProvider(provider);
      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      await updateUntilDone(scene.globe);
      expect(scene).notToRender([0, 0, 0, 255]);

      switchViewMode(
        SceneMode.COLUMBUS_VIEW,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      await updateUntilDone(scene.globe);
      expect(scene).notToRender([0, 0, 0, 255]);
    });

    it("renders even if imagery root tiles fail to load", function () {
      expect(scene).toRender([0, 0, 0, 255]);

      const providerWithInvalidRootTiles = new WebMapServiceImageryProvider({
        url: "/invalid",
        layers: "invalid",
      });

      scene.imageryLayers.addImageryProvider(providerWithInvalidRootTiles);
      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      return updateUntilDone(scene.globe).then(function () {
        expect(scene).notToRender([0, 0, 0, 255]);
      });
    });

    it("passes layer adjustment values as uniforms", async function () {
      expect(scene).toRender([0, 0, 0, 255]);

      const provider = await SingleTileImageryProvider.fromUrl(
        "Data/Images/Red16x16.png",
      );
      const layer = scene.imageryLayers.addImageryProvider(provider);

      layer.alpha = 0.123;
      layer.nightAlpha = 0.658;
      layer.dayAlpha = 0.356;
      layer.brightness = 0.456;
      layer.contrast = 0.654;
      layer.gamma = 0.321;
      layer.saturation = 0.123;
      layer.hue = 0.456;
      layer.splitDirection = SplitDirection.LEFT;

      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      await updateUntilDone(scene.globe);
      expect(scene).notToRender([0, 0, 0, 255]);

      let tileCommandCount = 0;
      const commandList = scene.frameState.commandList;

      for (let i = 0; i < commandList.length; ++i) {
        const command = commandList[i];

        const uniforms = command.uniformMap;
        if (!defined(uniforms) || !defined(uniforms.u_dayTextureAlpha)) {
          continue;
        }

        ++tileCommandCount;

        expect(uniforms.u_dayTextureAlpha()).toEqual([0.123]);
        expect(uniforms.u_dayTextureNightAlpha()).toEqual([0.658]);
        expect(uniforms.u_dayTextureDayAlpha()).toEqual([0.356]);
        expect(uniforms.u_dayTextureBrightness()).toEqual([0.456]);
        expect(uniforms.u_dayTextureContrast()).toEqual([0.654]);
        expect(uniforms.u_dayTextureOneOverGamma()).toEqual([1.0 / 0.321]);
        expect(uniforms.u_dayTextureSaturation()).toEqual([0.123]);
        expect(uniforms.u_dayTextureHue()).toEqual([0.456]);
        expect(uniforms.u_dayTextureSplit()).toEqual([SplitDirection.LEFT]);
      }

      expect(tileCommandCount).toBeGreaterThan(0);
    });

    it("renders imagery cutout", async function () {
      expect(scene).toRender([0, 0, 0, 255]);

      const provider = await SingleTileImageryProvider.fromUrl(
        "Data/Images/Red16x16.png",
      );
      const layer = scene.imageryLayers.addImageryProvider(provider);
      layer.cutoutRectangle = cameraDestination;

      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      let baseColor;
      await updateUntilDone(scene.globe);
      expect(scene).toRenderAndCall(function (rgba) {
        baseColor = rgba;
        expect(rgba).not.toEqual([0, 0, 0, 255]);
      });
      layer.cutoutRectangle = undefined;

      await updateUntilDone(scene.globe);
      expect(scene).toRenderAndCall(function (rgba) {
        expect(rgba).not.toEqual(baseColor);
        expect(rgba).not.toEqual([0, 0, 0, 255]);
      });
    });

    it("renders imagery with color-to-alpha", async function () {
      expect(scene).toRender([0, 0, 0, 255]);

      const provider = await SingleTileImageryProvider.fromUrl(
        "Data/Images/Red16x16.png",
      );
      const layer = scene.imageryLayers.addImageryProvider(provider);

      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      let layerColor;
      await updateUntilDone(scene.globe);
      expect(scene).toRenderAndCall(function (rgba) {
        layerColor = rgba;
        // Expect the layer color to be mostly red
        expect(layerColor[0]).toBeGreaterThan(layerColor[1]);
        expect(layerColor[0]).toBeGreaterThan(layerColor[2]);
      });

      layer.colorToAlpha = new Color(1.0, 0.0, 0.0);
      layer.colorToAlphaThreshold = 0.1;

      await updateUntilDone(scene.globe);
      const commandList = scene.frameState.commandList;

      for (let i = 0; i < commandList.length; ++i) {
        const command = commandList[i];

        const uniforms = command.uniformMap;
        if (!defined(uniforms) || !defined(uniforms.u_dayTextureAlpha)) {
          continue;
        }

        expect(uniforms.u_colorsToAlpha()).toEqual([
          new Cartesian4(1.0, 0.0, 0.0, 0.1),
        ]);
      }

      expect(scene).toRenderAndCall(function (rgba) {
        expect(rgba).not.toEqual(layerColor);
      });
    });

    it("skips layer with uniform alpha value of zero", async function () {
      const provider = await SingleTileImageryProvider.fromUrl(
        "Data/Images/Red16x16.png",
      );
      const layer = scene.imageryLayers.addImageryProvider(provider);

      layer.alpha = 0.0;

      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      await updateUntilDone(scene.globe);
      expect(scene).notToRender([0, 0, 0, 255]);

      let tileCommandCount = 0;
      const commandList = scene.frameState.commandList;

      for (let i = 0; i < commandList.length; ++i) {
        const command = commandList[i];

        const uniforms = command.uniformMap;
        if (!defined(uniforms) || !defined(uniforms.u_dayTextureAlpha)) {
          continue;
        }

        ++tileCommandCount;

        expect(uniforms.u_dayTextureAlpha()).toEqual([]);
      }

      expect(tileCommandCount).toBeGreaterThan(0);
    });

    it("can render more imagery layers than the available texture units", async function () {
      const provider = await SingleTileImageryProvider.fromUrl(
        "Data/Images/Red16x16.png",
      );
      for (let i = 0; i < ContextLimits.maximumTextureImageUnits + 1; ++i) {
        scene.imageryLayers.addImageryProvider(provider);
      }

      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      await updateUntilDone(scene.globe);
      expect(scene).notToRender([0, 0, 0, 255]);

      const renderStateWithAlphaBlending = RenderState.fromCache({
        blending: BlendingState.ALPHA_BLEND,
      });

      const drawCommandsPerTile = {};
      const commandList = scene.frameState.commandList;

      for (let i = 0; i < commandList.length; ++i) {
        const command = commandList[i];

        if (command.owner instanceof QuadtreeTile) {
          const tile = command.owner;
          const key = `L${tile.level}X${tile.x}Y${tile.y}`;
          if (!defined(drawCommandsPerTile[key])) {
            drawCommandsPerTile[key] = 0;

            // The first draw command for each tile should use a non-alpha-blending render state.
            expect(command.renderState.blending).not.toEqual(
              renderStateWithAlphaBlending.blending,
            );
          } else {
            // Successive draw commands per tile should alpha blend.
            expect(command.renderState.blending).toEqual(
              renderStateWithAlphaBlending.blending,
            );
            expect(command.uniformMap.u_initialColor().w).toEqual(0.0);
          }

          ++drawCommandsPerTile[key];
        }
      }

      let tileCount = 0;
      for (const tileID in drawCommandsPerTile) {
        if (drawCommandsPerTile.hasOwnProperty(tileID)) {
          ++tileCount;
          expect(drawCommandsPerTile[tileID]).toBeGreaterThanOrEqual(2);
        }
      }

      expect(tileCount).toBeGreaterThanOrEqual(1);
    });

    it("reserves texture units for draped vectors when splitting imagery across passes", async function () {
      const provider = await SingleTileImageryProvider.fromUrl(
        "Data/Images/Red16x16.png",
      );
      for (let i = 0; i < ContextLimits.maximumTextureImageUnits; ++i) {
        scene.imageryLayers.addImageryProvider(provider);
      }

      const positions = Cartesian3.fromDegreesArray([
        0.02, 0.02, 0.15, 0.02, 0.15, 0.15, 0.02, 0.15,
      ]);
      const flatPositions = Cartesian3.packArray(
        positions,
        new Float64Array(12),
      );
      const polylines = new BufferPolylineCollection({
        heightReference: HeightReference.CLAMP_TO_TERRAIN,
      });
      polylines.add({ positions: flatPositions }, new BufferPolyline());
      const polygons = new BufferPolygonCollection({
        heightReference: HeightReference.CLAMP_TO_TERRAIN,
      });
      polygons.add(
        {
          positions: flatPositions,
          triangles: new Uint16Array([0, 1, 2, 0, 2, 3]),
        },
        new BufferPolygon(),
      );
      scene.primitives.add(polylines);
      scene.primitives.add(polygons);

      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      await updateUntilDone(scene.globe);
      expect(scene).notToRender([0, 0, 0, 255]);

      let vectorTileCount = 0;
      const commandsByTile = new Map();
      for (const command of scene.frameState.commandList) {
        if (!(command.owner instanceof QuadtreeTile)) {
          continue;
        }
        const vectorTextureCount = VectorProvider.getTextureCount(
          command.owner.data.vectorData,
        );
        expect(
          command.uniformMap.u_dayTextures().length + vectorTextureCount,
        ).toBeLessThanOrEqual(ContextLimits.maximumTextureImageUnits);
        if (!commandsByTile.has(command.owner)) {
          commandsByTile.set(command.owner, []);
        }
        commandsByTile.get(command.owner).push(command);
      }

      for (const [tile, commands] of commandsByTile) {
        if (VectorProvider.getTextureCount(tile.data.vectorData) === 0) {
          continue;
        }
        vectorTileCount++;
        expect(commands.length).toBeGreaterThan(1);
        commands.forEach((command, i) => {
          const isFinalPass = i === commands.length - 1;
          const defines = command.shaderProgram.fragmentShaderSource.defines;
          expect(defines.includes("HAS_VECTOR_LAYER")).toBe(isFinalPass);
          expect(defined(command.pickId)).toBe(isFinalPass);
        });
      }
      expect(vectorTileCount).toBeGreaterThan(0);
    });

    describe("draped vectors on newly drawn tiles", function () {
      const zoomedInDestination = new Rectangle(0.0015, 0.0015, 0.0018, 0.0018);

      function addDrapedLine(longitudeOffset) {
        const polylines = new BufferPolylineCollection({
          heightReference: HeightReference.CLAMP_TO_TERRAIN,
        });
        polylines.add(
          {
            positions: Cartesian3.packArray(
              Cartesian3.fromDegreesArray([
                longitudeOffset,
                0.0,
                0.2 + longitudeOffset,
                0.2,
              ]),
              new Float64Array(6),
            ),
          },
          new BufferPolyline(),
        );
        return scene.primitives.add(polylines);
      }

      // Renders one frame and expects every terrain tile drawn in it to have its
      // vector data. Returns the tiles that were drawn with draped vectors.
      function renderAndExpectDrapedTiles() {
        scene.renderForSpecs();

        // The last command of a tile is the one that composites vectors.
        const finalCommands = new Map();
        for (const command of scene.frameState.commandList) {
          if (command.owner instanceof QuadtreeTile) {
            finalCommands.set(command.owner, command);
          }
        }

        const drapedTiles = [];
        for (const [tile, command] of finalCommands) {
          const vectorData = tile.data.vectorData;
          expect(vectorData).toBeDefined();
          if (!defined(vectorData)) {
            continue;
          }

          const defines = command.shaderProgram.fragmentShaderSource.defines;
          expect(defines.includes("HAS_VECTOR_LAYER")).toBe(vectorData.show);
          if (vectorData.show) {
            drapedTiles.push(tile);
          }
        }
        return drapedTiles;
      }

      beforeEach(function () {
        addDrapedLine(0.0);
        switchViewMode(
          SceneMode.SCENE3D,
          new GeographicProjection(Ellipsoid.WGS84),
        );
      });

      it("drapes vectors on the first frame a tile is drawn", async function () {
        const surface = scene.globe._surface;
        let drapedTileCount = 0;
        await pollToPromise(function () {
          drapedTileCount += renderAndExpectDrapedTiles().length;
          return (
            surface._tileLoadQueueHigh.length === 0 &&
            surface._tileLoadQueueMedium.length === 0 &&
            surface._tileLoadQueueLow.length === 0 &&
            surface._debug.tilesWaitingForChildren === 0
          );
        });

        // A tile drawn without its vector data fails the expectations in
        // renderAndExpectDrapedTiles. This only checks that some tile was draped.
        expect(drapedTileCount).toBeGreaterThan(0);
      });

      it("drapes vectors on the first frame a tile is drawn again after its vector data was released", async function () {
        // Load the coarse tiles, then zoom in so that they are no longer drawn.
        await updateUntilDone(scene.globe);
        scene.camera.setView({ destination: zoomedInDestination });
        await updateUntilDone(scene.globe);

        const bakedTiles = new Set();
        scene.globe._surface.forEachLoadedTile(function (tile) {
          if (defined(tile.data?.vectorData)) {
            bakedTiles.add(tile);
          }
        });

        // Changing the draped vectors, as a vector tileset does whenever its level of
        // detail changes, releases the vector data of every tile that is not drawn.
        addDrapedLine(0.01);
        scene.renderForSpecs();
        scene.renderForSpecs();

        // Only tiles that had vector data and lost it, not tiles that were never baked.
        const releasedTiles = new Set();
        scene.globe._surface.forEachLoadedTile(function (tile) {
          if (bakedTiles.has(tile) && !defined(tile.data?.vectorData)) {
            releasedTiles.add(tile);
          }
        });

        // Zoom back out to the coarse tiles, which are still loaded.
        scene.camera.setView({ destination: cameraDestination });
        const returningTiles = renderAndExpectDrapedTiles().filter((tile) =>
          releasedTiles.has(tile),
        );
        expect(returningTiles.length).toBeGreaterThan(0);
      });

      it("keeps the vector data of a tile first drawn in the frame the draped vectors changed", async function () {
        // Load the coarse tiles, then zoom in so that they are no longer drawn.
        await updateUntilDone(scene.globe);
        scene.camera.setView({ destination: zoomedInDestination });
        await updateUntilDone(scene.globe);

        // Release the vector data of the coarse tiles.
        addDrapedLine(0.01);
        scene.renderForSpecs();
        scene.renderForSpecs();

        const tilesWithoutVectorData = new Set();
        scene.globe._surface.forEachLoadedTile(function (tile) {
          if (!defined(tile.data?.vectorData)) {
            tilesWithoutVectorData.add(tile);
          }
        });

        // Change the draped vectors again and zoom back out in the same frame, so
        // that the coarse tiles are baked after the change.
        addDrapedLine(0.02);
        scene.camera.setView({ destination: cameraDestination });
        const bakedVectorData = new Map();
        for (const tile of renderAndExpectDrapedTiles()) {
          if (tilesWithoutVectorData.has(tile)) {
            bakedVectorData.set(tile, tile.data.vectorData);
          }
        }
        expect(bakedVectorData.size).toBeGreaterThan(0);

        scene.renderForSpecs();
        for (const [tile, vectorData] of bakedVectorData) {
          expect(tile.data.vectorData).toBe(vectorData);
        }
      });

      it("keeps the vector data of a tile first drawn in the frame a draped collection is replaced", async function () {
        // Load the coarse tiles, then zoom in so that they are no longer drawn.
        await updateUntilDone(scene.globe);
        scene.camera.setView({ destination: zoomedInDestination });
        await updateUntilDone(scene.globe);

        // Release the vector data of the coarse tiles.
        const outgoing = addDrapedLine(0.01);
        scene.renderForSpecs();
        scene.renderForSpecs();

        const tilesWithoutVectorData = new Set();
        scene.globe._surface.forEachLoadedTile(function (tile) {
          if (!defined(tile.data?.vectorData)) {
            tilesWithoutVectorData.add(tile);
          }
        });

        // Replace one collection with another, as a vector tileset does when its
        // level of detail changes, and zoom back out in the same frame. The
        // outgoing collection is only pruned when the next frame begins.
        outgoing.show = false;
        addDrapedLine(0.02);
        scene.camera.setView({ destination: cameraDestination });
        const bakedVectorData = new Map();
        for (const tile of renderAndExpectDrapedTiles()) {
          if (tilesWithoutVectorData.has(tile)) {
            bakedVectorData.set(tile, tile.data.vectorData);
          }
        }
        expect(bakedVectorData.size).toBeGreaterThan(0);
        expect(scene.vectorProvider.has(outgoing)).toBe(true);

        scene.renderForSpecs();
        expect(scene.vectorProvider.has(outgoing)).toBe(false);
        for (const [tile, vectorData] of bakedVectorData) {
          expect(tile.data.vectorData).toBe(vectorData);
        }
      });
    });

    it("composites a translucent draped vector once across imagery passes", async function () {
      const red = await SingleTileImageryProvider.fromUrl(
        "Data/Images/Red16x16.png",
      );
      scene.imageryLayers.addImageryProvider(red);

      const polygons = new BufferPolygonCollection({
        heightReference: HeightReference.CLAMP_TO_TERRAIN,
      });
      polygons.add(
        {
          positions: Cartesian3.packArray(
            Cartesian3.fromDegreesArray([0, 0, 0.2, 0, 0.2, 0.2, 0, 0.2]),
            new Float64Array(12),
          ),
          triangles: new Uint16Array([0, 1, 2, 0, 2, 3]),
          material: new BufferPolygonMaterial({
            color: Color.BLUE.withAlpha(0.5),
          }),
        },
        new BufferPolygon(),
      );
      scene.primitives.add(polygons);

      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );
      await updateUntilDone(scene.globe);

      let singlePassColor;
      expect(scene).toRenderAndCall((rgba) => {
        singlePassColor = Array.from(rgba);
      });

      // Fully transparent layers force extra imagery passes without adding color.
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const transparent = await SingleTileImageryProvider.fromUrl(
        canvas.toDataURL(),
      );
      for (let i = 0; i < ContextLimits.maximumTextureImageUnits; ++i) {
        scene.imageryLayers.addImageryProvider(transparent);
      }
      await updateUntilDone(scene.globe);

      expect(scene).toRenderAndCall((rgba) => {
        for (let i = 0; i < 4; i++) {
          expect(Math.abs(rgba[i] - singlePassColor[i])).toBeLessThanOrEqual(3);
        }
      });

      const passCounts = new Map();
      for (const command of scene.frameState.commandList) {
        if (command.owner instanceof QuadtreeTile) {
          passCounts.set(
            command.owner,
            (passCounts.get(command.owner) ?? 0) + 1,
          );
        }
      }
      expect(Math.max(...passCounts.values())).toBeGreaterThan(1);
    });

    it("adds terrain and imagery credits to the CreditDisplay", async function () {
      const CreditDisplayElement = CreditDisplay.CreditDisplayElement;
      const imageryCredit = new Credit("imagery credit");

      const provider = await SingleTileImageryProvider.fromUrl(
        "Data/Images/Red16x16.png",
        {
          credit: imageryCredit,
        },
      );
      scene.imageryLayers.addImageryProvider(provider);

      const terrainCredit = new Credit("terrain credit");
      scene.terrainProvider = await CesiumTerrainProvider.fromUrl(
        "Data/CesiumTerrainTileJson/QuantizedMesh",
        {
          credit: terrainCredit,
        },
      );

      await updateUntilDone(scene.globe);
      const creditDisplay = scene.frameState.creditDisplay;
      creditDisplay.showLightbox();
      expect(
        creditDisplay._currentFrameCredits.lightboxCredits.values,
      ).toContain(new CreditDisplayElement(imageryCredit));
      expect(
        creditDisplay._currentFrameCredits.lightboxCredits.values,
      ).toContain(new CreditDisplayElement(terrainCredit));
      creditDisplay.hideLightbox();
    });

    describe(
      "switching terrain providers",
      function () {
        it("clears the replacement queue", function () {
          return updateUntilDone(scene.globe).then(function () {
            const surface = scene.globe._surface;
            const replacementQueue = surface._tileReplacementQueue;
            expect(replacementQueue.count).toBeGreaterThan(0);
            const oldTile = replacementQueue.head;

            surface.tileProvider.terrainProvider =
              new EllipsoidTerrainProvider();

            scene.renderForSpecs();

            expect(replacementQueue.count).toBeGreaterThan(0);
            expect(replacementQueue.head).not.toBe(oldTile);
          });
        });

        it("recreates the level zero tiles", function () {
          const surface = scene.globe._surface;

          scene.renderForSpecs();

          let levelZeroTiles = surface._levelZeroTiles;
          expect(levelZeroTiles.length).toBe(2);

          const levelZero0 = levelZeroTiles[0];
          const levelZero1 = levelZeroTiles[1];

          surface.tileProvider.terrainProvider = new EllipsoidTerrainProvider();

          scene.renderForSpecs();
          scene.renderForSpecs();

          levelZeroTiles = surface._levelZeroTiles;
          expect(levelZeroTiles[0]).not.toBe(levelZero0);
          expect(levelZeroTiles[1]).not.toBe(levelZero1);
        });

        it("does nothing if the new provider is the same as the old", function () {
          const surface = scene.globe._surface;
          const provider = surface.tileProvider.terrainProvider;

          scene.renderForSpecs();

          let levelZeroTiles = surface._levelZeroTiles;
          expect(levelZeroTiles.length).toBe(2);

          const levelZero0 = levelZeroTiles[0];
          const levelZero1 = levelZeroTiles[1];

          surface.tileProvider.terrainProvider = provider;

          scene.renderForSpecs();

          levelZeroTiles = surface._levelZeroTiles;
          expect(levelZeroTiles[0]).toBe(levelZero0);
          expect(levelZeroTiles[1]).toBe(levelZero1);
        });
      },
      "WebGL",
    );

    it("renders back side of globe when camera is near the poles", function () {
      const camera = scene.camera;
      camera.position = new Cartesian3(
        2909078.1077849553,
        -38935053.40234136,
        -63252400.94628872,
      );
      camera.direction = new Cartesian3(
        -0.03928753135806185,
        0.44884096070717633,
        0.8927476025569903,
      );
      camera.up = new Cartesian3(
        0.00002847975895320034,
        -0.8934368803055558,
        0.4491887577613425,
      );
      camera.right = new Cartesian3(
        0.99922794650124,
        0.017672942642764363,
        0.03508814656908402,
      );
      scene.cullingVolume = camera.frustum.computeCullingVolume(
        camera.position,
        camera.direction,
        camera.up,
      );

      return updateUntilDone(scene.globe).then(function () {
        // Both level zero tiles should be rendered.
        forEachRenderedTile(scene.globe._surface, 2, 2, function (tile) {});
      });
    });

    it("throws if baseColor is assigned undefined", function () {
      expect(function () {
        scene.globe._surface.tileProvider.baseColor = undefined;
      }).toThrowDeveloperError();
    });

    it("clipping planes selectively disable rendering globe surface", function () {
      expect(scene).toRender([0, 0, 0, 255]);

      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      return updateUntilDone(scene.globe).then(function () {
        expect(scene).notToRender([0, 0, 0, 255]);

        let result;
        expect(scene).toRenderAndCall(function (rgba) {
          result = rgba;
          expect(rgba).not.toEqual([0, 0, 0, 255]);
        });

        const clipPlane = new ClippingPlane(Cartesian3.UNIT_Z, -10000.0);
        scene.globe.clippingPlanes = new ClippingPlaneCollection({
          planes: [clipPlane],
        });

        expect(scene).notToRender(result);

        clipPlane.distance = 0.0;

        expect(scene).toRender(result);

        scene.globe.clippingPlanes = undefined;
      });
    });

    it("renders with clipping planes edge styling on globe surface", function () {
      expect(scene).toRender([0, 0, 0, 255]);

      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      return updateUntilDone(scene.globe).then(function () {
        expect(scene).notToRender([0, 0, 0, 255]);

        let result;
        expect(scene).toRenderAndCall(function (rgba) {
          result = rgba;
          expect(rgba).not.toEqual([0, 0, 0, 255]);
        });

        const clipPlane = new ClippingPlane(Cartesian3.UNIT_Z, -1000.0);
        scene.globe.clippingPlanes = new ClippingPlaneCollection({
          planes: [clipPlane],
          edgeWidth: 20.0,
          edgeColor: Color.RED,
        });

        expect(scene).notToRender(result);

        clipPlane.distance = 0.0;

        expect(scene).toRender([255, 0, 0, 255]);

        scene.globe.clippingPlanes = undefined;
      });
    });

    it("renders with multiple clipping planes clipping regions according to the value of unionClippingPlane", function () {
      expect(scene).toRender([0, 0, 0, 255]);

      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      return updateUntilDone(scene.globe).then(function () {
        expect(scene).notToRender([0, 0, 0, 255]);

        let result;
        expect(scene).toRenderAndCall(function (rgba) {
          result = rgba;
          expect(rgba).not.toEqual([0, 0, 0, 255]);
        });

        scene.globe.clippingPlanes = new ClippingPlaneCollection({
          planes: [
            new ClippingPlane(Cartesian3.UNIT_Z, -10000.0),
            new ClippingPlane(Cartesian3.UNIT_X, -1000.0),
          ],
          unionClippingRegions: true,
        });

        expect(scene).notToRender(result);

        scene.globe.clippingPlanes.unionClippingRegions = false;

        expect(scene).toRender(result);

        scene.globe.clippingPlanes = undefined;
      });
    });

    it("No extra tiles culled with no clipping planes", function () {
      const globe = scene.globe;
      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      return updateUntilDone(globe).then(function () {
        expect(scene.frameState.commandList.length).toBe(4);
      });
    });

    it("Culls tiles when completely inside clipping region", function () {
      const globe = scene.globe;
      globe.clippingPlanes = new ClippingPlaneCollection({
        planes: [new ClippingPlane(Cartesian3.UNIT_Z, -1000000.0)],
      });

      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      return updateUntilDone(globe).then(function () {
        const surface = globe._surface;
        const tile = surface._levelZeroTiles[0];
        expect(tile.isClipped).toBe(true);
        expect(scene.frameState.commandList.length).toBe(2);
      });
    });

    it("Doesn't cull, but clips tiles when intersecting clipping plane", function () {
      const globe = scene.globe;
      globe.clippingPlanes = new ClippingPlaneCollection({
        planes: [new ClippingPlane(Cartesian3.UNIT_Z, 0.0)],
      });

      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      return updateUntilDone(globe).then(function () {
        const surface = globe._surface;
        const tile = surface._levelZeroTiles[0];
        expect(tile.isClipped).toBe(true);
        expect(scene.frameState.commandList.length).toBe(4);
      });
    });

    it("Doesn't cull or clip tiles when completely outside clipping region", function () {
      const globe = scene.globe;
      globe.clippingPlanes = new ClippingPlaneCollection({
        planes: [new ClippingPlane(Cartesian3.UNIT_Z, 10000000.0)],
      });

      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      return updateUntilDone(globe).then(function () {
        const surface = globe._surface;
        const tile = surface._levelZeroTiles[0];
        expect(tile.isClipped).toBe(false);
        expect(scene.frameState.commandList.length).toBe(4);
      });
    });

    it("destroys attached ClippingPlaneCollections that have been detached", function () {
      const clippingPlanes = new ClippingPlaneCollection({
        planes: [new ClippingPlane(Cartesian3.UNIT_Z, 10000000.0)],
      });
      const globe = scene.globe;
      globe.clippingPlanes = clippingPlanes;
      expect(clippingPlanes.isDestroyed()).toBe(false);

      globe.clippingPlanes = undefined;
      expect(clippingPlanes.isDestroyed()).toBe(true);
    });

    it("throws a DeveloperError when given a ClippingPlaneCollection attached to a Model", async function () {
      const clippingPlanes = new ClippingPlaneCollection({
        planes: [new ClippingPlane(Cartesian3.UNIT_Z, 10000000.0)],
      });
      const model = scene.primitives.add(
        await Model.fromGltfAsync({
          url: "./Data/Models/glTF-2.0/BoxTextured/glTF/BoxTextured.gltf",
        }),
      );
      model.clippingPlanes = clippingPlanes;
      const globe = scene.globe;

      expect(function () {
        globe.clippingPlanes = clippingPlanes;
      }).toThrowDeveloperError();
    });

    describe("clippingPolygons", () => {
      const positions = Cartesian3.fromRadiansArray([
        -1.3194369277314022, 0.6988062530900625, -1.31941, 0.69879,
        -1.3193955980204217, 0.6988091578771254, -1.3193931220959367,
        0.698743632490865, -1.3194358224045408, 0.6987471965556998,
      ]);
      let polygon;

      beforeEach(() => {
        polygon = new ClippingPolygon({ positions });
      });

      it("selectively disable rendering globe surface", async function () {
        if (!scene.context.webgl2) {
          return;
        }

        expect(scene).toRender([0, 0, 0, 255]);

        switchViewMode(
          SceneMode.SCENE3D,
          new GeographicProjection(Ellipsoid.WGS84),
        );

        await updateUntilDone(scene.globe);
        expect(scene).notToRender([0, 0, 0, 255]);

        let result;
        expect(scene).toRenderAndCall(function (rgba) {
          result = rgba;
          expect(rgba).not.toEqual([0, 0, 0, 255]);
        });

        scene.globe.clippingPolygons = new ClippingPolygonCollection({
          polygons: [polygon],
        });

        expect(scene).toRender(result);

        scene.globe.clippingPolygons.inverse = true;

        expect(scene).not.toRender(result);

        scene.globe.clippingPolygons = undefined;
      });

      it("renders with multiple clipping regions", async function () {
        if (!scene.context.webgl2) {
          return;
        }

        expect(scene).toRender([0, 0, 0, 255]);

        switchViewMode(
          SceneMode.SCENE3D,
          new GeographicProjection(Ellipsoid.WGS84),
        );

        await updateUntilDone(scene.globe);
        expect(scene).notToRender([0, 0, 0, 255]);

        let result;
        expect(scene).toRenderAndCall(function (rgba) {
          result = rgba;
          expect(rgba).not.toEqual([0, 0, 0, 255]);
        });

        const positionsB = Cartesian3.fromDegreesArray([
          153.033834435422932, -27.569622925766826, 153.033836082527984,
          -27.569616899897252, 153.033905701988772, -27.569628939963906,
          153.033999779170614, -27.569639093357882,
        ]);

        scene.globe.clippingPolygons = new ClippingPolygonCollection({
          polygons: [polygon, new ClippingPolygon({ positions: positionsB })],
        });

        expect(scene).toRender(result);

        scene.globe.clippingPolygons.inverse = true;

        expect(scene).not.toRender(result);

        scene.globe.clippingPolygons = undefined;
      });

      it("Clips tiles when completely inside clipping region", async function () {
        if (!scene.context.webgl2) {
          return;
        }

        const globe = scene.globe;
        scene.globe.clippingPolygons = new ClippingPolygonCollection({
          polygons: [polygon],
          inverse: true,
        });

        switchViewMode(
          SceneMode.SCENE3D,
          new GeographicProjection(Ellipsoid.WGS84),
        );

        await updateUntilDone(globe);
        const surface = globe._surface;
        const tile = surface._levelZeroTiles[0];
        expect(tile.isClipped).toBe(true);
      });

      it("Clips tiles that intersect a clipping region", async function () {
        if (!scene.context.webgl2) {
          return;
        }

        const globe = scene.globe;
        scene.globe.clippingPolygons = new ClippingPolygonCollection({
          polygons: [polygon],
        });

        switchViewMode(
          SceneMode.SCENE3D,
          new GeographicProjection(Ellipsoid.WGS84),
        );

        await updateUntilDone(globe);
        const surface = globe._surface;
        const tile = surface._levelZeroTiles[1];
        expect(tile.isClipped).toBe(true);
      });

      it("Doesn't clip tiles when completely outside clipping region", async function () {
        if (!scene.context.webgl2) {
          return;
        }

        const globe = scene.globe;
        scene.globe.clippingPolygons = new ClippingPolygonCollection({
          polygons: [polygon],
        });

        switchViewMode(
          SceneMode.SCENE3D,
          new GeographicProjection(Ellipsoid.WGS84),
        );

        await updateUntilDone(globe);
        const surface = globe._surface;
        const tile = surface._levelZeroTiles[0];
        expect(tile.isClipped).toBe(false);
      });

      it("detaches ClippingPolygonCollections without destroying them", function () {
        const globe = scene.globe;
        const collection = new ClippingPolygonCollection({
          polygons: [polygon],
        });
        globe.clippingPolygons = collection;
        expect(collection.length).toBe(1);

        // Detaching drops the reference without destroying the collection.
        globe.clippingPolygons = undefined;
        expect(collection.length).toBe(1);
      });

      it("throws a DeveloperError when given a ClippingPolygonCollection attached to a Model", async function () {
        const collection = new ClippingPolygonCollection({
          polygons: [polygon],
        });
        const model = scene.primitives.add(
          await Model.fromGltfAsync({
            url: "./Data/Models/glTF-2.0/BoxTextured/glTF/BoxTextured.gltf",
          }),
        );
        model.clippingPolygons = collection;
        const globe = scene.globe;

        expect(function () {
          globe.clippingPolygons = collection;
        }).toThrowDeveloperError();
      });
    });

    it("cartographicLimitRectangle selectively enables rendering globe surface", function () {
      expect(scene).toRender([0, 0, 0, 255]);
      switchViewMode(
        SceneMode.COLUMBUS_VIEW,
        new GeographicProjection(Ellipsoid.WGS84),
      );
      let result;
      return updateUntilDone(scene.globe)
        .then(function () {
          expect(scene).notToRender([0, 0, 0, 255]);
          expect(scene).toRenderAndCall(function (rgba) {
            result = rgba;
            expect(rgba).not.toEqual([0, 0, 0, 255]);
          });
          scene.globe.cartographicLimitRectangle = Rectangle.fromDegrees(
            -2,
            -2,
            -1,
            -1,
          );
          expect(scene).notToRender(result);
          scene.camera.setView({
            destination: scene.globe.cartographicLimitRectangle,
          });
          return updateUntilDone(scene.globe);
        })
        .then(function () {
          expect(scene).toRender(result);
        });
    });

    it("cartographicLimitRectangle defaults to Rectangle.MAX_VALUE", function () {
      scene.globe.cartographicLimitRectangle = undefined;
      expect(
        scene.globe.cartographicLimitRectangle.equals(Rectangle.MAX_VALUE),
      ).toBe(true);
    });

    it("cartographicLimitRectangle culls tiles outside the region", function () {
      switchViewMode(
        SceneMode.COLUMBUS_VIEW,
        new GeographicProjection(Ellipsoid.WGS84),
      );
      let unculledCommandCount;
      return updateUntilDone(scene.globe)
        .then(function () {
          unculledCommandCount = scene.frameState.commandList.length;
          scene.globe.cartographicLimitRectangle = Rectangle.fromDegrees(
            -2,
            -2,
            -1,
            -1,
          );
          return updateUntilDone(scene.globe);
        })
        .then(function () {
          expect(unculledCommandCount).toBeGreaterThan(
            scene.frameState.commandList.length,
          );
        });
    });

    it("cartographicLimitRectangle may cross the antimeridian", function () {
      switchViewMode(
        SceneMode.SCENE2D,
        new GeographicProjection(Ellipsoid.WGS84),
      );
      let unculledCommandCount;
      return updateUntilDone(scene.globe)
        .then(function () {
          unculledCommandCount = scene.frameState.commandList.length;
          scene.globe.cartographicLimitRectangle = Rectangle.fromDegrees(
            179,
            -2,
            -179,
            -1,
          );
          return updateUntilDone(scene.globe);
        })
        .then(function () {
          expect(unculledCommandCount).toBeGreaterThan(
            scene.frameState.commandList.length,
          );
        });
    });

    it("disables skirts and enables back face culling when camera is underground", function () {
      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );

      return updateUntilDone(scene.globe)
        .then(function () {
          const command = scene.frameState.commandList[0];
          expect(command.count).toBe(
            command.owner.data.renderedMesh.indices.length,
          ); // Has skirts
          expect(command.renderState.cull.enabled).toBe(true); // Has back face culling

          // Look underground
          scene.camera.setView({
            destination: new Cartesian3(
              -746658.0557573901,
              -5644191.0002196245,
              2863585.099969967,
            ),
            orientation: new HeadingPitchRoll(
              0.3019699121236403,
              0.07316306869231592,
              0.0007089903642230055,
            ),
          });
          return updateUntilDone(scene.globe);
        })
        .then(function () {
          const command = scene.frameState.commandList[0];
          expect(command.count).toBe(
            command.owner.data.renderedMesh.indexCountWithoutSkirts,
          ); // No skirts
          expect(command.renderState.cull.enabled).toBe(false); // No back face culling
        });
    });

    it("Detects change in vertical exaggeration", function () {
      switchViewMode(
        SceneMode.SCENE3D,
        new GeographicProjection(Ellipsoid.WGS84),
      );
      scene.camera.flyHome(0.0);

      scene.verticalExaggeration = 1.0;
      scene.verticalExaggerationRelativeHeight = 0.0;

      return updateUntilDone(scene.globe).then(function () {
        forEachRenderedTile(
          scene.globe._surface,
          1,
          undefined,
          function (tile) {
            const surfaceTile = tile.data;
            const encoding = surfaceTile.mesh.encoding;
            const boundingSphere =
              surfaceTile.tileBoundingRegion.boundingSphere;
            expect(encoding.exaggeration).toEqual(1.0);
            expect(encoding.hasGeodeticSurfaceNormals).toEqual(false);
            expect(boundingSphere.radius).toBeLessThan(7000000.0);
          },
        );

        scene.verticalExaggeration = 2.0;
        scene.verticalExaggerationRelativeHeight = -1000000.0;

        return updateUntilDone(scene.globe).then(function () {
          forEachRenderedTile(
            scene.globe._surface,
            1,
            undefined,
            function (tile) {
              const surfaceTile = tile.data;
              const encoding = surfaceTile.mesh.encoding;
              const boundingSphere =
                surfaceTile.tileBoundingRegion.boundingSphere;
              expect(encoding.exaggeration).toEqual(2.0);
              expect(encoding.hasGeodeticSurfaceNormals).toEqual(true);
              expect(boundingSphere.radius).toBeGreaterThan(7000000.0);
            },
          );

          scene.verticalExaggeration = 1.0;
          scene.verticalExaggerationRelativeHeight = 0.0;

          return updateUntilDone(scene.globe).then(function () {
            forEachRenderedTile(
              scene.globe._surface,
              1,
              undefined,
              function (tile) {
                const surfaceTile = tile.data;
                const encoding = surfaceTile.mesh.encoding;
                const boundingSphere =
                  surfaceTile.tileBoundingRegion.boundingSphere;
                expect(encoding.exaggeration).toEqual(1.0);
                expect(encoding.hasGeodeticSurfaceNormals).toEqual(false);
                expect(boundingSphere.radius).toBeLessThan(7000000.0);
              },
            );
          });
        });
      });
    });

    it("hasWaterMask returns expected value", async function () {
      scene.terrainProvider = await CesiumTerrainProvider.fromUrl(
        "Data/CesiumTerrainTileJson/QuantizedMeshWithWaterMask",
        {
          requestWaterMask: true,
        },
      );
      scene.globe.showWaterEffect = false;

      await updateUntilDone(scene.globe);

      expect(scene.globe._surface.tileProvider.hasWaterMask).toBeTrue();
    });
  },
  "WebGL",
);
