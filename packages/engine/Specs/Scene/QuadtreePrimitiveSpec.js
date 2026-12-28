import {
  Cartesian3,
  Cartographic,
  Ellipsoid,
  EventHelper,
  GeographicProjection,
  Intersect,
  Math as CesiumMath,
  OrientedBoundingBox,
  Rectangle,
  Visibility,
  defined,
} from "@cesium/core";
import {
  GeographicTilingScheme,
  Camera,
  GlobeSurfaceTile,
  GlobeSurfaceTileProvider,
  GlobeTranslucencyState,
  GoogleEarthEnterpriseTerrainProvider,
  GoogleEarthEnterpriseTileInformation,
  HeightmapTerrainData,
  ImageryLayerCollection,
  QuadtreePrimitive,
  QuadtreeTile,
  QuadtreeTileLoadState,
  SceneMode,
  VectorProvider,
} from "../../index.js";
import MockTerrainProvider from "../../../../Specs/MockTerrainProvider.js";
import TerrainTileProcessor from "../../../../Specs/TerrainTileProcessor.js";
import createScene from "../../../../Specs/createScene.js";
import pollToPromise from "../../../../Specs/pollToPromise.js";

function expectCartographicToEqualEpsilon(actual, expected, epsilon) {
  expect(
    CesiumMath.equalsEpsilon(actual.longitude, expected.longitude, epsilon),
  ).toBe(true);
  expect(
    CesiumMath.equalsEpsilon(actual.latitude, expected.latitude, epsilon),
  ).toBe(true);
  expect(
    CesiumMath.equalsEpsilon(actual.height, expected.height, epsilon),
  ).toBe(true);
}

describe("Scene/QuadtreePrimitive", function () {
  describe("selectTilesForRendering", function () {
    let scene;
    let camera;
    let frameState;
    let quadtree;
    let mockTerrain;
    let tileProvider;
    let imageryLayerCollection;
    let surfaceShaderSet;
    let processor;
    let rootTiles;

    beforeEach(function () {
      scene = {
        mapProjection: new GeographicProjection(),
        drawingBufferWidth: 1000,
        drawingBufferHeight: 1000,
      };

      camera = new Camera(scene);

      frameState = {
        frameNumber: 0,
        passes: {
          render: true,
        },
        camera: camera,
        fog: {
          enabled: false,
        },
        context: {
          drawingBufferWidth: scene.drawingBufferWidth,
          drawingBufferHeight: scene.drawingBufferHeight,
        },
        mode: SceneMode.SCENE3D,
        commandList: [],
        cullingVolume: jasmine.createSpyObj("CullingVolume", [
          "computeVisibility",
        ]),
        afterRender: [],
        pixelRatio: 1.0,

        verticalExaggeration: 1.0,
        verticalExaggerationRelativeHeight: 0.0,

        globeTranslucencyState: new GlobeTranslucencyState(),
      };

      frameState.cullingVolume.computeVisibility.and.returnValue(
        Intersect.INTERSECTING,
      );

      imageryLayerCollection = new ImageryLayerCollection();
      surfaceShaderSet = jasmine.createSpyObj("SurfaceShaderSet", [
        "getShaderProgram",
      ]);
      mockTerrain = new MockTerrainProvider();
      tileProvider = new GlobeSurfaceTileProvider({
        terrainProvider: mockTerrain,
        imageryLayers: imageryLayerCollection,
        surfaceShaderSet: surfaceShaderSet,
        vectorProvider: new VectorProvider({
          tilingScheme: mockTerrain.tilingScheme,
        }),
      });
      quadtree = new QuadtreePrimitive({
        tileProvider: tileProvider,
      });

      processor = new TerrainTileProcessor(
        frameState,
        mockTerrain,
        imageryLayerCollection,
      );

      quadtree.render(frameState);
      rootTiles = quadtree._levelZeroTiles;

      processor.mockWebGL();
    });

    function process(quadtreePrimitive, callback) {
      return new Promise((resolve) => {
        function next() {
          ++frameState.frameNumber;
          quadtree.beginFrame(frameState);
          quadtree.render(frameState);
          quadtree.endFrame(frameState);

          if (callback()) {
            setTimeout(next, 0);
          } else {
            resolve();
          }
        }
        next();
      });
    }

    it("must be constructed with a tileProvider", function () {
      expect(function () {
        return new QuadtreePrimitive();
      }).toThrowDeveloperError();

      expect(function () {
        return new QuadtreePrimitive({});
      }).toThrowDeveloperError();
    });

    it("selects nothing when the root tiles are not yet ready", function () {
      quadtree.render(frameState);
      expect(quadtree._tilesToRender.length).toBe(0);
    });

    describe("Google Earth Enterprise terrain", function () {
      let parent;
      let child;
      let terrainProvider;

      function setTerrain(tile, terrainData) {
        const surface = new GlobeSurfaceTile();
        tile.data = surface;
        surface.terrainData = terrainData;
        surface.mesh = terrainData._createMeshSync(tile);
        tile.renderable = true;
        tile.state = QuadtreeTileLoadState.DONE;
      }

      async function loadPlaceholder(bits) {
        const info = new GoogleEarthEnterpriseTileInformation(bits, 1, 1, 1);
        terrainProvider = GoogleEarthEnterpriseTerrainProvider.fromMetadata({
          terrainPresent: true,
          getTileInformationFromQuadKey: () => info,
        });
        tileProvider.terrainProvider = terrainProvider;
        quadtree.maximumScreenSpaceError = 1.5;

        // Start traversal one level above the first terrain, at the equator.
        parent = new QuadtreeTile({
          tilingScheme: terrainProvider.tilingScheme,
          level: 15,
          x: 32768,
          y: 32767,
        });
        child = parent.southwestChild;
        quadtree._levelZeroTiles = [parent];
        const data = await terrainProvider.requestTileGeometry(
          parent.x,
          parent.y,
          parent.level,
        );
        setTerrain(parent, data);

        // Look east at a plateau. The entire ellipsoid tile lies below
        // the bottom plane of the frustum.
        const center = Rectangle.center(child.rectangle);
        center.height = 600.0;
        camera.frustum.fov = CesiumMath.toRadians(30.0);
        camera.lookAt(
          Ellipsoid.WGS84.cartographicToCartesian(center),
          new Cartesian3(-1150.0, 0.0, 0.0),
        );
        frameState.cullingVolume = camera.frustum.computeCullingVolume(
          camera.positionWC,
          camera.directionWC,
          camera.upWC,
        );
      }

      it("selects visible terrain above a culled ellipsoid placeholder", async function () {
        await loadPlaceholder(0x01); // Southwest child
        setTerrain(
          child,
          new HeightmapTerrainData({
            buffer: new Uint16Array(16 * 16).fill(600),
            width: 16,
            height: 16,
          }),
        );
        const volume = frameState.cullingVolume;
        expect(
          volume.computeVisibility(parent.data.mesh.orientedBoundingBox),
        ).toBe(Intersect.OUTSIDE);
        expect(
          volume.computeVisibility(child.data.mesh.orientedBoundingBox),
        ).not.toBe(Intersect.OUTSIDE);

        spyOn(tileProvider, "showTileThisFrame");
        spyOn(terrainProvider, "getTileDataAvailable");
        quadtree.render(frameState);
        expect(quadtree._tilesToRender.length).toBe(1);
        expect(quadtree._tilesToRender[0]).toBe(child);
        expect(terrainProvider.getTileDataAvailable).not.toHaveBeenCalled();
        const region = parent.data.tileBoundingRegion;
        expect(region.minimumHeight).toBe(0.0);
        expect(region.maximumHeight).toBe(0.0);
        expect(region.boundingVolume).toEqual(
          parent.data.mesh.orientedBoundingBox,
        );
      });

      it("does not expand a leaf or an ordinary flat heightmap", async function () {
        await loadPlaceholder(0x00);
        expect(tileProvider.computeTileVisibility(parent, frameState)).toBe(
          Visibility.NONE,
        );
        setTerrain(
          parent,
          new HeightmapTerrainData({
            buffer: new Uint8Array(16 * 16),
            width: 16,
            height: 16,
          }),
        );
        expect(tileProvider.computeTileVisibility(parent, frameState)).toBe(
          Visibility.NONE,
        );
      });

      it("does not expand bounds borrowed by a loading child", async function () {
        await loadPlaceholder(0x01);
        quadtree.maximumScreenSpaceError = 0.5;
        child.data = new GlobeSurfaceTile();
        child.data.terrainData = await terrainProvider.requestTileGeometry(
          child.x,
          child.y,
          child.level,
        );
        expect(tileProvider.computeTileVisibility(child, frameState)).toBe(
          Visibility.NONE,
        );
        expect(child.data.boundingVolumeSourceTile).toBe(parent);
      });

      it("respects the refinement threshold for a pending subtree", async function () {
        await loadPlaceholder(0x10); // Subtree with child metadata still pending
        expect(tileProvider.computeTileVisibility(parent, frameState)).toBe(
          Visibility.PARTIAL,
        );
        frameState.pixelRatio = 2.0;
        expect(tileProvider.computeTileVisibility(parent, frameState)).toBe(
          Visibility.NONE,
        );
      });

      it("does not retry a projected frustum test with a 3D box", async function () {
        await loadPlaceholder(0x01);
        frameState.mode = SceneMode.COLUMBUS_VIEW;
        frameState.mapProjection = scene.mapProjection;
        quadtree.maximumScreenSpaceError = 0.0;
        const test = spyOn(
          frameState.cullingVolume,
          "computeVisibility",
        ).and.returnValue(Intersect.OUTSIDE);
        expect(tileProvider.computeTileVisibility(parent, frameState)).toBe(
          Visibility.NONE,
        );
        expect(test).toHaveBeenCalledTimes(1);
      });

      it("still culls a subtree behind the horizon", async function () {
        await loadPlaceholder(0x01);
        const occluders = quadtree.occluders;
        spyOn(
          occluders.ellipsoid,
          "isScaledSpacePointVisiblePossiblyUnderEllipsoid",
        ).and.returnValue(false);
        expect(
          tileProvider.computeTileVisibility(parent, frameState, occluders),
        ).toBe(Visibility.NONE);
      });

      it("reuses the subtree box until vertical exaggeration changes", async function () {
        await loadPlaceholder(0x01);
        spyOn(OrientedBoundingBox, "fromRectangle").and.callThrough();
        tileProvider.computeTileVisibility(parent, frameState);
        expect(tileProvider.computeTileVisibility(parent, frameState)).toBe(
          Visibility.PARTIAL,
        );
        expect(OrientedBoundingBox.fromRectangle).toHaveBeenCalledTimes(1);
        frameState.verticalExaggeration = 0.01;
        expect(tileProvider.computeTileVisibility(parent, frameState)).toBe(
          Visibility.NONE,
        );
        frameState.verticalExaggerationRelativeHeight = 100.0;
        expect(tileProvider.computeTileVisibility(parent, frameState)).toBe(
          Visibility.PARTIAL,
        );
      });
    });

    it("selects root tiles once they are ready", function () {
      mockTerrain
        .requestTileGeometryWillSucceed(rootTiles[0])
        .requestTileGeometryWillSucceed(rootTiles[1])
        .createMeshWillSucceed(rootTiles[0])
        .createMeshWillSucceed(rootTiles[1]);

      return processor.process(rootTiles).then(function () {
        quadtree.render(frameState);

        // There should be at least one selected tile.
        expect(quadtree._tilesToRender.length).toBeGreaterThan(0);

        // All selected tiles should be root tiles.
        expect(
          quadtree._tilesToRender.filter(function (tile) {
            return tile.level === 0;
          }).length,
        ).toBe(quadtree._tilesToRender.length);
      });
    });

    it("selects deeper tiles once they are renderable", function () {
      mockTerrain
        .requestTileGeometryWillSucceed(rootTiles[0])
        .requestTileGeometryWillSucceed(rootTiles[1])
        .createMeshWillSucceed(rootTiles[0])
        .createMeshWillSucceed(rootTiles[1]);

      rootTiles[0].children.forEach(function (tile) {
        mockTerrain
          .requestTileGeometryWillSucceed(tile)
          .createMeshWillSucceed(tile);
        expect(tile.renderable).toBe(false);
      });

      return processor
        .process(rootTiles)
        .then(function () {
          quadtree.render(frameState);

          // All selected tiles should be root tiles.
          expect(quadtree._tilesToRender.length).toBeGreaterThan(0);
          expect(
            quadtree._tilesToRender.filter(function (tile) {
              return tile.level === 0;
            }).length,
          ).toBe(quadtree._tilesToRender.length);

          // Allow the child tiles to load.
          return processor.process(rootTiles[0].children);
        })
        .then(function () {
          quadtree.render(frameState);

          // Now child tiles should be rendered too.
          expect(quadtree._tilesToRender).toContain(
            rootTiles[0].southwestChild,
          );
          expect(quadtree._tilesToRender).toContain(
            rootTiles[0].southeastChild,
          );
          expect(quadtree._tilesToRender).toContain(
            rootTiles[0].northwestChild,
          );
          expect(quadtree._tilesToRender).toContain(
            rootTiles[0].northeastChild,
          );
        });
    });

    it("skips loading levels when tiles are known to be available", function () {
      // Mark all tiles through level 2 as available.
      rootTiles.forEach(function (tile) {
        // level 0 tile
        mockTerrain
          .willBeAvailable(tile)
          .requestTileGeometryWillSucceed(tile)
          .createMeshWillSucceed(tile);

        tile.children.forEach(function (tile) {
          // level 1 tile
          mockTerrain
            .willBeAvailable(tile)
            .requestTileGeometryWillSucceed(tile)
            .createMeshWillSucceed(tile);

          tile.children.forEach(function (tile) {
            // level 2 tile
            mockTerrain
              .willBeAvailable(tile)
              .requestTileGeometryWillSucceed(tile)
              .createMeshWillSucceed(tile);
          });
        });
      });

      quadtree.preloadAncestors = false;

      // Look down at the center of a level 2 tile from a distance that will refine to it.
      const lookAtTile = rootTiles[0].southwestChild.northeastChild;
      setCameraPosition(
        quadtree,
        frameState,
        Rectangle.center(lookAtTile.rectangle),
        lookAtTile.level,
      );

      spyOn(mockTerrain, "requestTileGeometry").and.callThrough();

      return process(quadtree, function () {
        // Process until the lookAtTile is rendered. That tile's parent (level 1)
        // should not be rendered along the way.
        expect(quadtree._tilesToRender).not.toContain(lookAtTile.parent);
        const lookAtTileRendered =
          quadtree._tilesToRender.indexOf(lookAtTile) >= 0;
        const continueProcessing = !lookAtTileRendered;
        return continueProcessing;
      }).then(function () {
        // The lookAtTile should be a real tile, not a fill.
        expect(quadtree._tilesToRender).toContain(lookAtTile);
        expect(lookAtTile.data.fill).toBeUndefined();
        expect(lookAtTile.data.vertexArray).toBeDefined();

        // The parent of the lookAtTile should not have been requested.
        const parent = lookAtTile.parent;
        mockTerrain.requestTileGeometry.calls
          .allArgs()
          .forEach(function (call) {
            expect(call.slice(0, 3)).not.toEqual([
              parent.x,
              parent.y,
              parent.level,
            ]);
          });
      });
    });

    it("does not skip loading levels if availability is unknown", function () {
      // Mark all tiles through level 2 as available.
      rootTiles.forEach(function (tile) {
        // level 0 tile
        mockTerrain
          .requestTileGeometryWillSucceed(tile)
          .createMeshWillSucceed(tile);

        tile.children.forEach(function (tile) {
          // level 1 tile
          mockTerrain
            .willBeAvailable(tile)
            .requestTileGeometryWillSucceed(tile)
            .createMeshWillSucceed(tile);

          tile.children.forEach(function (tile) {
            // level 2 tile
            mockTerrain
              .willBeUnknownAvailability(tile)
              .requestTileGeometryWillSucceed(tile)
              .createMeshWillSucceed(tile);
          });
        });
      });

      quadtree.preloadAncestors = false;

      // Look down at the center of a level 2 tile from a distance that will refine to it.
      const lookAtTile = rootTiles[0].southwestChild.northeastChild;
      setCameraPosition(
        quadtree,
        frameState,
        Rectangle.center(lookAtTile.rectangle),
        lookAtTile.level,
      );

      spyOn(mockTerrain, "requestTileGeometry").and.callThrough();

      return process(quadtree, function () {
        // Process until the lookAtTile is rendered. That tile's parent (level 1)
        // should not be rendered along the way, but it will be loaded.
        expect(quadtree._tilesToRender).not.toContain(lookAtTile.parent);
        const lookAtTileRendered =
          quadtree._tilesToRender.indexOf(lookAtTile) >= 0;
        const continueProcessing = !lookAtTileRendered;
        return continueProcessing;
      }).then(function () {
        // The lookAtTile should be a real tile, not a fill.
        expect(quadtree._tilesToRender).toContain(lookAtTile);
        expect(lookAtTile.data.fill).toBeUndefined();
        expect(lookAtTile.data.vertexArray).toBeDefined();

        // The parent of the lookAtTile should have been requested before the lookAtTile itself.
        const parent = lookAtTile.parent;
        const allArgs = mockTerrain.requestTileGeometry.calls.allArgs();
        const parentArgsIndex = allArgs.indexOf(
          allArgs.filter(function (call) {
            return (
              call[0] === parent.x &&
              call[1] === parent.y &&
              call[2] === parent.level
            );
          })[0],
        );
        const lookAtArgsIndex = allArgs.indexOf(
          allArgs.filter(function (call) {
            return (
              call[0] === lookAtTile.x &&
              call[1] === lookAtTile.y &&
              call[2] === lookAtTile.level
            );
          })[0],
        );
        expect(parentArgsIndex).toBeLessThan(lookAtArgsIndex);
      });
    });

    it("loads and renders intermediate tiles according to loadingDescendantLimit", function () {
      // Mark all tiles through level 2 as available.
      rootTiles.forEach(function (tile) {
        // level 0 tile
        mockTerrain
          .willBeAvailable(tile)
          .requestTileGeometryWillSucceed(tile)
          .createMeshWillSucceed(tile);

        tile.children.forEach(function (tile) {
          // level 1 tile
          mockTerrain
            .willBeAvailable(tile)
            .requestTileGeometryWillSucceed(tile)
            .createMeshWillSucceed(tile);

          tile.children.forEach(function (tile) {
            // level 2 tile
            mockTerrain
              .willBeAvailable(tile)
              .requestTileGeometryWillSucceed(tile)
              .createMeshWillSucceed(tile);
          });
        });
      });

      quadtree.preloadAncestors = false;
      quadtree.loadingDescendantLimit = 1;

      // Look down at the center of a level 2 tile from a distance that will refine to it.
      const lookAtTile = rootTiles[0].southwestChild.northeastChild;
      setCameraPosition(
        quadtree,
        frameState,
        Rectangle.center(lookAtTile.rectangle),
        lookAtTile.level,
      );

      spyOn(mockTerrain, "requestTileGeometry").and.callThrough();

      return process(quadtree, function () {
        // First the lookAtTile's parent should be rendered.
        const lookAtTileParentRendered =
          quadtree._tilesToRender.indexOf(lookAtTile.parent) >= 0;
        const continueProcessing = !lookAtTileParentRendered;
        return continueProcessing;
      })
        .then(function () {
          // The lookAtTile's parent should be a real tile, not a fill.
          expect(quadtree._tilesToRender).toContain(lookAtTile.parent);
          expect(lookAtTile.parent.data.fill).toBeUndefined();
          expect(lookAtTile.parent.data.vertexArray).toBeDefined();

          return process(quadtree, function () {
            // Then the lookAtTile should be rendered.
            const lookAtTileRendered =
              quadtree._tilesToRender.indexOf(lookAtTile) >= 0;
            const continueProcessing = !lookAtTileRendered;
            return continueProcessing;
          });
        })
        .then(function () {
          // The lookAtTile should be a real tile, not a fill.
          expect(quadtree._tilesToRender).toContain(lookAtTile);
          expect(lookAtTile.data.fill).toBeUndefined();
          expect(lookAtTile.data.vertexArray).toBeDefined();
        });
    });

    it("continues rendering more detailed tiles when camera zooms out and an appropriate ancestor is not yet renderable", function () {
      // Mark all tiles through level 2 as available.
      rootTiles.forEach(function (tile) {
        // level 0 tile
        mockTerrain
          .willBeAvailable(tile)
          .requestTileGeometryWillSucceed(tile)
          .createMeshWillSucceed(tile);

        tile.children.forEach(function (tile) {
          // level 1 tile
          mockTerrain
            .willBeAvailable(tile)
            .requestTileGeometryWillSucceed(tile)
            .createMeshWillSucceed(tile);

          tile.children.forEach(function (tile) {
            // level 2 tile
            mockTerrain
              .willBeAvailable(tile)
              .requestTileGeometryWillSucceed(tile)
              .createMeshWillSucceed(tile);
          });
        });
      });

      quadtree.preloadAncestors = false;

      // Look down at the center of a level 2 tile from a distance that will refine to it.
      const lookAtTile = rootTiles[0].southwestChild.northeastChild;
      setCameraPosition(
        quadtree,
        frameState,
        Rectangle.center(lookAtTile.rectangle),
        lookAtTile.level,
      );

      spyOn(mockTerrain, "requestTileGeometry").and.callThrough();

      return process(quadtree, function () {
        // Process until the lookAtTile is rendered. That tile's parent (level 1)
        // should not be rendered along the way.
        expect(quadtree._tilesToRender).not.toContain(lookAtTile.parent);
        const lookAtTileRendered =
          quadtree._tilesToRender.indexOf(lookAtTile) >= 0;
        const continueProcessing = !lookAtTileRendered;
        return continueProcessing;
      })
        .then(function () {
          // Zoom out so the parent tile no longer needs to refine to meet SSE.
          setCameraPosition(
            quadtree,
            frameState,
            Rectangle.center(lookAtTile.rectangle),
            lookAtTile.parent.level,
          );

          // Select new tiles
          quadtree.beginFrame(frameState);
          quadtree.render(frameState);
          quadtree.endFrame(frameState);

          // The lookAtTile should still be rendered, not it's parent.
          expect(quadtree._tilesToRender).toContain(lookAtTile);
          expect(quadtree._tilesToRender).not.toContain(lookAtTile.parent);

          return process(quadtree, function () {
            // Eventually the parent should be rendered instead.
            const parentRendered =
              quadtree._tilesToRender.indexOf(lookAtTile.parent) >= 0;
            const continueProcessing = !parentRendered;
            return continueProcessing;
          });
        })
        .then(function () {
          expect(quadtree._tilesToRender).not.toContain(lookAtTile);
          expect(quadtree._tilesToRender).toContain(lookAtTile.parent);
        });
    });

    it("renders a fill for a newly-visible tile", function () {
      // Mark all tiles through level 2 as available.
      rootTiles.forEach(function (tile) {
        // level 0 tile
        mockTerrain
          .willBeAvailable(tile)
          .requestTileGeometryWillSucceed(tile)
          .createMeshWillSucceed(tile);

        tile.children.forEach(function (tile) {
          // level 1 tile
          mockTerrain
            .willBeAvailable(tile)
            .requestTileGeometryWillSucceed(tile)
            .createMeshWillSucceed(tile);

          tile.children.forEach(function (tile) {
            // level 2 tile
            mockTerrain
              .willBeAvailable(tile)
              .requestTileGeometryWillSucceed(tile)
              .createMeshWillSucceed(tile);
          });
        });
      });

      quadtree.preloadAncestors = false;

      const visibleTile = rootTiles[0].southwestChild.northeastChild;
      const notVisibleTile = rootTiles[0].southwestChild.northwestChild;

      frameState.cullingVolume.computeVisibility.and.callFake(
        function (boundingVolume) {
          if (!defined(visibleTile.data)) {
            return Intersect.INTERSECTING;
          }

          if (
            boundingVolume ===
            visibleTile.data.tileBoundingRegion.boundingVolume
          ) {
            return Intersect.INTERSECTING;
          } else if (
            boundingVolume ===
            notVisibleTile.data.tileBoundingRegion.boundingVolume
          ) {
            return Intersect.OUTSIDE;
          }
          return Intersect.INTERSECTING;
        },
      );

      // Look down at the center of the visible tile.
      setCameraPosition(
        quadtree,
        frameState,
        Rectangle.center(visibleTile.rectangle),
        visibleTile.level,
      );

      spyOn(mockTerrain, "requestTileGeometry").and.callThrough();

      return process(quadtree, function () {
        // Process until the visibleTile is rendered.
        const visibleTileRendered =
          quadtree._tilesToRender.indexOf(visibleTile) >= 0;
        const continueProcessing = !visibleTileRendered;
        return continueProcessing;
      }).then(function () {
        expect(quadtree._tilesToRender).not.toContain(notVisibleTile);

        // Now treat the not-visible-tile as visible.
        frameState.cullingVolume.computeVisibility.and.returnValue(
          Intersect.INTERSECTING,
        );

        // Select new tiles
        quadtree.beginFrame(frameState);
        quadtree.render(frameState);
        quadtree.endFrame(frameState);

        // The notVisibleTile should be rendered as a fill.
        expect(quadtree._tilesToRender).toContain(visibleTile);
        expect(quadtree._tilesToRender).toContain(notVisibleTile);
        expect(notVisibleTile.data.fill).toBeDefined();
        expect(notVisibleTile.data.vertexArray).toBeUndefined();
      });
    });
  });

  describe(
    "with mock tile provider",
    function () {
      let scene;

      beforeAll(function () {
        scene = createScene();
        scene.render();
      });

      afterAll(function () {
        scene.destroyForSpecs();
      });

      function createSpyTileProvider() {
        const result = jasmine.createSpyObj("tileProvider", [
          "getQuadtree",
          "setQuadtree",
          "getReady",
          "getTilingScheme",
          "getErrorEvent",
          "initialize",
          "updateImagery",
          "beginUpdate",
          "endUpdate",
          "getLevelMaximumGeometricError",
          "loadTile",
          "computeTileVisibility",
          "showTileThisFrame",
          "computeDistanceToTile",
          "canRefine",
          "isDestroyed",
          "destroy",
        ]);

        Object.defineProperties(result, {
          quadtree: {
            get: result.getQuadtree,
            set: result.setQuadtree,
          },
          tilingScheme: {
            get: result.getTilingScheme,
          },
          errorEvent: {
            get: result.getErrorEvent,
          },
        });

        const tilingScheme = new GeographicTilingScheme();
        result.getTilingScheme.and.returnValue(tilingScheme);

        result.canRefine.and.callFake(function (tile) {
          return tile.renderable;
        });

        return result;
      }

      it("calls initialize, beginUpdate, loadTile, and endUpdate", function () {
        const tileProvider = createSpyTileProvider();
        tileProvider.getReady.and.returnValue(true);

        const quadtree = new QuadtreePrimitive({
          tileProvider: tileProvider,
        });

        // determine what tiles to load
        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        // load tiles
        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        expect(tileProvider.initialize).toHaveBeenCalled();
        expect(tileProvider.beginUpdate).toHaveBeenCalled();
        expect(tileProvider.loadTile).toHaveBeenCalled();
        expect(tileProvider.endUpdate).toHaveBeenCalled();
      });

      it("shows the root tiles when they are ready and visible", function () {
        const tileProvider = createSpyTileProvider();
        tileProvider.getReady.and.returnValue(true);
        tileProvider.computeTileVisibility.and.returnValue(Visibility.FULL);
        tileProvider.loadTile.and.callFake(function (frameState, tile) {
          tile.renderable = true;
        });

        const quadtree = new QuadtreePrimitive({
          tileProvider: tileProvider,
        });

        // determine what tiles to load
        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        // load tiles
        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        expect(tileProvider.showTileThisFrame).toHaveBeenCalled();
      });

      it("stops loading a tile that moves to the DONE state", function () {
        const tileProvider = createSpyTileProvider();
        tileProvider.getReady.and.returnValue(true);
        tileProvider.computeTileVisibility.and.returnValue(Visibility.FULL);

        let calls = 0;
        tileProvider.loadTile.and.callFake(function (frameState, tile) {
          ++calls;
          tile.state = QuadtreeTileLoadState.DONE;
        });

        const quadtree = new QuadtreePrimitive({
          tileProvider: tileProvider,
        });

        // determine what tiles to load
        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        // load tiles
        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        expect(calls).toBe(2);

        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        expect(calls).toBe(2);
      });

      it("tileLoadProgressEvent is raised when tile loaded and when new children discovered", function () {
        const eventHelper = new EventHelper();

        const tileProvider = createSpyTileProvider();
        tileProvider.getReady.and.returnValue(true);
        tileProvider.computeTileVisibility.and.returnValue(Visibility.FULL);

        const quadtree = new QuadtreePrimitive({
          tileProvider: tileProvider,
        });

        const progressEventSpy = jasmine.createSpy("progressEventSpy");
        eventHelper.add(quadtree.tileLoadProgressEvent, progressEventSpy);

        // Initial update to get the zero-level tiles set up.
        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        // load zero-level tiles
        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        quadtree.update(scene.frameState);

        scene.renderForSpecs();

        // There will now be two zero-level tiles in the load queue.
        expect(progressEventSpy.calls.mostRecent().args[0]).toEqual(2);

        // Change one to loaded and update again
        quadtree._levelZeroTiles[0].state = QuadtreeTileLoadState.DONE;
        quadtree._levelZeroTiles[1].state = QuadtreeTileLoadState.LOADING;

        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        quadtree.update(scene.frameState);

        scene.renderForSpecs();

        // Now there should only be one left in the update queue
        expect(progressEventSpy.calls.mostRecent().args[0]).toEqual(1);

        // Simulate the second zero-level child having loaded with two children.
        quadtree._levelZeroTiles[1].state = QuadtreeTileLoadState.DONE;
        quadtree._levelZeroTiles[1].renderable = true;

        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        quadtree.update(scene.frameState);

        scene.renderForSpecs();

        // Now that tile's four children should be in the load queue.
        expect(progressEventSpy.calls.mostRecent().args[0]).toEqual(4);
      });

      it("forEachLoadedTile does not enumerate tiles in the START state", function () {
        const tileProvider = createSpyTileProvider();
        tileProvider.getReady.and.returnValue(true);
        tileProvider.computeTileVisibility.and.returnValue(Visibility.FULL);
        tileProvider.computeDistanceToTile.and.returnValue(1e-15);

        // Load the root tiles.
        tileProvider.loadTile.and.callFake(function (frameState, tile) {
          tile.state = QuadtreeTileLoadState.DONE;
          tile.renderable = true;
        });

        const quadtree = new QuadtreePrimitive({
          tileProvider: tileProvider,
        });

        // determine what tiles to load
        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        // load tiles
        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        // Don't load further tiles.
        tileProvider.loadTile.and.callFake(function (frameState, tile) {
          tile.state = QuadtreeTileLoadState.START;
        });

        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        quadtree.forEachLoadedTile(function (tile) {
          expect(tile.state).not.toBe(QuadtreeTileLoadState.START);
        });
      });

      it("add and remove callbacks to tiles", function () {
        const tileProvider = createSpyTileProvider();
        tileProvider.getReady.and.returnValue(true);
        tileProvider.computeTileVisibility.and.returnValue(Visibility.FULL);
        tileProvider.computeDistanceToTile.and.returnValue(1e-15);

        // Load the root tiles.
        tileProvider.loadTile.and.callFake(function (frameState, tile) {
          tile.state = QuadtreeTileLoadState.DONE;
          tile.renderable = true;
          tile.data = {
            pick: function () {
              return undefined;
            },
          };
        });

        const quadtree = new QuadtreePrimitive({
          tileProvider: tileProvider,
        });

        const removeFunc = quadtree.updateHeight(
          Cartographic.fromDegrees(-72.0, 40.0),
          function (position) {},
        );

        // determine what tiles to load
        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        ++scene.frameState.frameNumber;

        // load tiles
        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        let addedCallback = false;
        quadtree.forEachLoadedTile(function (tile) {
          addedCallback = addedCallback || tile.customData.size > 0;
        });

        expect(addedCallback).toEqual(true);

        removeFunc();

        ++scene.frameState.frameNumber;

        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        let removedCallback = true;
        quadtree.forEachLoadedTile(function (tile) {
          removedCallback = removedCallback && tile.customData.size === 0;
        });

        expect(removedCallback).toEqual(true);
      });

      it("updates heights", function () {
        const tileProvider = createSpyTileProvider();
        tileProvider.getReady.and.returnValue(true);
        tileProvider.computeTileVisibility.and.returnValue(Visibility.FULL);
        tileProvider.computeDistanceToTile.and.returnValue(1e-15);

        tileProvider.terrainProvider = {
          getTileDataAvailable: function () {
            return true;
          },
        };

        const positionCarto = Cartographic.fromDegrees(-72.0, 40.0, 0);
        const updatedPositionCarto = Cartographic.fromDegrees(-72.0, 40.0, 100);
        const position = Cartographic.toCartesian(positionCarto);
        const updatedPosition = Cartographic.toCartesian(updatedPositionCarto);
        // variables for results
        const positionRes = new Cartographic();
        const updatedPositionRes = new Cartographic();
        let currentPosition = position;
        let currentPositionRes = positionRes;

        // Load the root tiles.
        tileProvider.loadTile.and.callFake(function (frameState, tile) {
          tile.state = QuadtreeTileLoadState.DONE;
          tile.renderable = true;
          tile.data = {
            pick: function () {
              return currentPosition;
            },
            mesh: {},
          };
        });

        const quadtree = new QuadtreePrimitive({
          tileProvider: tileProvider,
        });

        quadtree.updateHeight(
          Cartographic.fromDegrees(-72.0, 40.0),
          function (p) {
            // p is a Cartographic position
            Cartographic.clone(p, currentPositionRes);
          },
        );

        // determine what tiles to load
        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        // load tiles
        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        expectCartographicToEqualEpsilon(
          positionRes,
          positionCarto,
          CesiumMath.EPSILON10,
        );

        currentPosition = updatedPosition;
        currentPositionRes = updatedPositionRes;

        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        expectCartographicToEqualEpsilon(
          updatedPositionRes,
          updatedPositionCarto,
          CesiumMath.EPSILON10,
        );
      });

      it("uses tiles position caching in update heights", function () {
        const tileProvider = createSpyTileProvider();
        tileProvider.getReady.and.returnValue(true);
        tileProvider.computeTileVisibility.and.returnValue(Visibility.FULL);
        tileProvider.computeDistanceToTile.and.returnValue(1e-15);

        tileProvider.terrainProvider = {
          getTileDataAvailable: function () {
            return true;
          },
        };

        // Dummy positions
        const computedPosition = new Cartesian3(1000, 2000, 3000);
        const currentPosition = computedPosition;

        // Create a Map to count how many times the tile's pick function is called for each tile level.
        const pickCounters = new Map();

        // Load the root tiles.
        tileProvider.loadTile.and.callFake(function (frameState, tile) {
          tile.state = QuadtreeTileLoadState.DONE;
          tile.renderable = true;
          tile.data = {
            // The pick function simulates computing a clamped position.
            // Each call increments the counter.
            pick: function () {
              // Initialize the counter for this tile's level if not already set.
              if (!pickCounters.has(tile.level)) {
                pickCounters.set(tile.level, 0);
              }
              const count = pickCounters.get(tile.level);
              const pickPosition = currentPosition;
              pickCounters.set(tile.level, count + 1);
              return pickPosition;
            },
            mesh: {},
          };
        });

        const quadtree = new QuadtreePrimitive({
          tileProvider: tileProvider,
        });

        // Create two nearly identical cartographic positions (in degrees)
        const carto1 = Cartographic.fromDegrees(-72.0, 40.0);
        // Slightly offset cartographic coordinates (within the rounding tolerance)
        const carto2 = Cartographic.fromDegrees(
          -72.0 + 0.000001,
          40.0 + 0.000001,
        );

        // Variables to store results from the callbacks
        const position1 = new Cartographic();
        const position2 = new Cartographic();

        // Install two height update callbacks with near-identical positions.
        quadtree.updateHeight(carto1, function (p) {
          Cartographic.clone(p, position1);
        });
        quadtree.updateHeight(carto2, function (p) {
          Cartographic.clone(p, position2);
        });

        // Process a few render cycles to trigger height updates and cache usage.
        for (let i = 0; i < 3; ++i) {
          quadtree.update(scene.frameState);
          quadtree.beginFrame(scene.frameState);
          quadtree.render(scene.frameState);
          quadtree.endFrame(scene.frameState);
        }

        // Verify that for each tile level recorded in pickCounters, the pick function was called only once.
        pickCounters.forEach((count, level) => {
          expect(count).toEqual(1);
        });

        // Verify that both callbacks produced the same computed position (indicating a cache hit).
        expect(position1).toEqual(position2);
      });

      it("position cache stores a distinct cartographic per entry to prevent unintended mutation", function () {
        // Previously, every pick() inside `updateHeights` passed the same module-level `scratchPosition`,
        // so every cached entry ended up aliasing a single shared object.
        // The next pick() mutated every prior entry across every tile.
        // Observable symptom is clamped billboards jumping to heights from neighbouring tiles
        // (CesiumGS/cesium#12602).

        // The pick result is converted to a mode-independent cartographic before caching.
        // We drive two `updateHeight` registrations whose picks return different positions,
        // then assert that every cached cartographic is a distinct object
        // AND that none of them were mutated to match the last pick after the fact.
        // Prior to fix, all cache entries would reference the same object, i.e. the final pick.

        const tileProvider = createSpyTileProvider();
        tileProvider.getReady.and.returnValue(true);
        tileProvider.computeTileVisibility.and.returnValue(Visibility.FULL);
        tileProvider.computeDistanceToTile.and.returnValue(1e-15);

        tileProvider.terrainProvider = {
          getTileDataAvailable: function () {
            return true;
          },
        };

        // Realistic surface ECEF positions so `cartesianToCartographic` succeeds.
        const positionA = Cartesian3.fromDegrees(-72.0, 40.0, 100.0);
        const positionB = Cartesian3.fromDegrees(10.0, -20.0, 250.0);
        const ellipsoid = Ellipsoid.WGS84;
        const cartoA = ellipsoid.cartesianToCartographic(positionA);
        const cartoB = ellipsoid.cartesianToCartographic(positionB);
        let pickCount = 0;

        tileProvider.loadTile.and.callFake(function (frameState, tile) {
          tile.state = QuadtreeTileLoadState.DONE;
          tile.renderable = true;
          tile.data = {
            // Match GlobeSurfaceTile.pick: write into the caller's scratch and return the scratch.
            // Alternate which cartesian is written so successive picks produce distinct results.
            pick: function (ray, mode, projection, cullBackFaces, result) {
              pickCount += 1;
              const src = pickCount % 2 === 1 ? positionA : positionB;
              return Cartesian3.clone(src, result);
            },
            mesh: {},
          };
        });

        const quadtree = new QuadtreePrimitive({
          tileProvider: tileProvider,
        });

        // Capture every value passed to setPositionCacheEntry.
        const setPositionSpy = spyOn(
          QuadtreeTile.prototype,
          "setPositionCacheEntry",
        ).and.callThrough();

        // Install two height update callbacks at clearly-different locations
        // so the tile picks land in different cache entries.
        quadtree.updateHeight(
          Cartographic.fromDegrees(-72.0, 40.0),
          function () {},
        );
        quadtree.updateHeight(
          Cartographic.fromDegrees(10.0, -20.0),
          function () {},
        );

        // Process a few render cycles to trigger height updates and cache usage.
        for (let i = 0; i < 3; ++i) {
          // Advance the frame so tile selection reruns; selection keys off
          // `frameState.frameNumber` via `_lastSelectionFrameNumber` /
          // `_lastSelectionResultFrame` and short-circuits on the same frame.
          ++scene.frameState.frameNumber;
          quadtree.update(scene.frameState);
          quadtree.beginFrame(scene.frameState);
          quadtree.render(scene.frameState);
          quadtree.endFrame(scene.frameState);
        }

        const storedValues = setPositionSpy.calls
          .allArgs()
          .map((args) => args[2]);

        // The test only makes sense if both picks ran and at least two distinct positions were cached.
        expect(pickCount).toBeGreaterThanOrEqual(2);
        expect(storedValues.length).toBeGreaterThanOrEqual(2);

        // Every stored value must be a distinct object instance.
        // With the alias bug, two stored entries would reference the same scratch.
        const uniqueRefs = new Set(storedValues);
        expect(uniqueRefs.size).toBe(storedValues.length);

        // The stored cartographics must equal the values pick() produced at the time they
        // were cached. With the bug, every entry would now equal whichever was cached last.
        const hasPositionA = storedValues.some((v) =>
          Cartographic.equalsEpsilon(v, cartoA, CesiumMath.EPSILON10),
        );
        const hasPositionB = storedValues.some((v) =>
          Cartographic.equalsEpsilon(v, cartoB, CesiumMath.EPSILON10),
        );
        expect(hasPositionA).toBe(true);
        expect(hasPositionB).toBe(true);
      });

      it("unprojects the pick result to a cartographic in 2D and Columbus View", function () {
        // In 2D and Columbus View, GlobeSurfaceTile.pick returns the hit in the
        // projected map frame (swizzled to (height, easting, northing)), not
        // ECEF. updateHeights must un-swizzle and unproject that back into a
        // cartographic for the callback; running cartesianToCartographic on the
        // projected point (as the code once did) would yield a garbage position.
        const projection = scene.mapProjection;
        const originalMode = scene.frameState.mode;

        [SceneMode.SCENE2D, SceneMode.COLUMBUS_VIEW].forEach(function (mode) {
          const tileProvider = createSpyTileProvider();
          tileProvider.getReady.and.returnValue(true);
          tileProvider.computeTileVisibility.and.returnValue(Visibility.FULL);
          tileProvider.computeDistanceToTile.and.returnValue(1e-15);
          tileProvider.terrainProvider = {
            getTileDataAvailable: function () {
              return true;
            },
          };

          // The terrain point the pick "finds" at the registered location.
          const expected = Cartographic.fromDegrees(-72.0, 40.0, 123.0);

          // Reproduce a GlobeSurfaceTile.pick result in the current mode's frame:
          // project to (easting, northing, height), then swizzle to (height, easting, northing).
          const projected = projection.project(expected);
          const pickInModeFrame = new Cartesian3(
            projected.z,
            projected.x,
            projected.y,
          );

          tileProvider.loadTile.and.callFake(function (frameState, tile) {
            tile.state = QuadtreeTileLoadState.DONE;
            tile.renderable = true;
            tile.data = {
              pick: function (
                ray,
                pickMode,
                pickProjection,
                cullBackFaces,
                result,
              ) {
                return Cartesian3.clone(pickInModeFrame, result);
              },
              mesh: {},
            };
          });

          const quadtree = new QuadtreePrimitive({
            tileProvider: tileProvider,
          });

          let received;
          quadtree.updateHeight(
            Cartographic.fromDegrees(-72.0, 40.0),
            function (carto) {
              received = Cartographic.clone(carto, received);
            },
          );

          scene.frameState.mode = mode;
          try {
            for (let i = 0; i < 3; ++i) {
              // Advance the frame so tile selection reruns each cycle.
              ++scene.frameState.frameNumber;
              quadtree.update(scene.frameState);
              quadtree.beginFrame(scene.frameState);
              quadtree.render(scene.frameState);
              quadtree.endFrame(scene.frameState);
            }
          } finally {
            scene.frameState.mode = originalMode;
          }

          // The callback must receive the true cartographic (mode-independent),
          // not cartesianToCartographic of the projected point.
          expect(received).toBeDefined();
          expect(
            Cartographic.equalsEpsilon(received, expected, CesiumMath.EPSILON7),
          ).toBe(true);
        });
      });

      it("gives correct priority to tile loads", function () {
        const tileProvider = createSpyTileProvider();
        tileProvider.getReady.and.returnValue(true);
        tileProvider.computeTileVisibility.and.returnValue(Visibility.FULL);

        const quadtree = new QuadtreePrimitive({
          tileProvider: tileProvider,
        });

        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        // The root tiles should be in the high priority load queue
        expect(quadtree._tileLoadQueueHigh.length).toBe(2);
        expect(quadtree._tileLoadQueueHigh).toContain(
          quadtree._levelZeroTiles[0],
        );
        expect(quadtree._tileLoadQueueHigh).toContain(
          quadtree._levelZeroTiles[1],
        );
        expect(quadtree._tileLoadQueueMedium.length).toBe(0);
        expect(quadtree._tileLoadQueueLow.length).toBe(0);

        // Mark the first root tile renderable (but not done loading)
        quadtree._levelZeroTiles[0].renderable = true;

        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        // That root tile should now load with low priority while its children should load with high.
        expect(quadtree._tileLoadQueueHigh.length).toBe(5);
        expect(quadtree._tileLoadQueueHigh).toContain(
          quadtree._levelZeroTiles[1],
        );
        expect(quadtree._tileLoadQueueHigh).toContain(
          quadtree._levelZeroTiles[0].children[0],
        );
        expect(quadtree._tileLoadQueueHigh).toContain(
          quadtree._levelZeroTiles[0].children[1],
        );
        expect(quadtree._tileLoadQueueHigh).toContain(
          quadtree._levelZeroTiles[0].children[2],
        );
        expect(quadtree._tileLoadQueueHigh).toContain(
          quadtree._levelZeroTiles[0].children[3],
        );
        expect(quadtree._tileLoadQueueMedium.length).toBe(0);
        expect(quadtree._tileLoadQueueLow.length).toBe(1);
        expect(quadtree._tileLoadQueueLow).toContain(
          quadtree._levelZeroTiles[0],
        );

        // Mark the children of that root tile renderable too, so we can refine it
        quadtree._levelZeroTiles[0].children[0].renderable = true;
        quadtree._levelZeroTiles[0].children[1].renderable = true;
        quadtree._levelZeroTiles[0].children[2].renderable = true;
        quadtree._levelZeroTiles[0].children[3].renderable = true;

        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        expect(quadtree._tileLoadQueueHigh.length).toBe(17); // levelZeroTiles[1] plus levelZeroTiles[0]'s 16 grandchildren
        expect(quadtree._tileLoadQueueHigh).toContain(
          quadtree._levelZeroTiles[1],
        );
        expect(quadtree._tileLoadQueueHigh).toContain(
          quadtree._levelZeroTiles[0].children[0].children[0],
        );
        expect(quadtree._tileLoadQueueHigh).toContain(
          quadtree._levelZeroTiles[0].children[0].children[1],
        );
        expect(quadtree._tileLoadQueueHigh).toContain(
          quadtree._levelZeroTiles[0].children[0].children[2],
        );
        expect(quadtree._tileLoadQueueHigh).toContain(
          quadtree._levelZeroTiles[0].children[0].children[3],
        );
        expect(quadtree._tileLoadQueueMedium.length).toBe(0);
        expect(quadtree._tileLoadQueueLow.length).toBe(5);
        expect(quadtree._tileLoadQueueLow).toContain(
          quadtree._levelZeroTiles[0],
        );
        expect(quadtree._tileLoadQueueLow).toContain(
          quadtree._levelZeroTiles[0].children[0],
        );
        expect(quadtree._tileLoadQueueLow).toContain(
          quadtree._levelZeroTiles[0].children[1],
        );
        expect(quadtree._tileLoadQueueLow).toContain(
          quadtree._levelZeroTiles[0].children[2],
        );
        expect(quadtree._tileLoadQueueLow).toContain(
          quadtree._levelZeroTiles[0].children[3],
        );

        // Mark the children of levelZeroTiles[0] upsampled
        quadtree._levelZeroTiles[0].children[0].upsampledFromParent = true;
        quadtree._levelZeroTiles[0].children[1].upsampledFromParent = true;
        quadtree._levelZeroTiles[0].children[2].upsampledFromParent = true;
        quadtree._levelZeroTiles[0].children[3].upsampledFromParent = true;

        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        // levelZeroTiles[0] should move to medium priority.
        expect(quadtree._tileLoadQueueHigh.length).toBe(1);
        expect(quadtree._tileLoadQueueHigh).toContain(
          quadtree._levelZeroTiles[1],
        );
        expect(quadtree._tileLoadQueueMedium.length).toBe(1);
        expect(quadtree._tileLoadQueueMedium).toContain(
          quadtree._levelZeroTiles[0],
        );
        expect(quadtree._tileLoadQueueLow.length).toBe(0);
      });

      it("renders tiles in approximate near-to-far order", function () {
        const tileProvider = createSpyTileProvider();
        tileProvider.getReady.and.returnValue(true);
        tileProvider.computeTileVisibility.and.returnValue(Visibility.FULL);

        const quadtree = new QuadtreePrimitive({
          tileProvider: tileProvider,
        });

        tileProvider.loadTile.and.callFake(function (frameState, tile) {
          if (tile.level <= 1) {
            tile.state = QuadtreeTileLoadState.DONE;
            tile.renderable = true;
          }
        });

        scene.camera.setView({
          destination: Cartesian3.fromDegrees(1.0, 1.0, 15000.0),
        });
        scene.camera.update(scene.mode);

        return pollToPromise(function () {
          quadtree.update(scene.frameState);
          quadtree.beginFrame(scene.frameState);
          quadtree.render(scene.frameState);
          quadtree.endFrame(scene.frameState);

          return (
            quadtree._tilesToRender.filter(function (tile) {
              return tile.level === 1;
            }).length === 8
          );
        }).then(function () {
          quadtree.update(scene.frameState);
          quadtree.beginFrame(scene.frameState);
          quadtree.render(scene.frameState);
          quadtree.endFrame(scene.frameState);

          // Rendered tiles:
          // +----+----+----+----+
          // |w.nw|w.ne|e.nw|e.ne|
          // +----+----+----+----+
          // |w.sw|w.se|e.sw|e.se|
          // +----+----+----+----+
          // camera is located in e.nw (east.northwestChild)

          const west = quadtree._levelZeroTiles.filter(function (tile) {
            return tile.x === 0;
          })[0];
          const east = quadtree._levelZeroTiles.filter(function (tile) {
            return tile.x === 1;
          })[0];
          expect(quadtree._tilesToRender[0]).toBe(east.northwestChild);
          expect(
            quadtree._tilesToRender[1] === east.southwestChild ||
              quadtree._tilesToRender[1] === east.northeastChild,
          ).toBe(true);
          expect(
            quadtree._tilesToRender[2] === east.southwestChild ||
              quadtree._tilesToRender[2] === east.northeastChild,
          ).toBe(true);
          expect(quadtree._tilesToRender[3]).toBe(east.southeastChild);
          expect(quadtree._tilesToRender[4]).toBe(west.northeastChild);
          expect(
            quadtree._tilesToRender[5] === west.northwestChild ||
              quadtree._tilesToRender[5] === west.southeastChild,
          ).toBe(true);
          expect(
            quadtree._tilesToRender[6] === west.northwestChild ||
              quadtree._tilesToRender[6] === west.southeastChild,
          ).toBe(true);
          expect(quadtree._tilesToRender[7]).toBe(west.southwestChild);
        });
      });

      it("accumulates rendered tiles across multiple render calls in one frame", function () {
        const tileProvider = createSpyTileProvider();
        tileProvider.getReady.and.returnValue(true);
        tileProvider.computeTileVisibility.and.returnValue(Visibility.FULL);
        tileProvider.computeDistanceToTile.and.returnValue(1e-15);

        // Load the root tiles.
        tileProvider.loadTile.and.callFake(function (frameState, tile) {
          tile.state = QuadtreeTileLoadState.DONE;
          tile.renderable = true;
          tile.data = {
            pick: function () {
              return undefined;
            },
          };
        });

        // Prevent refinement for the first render so only root tiles are selected.
        tileProvider.canRefine.and.returnValue(false);

        const quadtree = new QuadtreePrimitive({
          tileProvider: tileProvider,
        });

        // Perform the normal two-phase updates so root tiles are actually loaded.
        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        quadtree.update(scene.frameState);
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);
        quadtree.endFrame(scene.frameState);

        // Now start a single frame and call render() twice before ending the frame.
        quadtree.beginFrame(scene.frameState);
        quadtree.render(scene.frameState);

        const firstCount = quadtree._tilesRenderedThisFrame.size;
        expect(firstCount).toBeGreaterThan(0);

        // Allow refinement and make the children of the first root tile renderable so the second render call will select additional, unique tiles.
        tileProvider.canRefine.and.callFake(function (tile) {
          return tile.renderable;
        });
        const firstRoot = quadtree._levelZeroTiles[0];
        firstRoot.children.forEach(function (child) {
          child.state = QuadtreeTileLoadState.DONE;
          child.renderable = true;
          child.data = {
            pick: function () {
              return undefined;
            },
          };
        });

        // Second render call in the same frame (should add unique tiles)
        quadtree.render(scene.frameState);
        const secondCount = quadtree._tilesRenderedThisFrame.size;

        expect(secondCount).toBeGreaterThan(firstCount);
        quadtree.endFrame(scene.frameState);
      });
    },
    "WebGL",
  );

  // Sets the camera to look at a given cartographic position from a distance
  // that will produce a screen-space error at that position that will refine to
  // a given tile level and no further.
  function setCameraPosition(quadtree, frameState, position, level) {
    const camera = frameState.camera;
    const geometricError =
      quadtree.tileProvider.getLevelMaximumGeometricError(level);
    const sse = quadtree.maximumScreenSpaceError * 0.8;
    const sseDenominator = camera.frustum.sseDenominator;
    const height = frameState.context.drawingBufferHeight;

    const distance = (geometricError * height) / (sse * sseDenominator);
    const cartesian = Ellipsoid.WGS84.cartographicToCartesian(position);
    camera.lookAt(cartesian, new Cartesian3(0.0, 0.0, distance));
  }
});
