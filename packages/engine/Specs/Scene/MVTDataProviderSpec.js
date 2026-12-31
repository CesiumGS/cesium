import {
  MVTDataProvider,
  Math as CesiumMath,
  Rectangle,
  RequestErrorEvent,
  Resource,
  WebMercatorTilingScheme,
} from "../../index.js";
import Cesium3DTilesTester from "../../../../Specs/Cesium3DTilesTester.js";
import createScene from "../../../../Specs/createScene.js";

describe(
  "Scene/MVTDataProvider feature layers",
  function () {
    let scene;

    function encodeVarint(value) {
      const bytes = [];
      let n = value >>> 0;
      while (n >= 0x80) {
        bytes.push((n & 0x7f) | 0x80);
        n >>>= 7;
      }
      bytes.push(n);
      return bytes;
    }

    function encodeBytes(fieldNumber, valueBytes) {
      return [
        ...encodeVarint((fieldNumber << 3) | 2),
        ...encodeVarint(valueBytes.length),
        ...valueBytes,
      ];
    }

    function encodeString(fieldNumber, value) {
      return encodeBytes(
        fieldNumber,
        Array.from(value, (c) => c.charCodeAt(0)),
      );
    }

    function encodeUInt(fieldNumber, value) {
      return [...encodeVarint(fieldNumber << 3), ...encodeVarint(value)];
    }

    function encodePointLayer(name, pointCount) {
      const bytes = encodeString(1, name);
      for (let i = 0; i < pointCount; i++) {
        const feature = [
          ...encodeUInt(3, 1), // POINT
          ...encodeBytes(4, [9, 50 + i * 2, 34]), // MoveTo(1)
        ];
        bytes.push(...encodeBytes(2, feature));
      }
      bytes.push(...encodeUInt(5, 4096), ...encodeUInt(15, 2));
      return bytes;
    }

    function encodeTile(layers) {
      const bytes = [];
      for (const layer of layers) {
        bytes.push(...encodeBytes(3, layer));
      }
      return new Uint8Array(bytes).buffer;
    }

    beforeAll(function () {
      scene = createScene();
    });

    afterAll(function () {
      scene.destroyForSpecs();
    });

    afterEach(function () {
      scene.primitives.removeAll();
    });

    it("adds a feature layer for each source layer with features", async function () {
      const provider = await MVTDataProvider.fromUrl(
        "http://example.invalid/{z}/{x}/{y}.mvt",
        { minZoom: 0, maxZoom: 0 },
      );
      // Refines past the content-less root on the 1x1 spec canvas.
      provider.tileset.maximumScreenSpaceError = 0.0;
      const tile = encodeTile([
        encodePointLayer("roads", 2),
        encodePointLayer("water", 1),
        encodePointLayer("empty", 0),
      ]);
      spyOn(Resource._Implementations, "loadWithXhr").and.callFake(
        function (url, responseType, method, data, headers, deferred) {
          deferred.resolve(tile);
        },
      );
      const added = [];
      provider.featureLayers.layerAdded.addEventListener((layer) =>
        added.push(layer.name),
      );

      scene.primitives.add(provider);
      await Cesium3DTilesTester.waitForTilesLoaded(scene, provider.tileset);

      expect(added).toEqual(["roads", "water"]);
      expect(provider.featureLayers.length).toBe(2);
      expect(provider.featureLayers.getByName("roads").length).toBe(1);
      expect(provider.featureLayers.getByName("water").length).toBe(1);
      expect(provider.featureLayers.getByName("empty")).toEqual([]);
    });

    it("shows the other tiles when a tile request fails", async function () {
      const provider = await MVTDataProvider.fromUrl(
        "http://example.invalid/{z}/{x}/{y}.mvt",
        { minZoom: 0, maxZoom: 1 },
      );
      const tileset = provider.tileset;
      tileset.maximumScreenSpaceError = 0.0;
      const tile = encodeTile([encodePointLayer("roads", 1)]);
      spyOn(Resource._Implementations, "loadWithXhr").and.callFake(
        function (url, responseType, method, data, headers, deferred) {
          if (url.includes("/1/0/0.mvt")) {
            deferred.reject(new RequestErrorEvent(500));
          } else {
            deferred.resolve(tile);
          }
        },
      );
      const failedSpy = jasmine.createSpy("tileFailed");
      tileset.tileFailed.addEventListener(failedSpy);

      scene.primitives.add(provider);
      await Cesium3DTilesTester.waitForTilesLoaded(scene, tileset);
      scene.renderForSpecs();

      const level0 = tileset.root.children[0];
      const visibleSiblings = level0.children.filter(
        (child) => child.contentReady && child.isVisible,
      );
      expect(failedSpy).toHaveBeenCalledTimes(1);
      expect(visibleSiblings.length).toBeGreaterThan(0);
      expect(tileset._selectedTiles).toEqual(
        jasmine.arrayWithExactContents(visibleSiblings),
      );
    });
  },
  "WebGL",
);

describe("Scene/MVTDataProvider", function () {
  const url = "https://example.com/tiles/{z}/{x}/{y}.pbf";

  it("creates only the root tile when loaded", async function () {
    const provider = await MVTDataProvider.fromUrl(url, {
      minZoom: 0,
      maxZoom: 14,
    });
    const tileset = provider.tileset;

    expect(tileset.statistics.numberOfTilesTotal).toBe(1);
    expect(tileset.root._children.length).toBe(0);

    provider.destroy();
  });

  it("derives contentless tiles above the minimum zoom level", async function () {
    const provider = await MVTDataProvider.fromUrl(url, {
      minZoom: 2,
      maxZoom: 14,
    });
    const tileset = provider.tileset;

    const level0 = tileset.root.children;
    expect(level0.length).toBe(1);
    expect(level0[0].hasEmptyContent).toBe(true);

    const level1 = level0[0].children;
    expect(level1.length).toBe(4);
    for (const tile of level1) {
      expect(tile.hasEmptyContent).toBe(true);
    }

    const level2 = level1.flatMap((tile) => tile.children);
    expect(level2.length).toBe(16);
    for (const tile of level2) {
      expect(tile._contentResource.url).toMatch(/\/tiles\/2\/\d\/\d\.pbf$/);
      expect(tile._children.length).toBe(0);
    }
    expect(tileset.statistics.numberOfTilesTotal).toBe(22);

    provider.destroy();
  });

  it("does not create minimum zoom tiles before traversal reaches them", async function () {
    const provider = await MVTDataProvider.fromUrl(url, {
      minZoom: 12,
      maxZoom: 14,
    });
    const tileset = provider.tileset;

    expect(tileset.root.children.length).toBe(1);
    expect(tileset.statistics.numberOfTilesTotal).toBe(2);

    provider.destroy();
  });

  it("derives the four children of a tile", async function () {
    const provider = await MVTDataProvider.fromUrl(url, {
      minZoom: 0,
      maxZoom: 14,
    });
    const tileset = provider.tileset;
    const tile = tileset.root.children[0];

    const urls = tile.children.map((child) => child._contentResource.url);
    expect(urls.length).toBe(4);
    expect(urls).toContain("https://example.com/tiles/1/0/0.pbf");
    expect(urls).toContain("https://example.com/tiles/1/1/0.pbf");
    expect(urls).toContain("https://example.com/tiles/1/0/1.pbf");
    expect(urls).toContain("https://example.com/tiles/1/1/1.pbf");
    expect(tileset.statistics.numberOfTilesTotal).toBe(6);

    provider.destroy();
  });

  it("uses Web Mercator rectangles for derived tiles", async function () {
    const provider = await MVTDataProvider.fromUrl(url, {
      minZoom: 2,
      maxZoom: 14,
    });
    const tileset = provider.tileset;
    const tilingScheme = new WebMercatorTilingScheme();

    const tile = tileset.root.children[0].children
      .flatMap((child) => child.children)
      .find((child) => child._contentResource.url.endsWith("/2/0/0.pbf"));
    const rectangle = tile.boundingVolume.rectangle;
    expect(rectangle).toEqualEpsilon(
      tilingScheme.tileXYToRectangle(0, 0, 2),
      CesiumMath.EPSILON10,
    );
    // A split at the latitude midpoint would put this edge at 42.5 degrees.
    expect(CesiumMath.toDegrees(rectangle.south)).toEqualEpsilon(
      66.5133,
      CesiumMath.EPSILON4,
    );

    provider.destroy();
  });

  it("does not derive children below the maximum zoom level", async function () {
    const provider = await MVTDataProvider.fromUrl(url, {
      minZoom: 0,
      maxZoom: 1,
    });
    const tileset = provider.tileset;
    const tile = tileset.root.children[0].children[0];

    expect(tile.geometricError).toBe(0.0);
    expect(tile.children.length).toBe(0);

    provider.destroy();
  });

  it("creates content tiles when minZoom > maxZoom", async function () {
    const provider = await MVTDataProvider.fromUrl(url, {
      minZoom: 2,
      maxZoom: 1,
    });
    const hasContent = (tile) =>
      !tile.hasEmptyContent || tile.children.some(hasContent);

    expect(hasContent(provider.tileset.root)).toBe(true);

    provider.destroy();
  });

  it("derives only the children that intersect the extent", async function () {
    const provider = await MVTDataProvider.fromUrl(url, {
      minZoom: 10,
      maxZoom: 14,
      extent: Rectangle.fromDegrees(-74.1, 40.62, -74.09, 40.63),
    });
    const tileset = provider.tileset;

    let tiles = tileset.root.children;
    for (let level = 0; level < 10; level++) {
      expect(tiles.length).toBe(1);
      tiles = tiles[0].children;
    }
    expect(tiles.length).toBe(1);
    expect(tiles[0]._contentResource.url).toContain("/tiles/10/");
    expect(tiles[0].children.length).toBe(1);

    provider.destroy();
  });
});
