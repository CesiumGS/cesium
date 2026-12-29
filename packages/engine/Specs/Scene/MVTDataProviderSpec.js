import {
  BufferPoint,
  BufferPolygon,
  BufferPolyline,
  Empty3DTileContent,
  FeatureLayerCollection,
  MVTDataProvider,
  RuntimeError,
  Math as CesiumMath,
  Rectangle,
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

    it("transfers native collections and binds equal IDs within each source layer", async function () {
      function layer(name) {
        const bytes = [
          ...encodeString(1, name),
          ...encodeString(3, "key"),
          ...encodeBytes(4, encodeString(1, "shared")),
        ];
        function add(type, commands) {
          bytes.push(
            ...encodeBytes(2, [
              ...encodeBytes(2, [0, 0]),
              ...encodeUInt(3, type),
              ...encodeBytes(4, commands),
            ]),
          );
        }
        add(1, [9, 2, 2]);
        add(2, [9, 2, 2, 10, 16, 16]);
        // Clockwise exterior, counter-clockwise hole in tile coordinates.
        add(
          3,
          [
            9, 0, 0, 26, 80, 0, 0, 80, 79, 0, 15, 9, 20, 59, 26, 0, 40, 40, 0,
            0, 39, 15,
          ],
        );
        return [...bytes, ...encodeUInt(5, 4096), ...encodeUInt(15, 2)];
      }
      const provider = Object.create(MVTDataProvider.prototype);
      provider._featureIdProperty = "key";
      const codec = provider._createCodec();
      const tileset = { _featureLayers: new FeatureLayerCollection() };
      const resource = new Resource("https://example.invalid/1/0/0.pbf");
      const content = await codec.createContent(
        tileset,
        {},
        resource,
        encodeTile([layer("a"), layer("b")]),
      );
      expect(content._collections.length).toBe(6);
      expect(content.batchTableByteLength).toBeGreaterThan(0);
      for (let i = 0; i < 2; i++) {
        const feature = content.getFeature(i, 0);
        expect(feature.getProperty("key")).toBe("shared");
        expect(feature.featureLayer.name).toBe(i === 0 ? "a" : "b");
        const [points, lines, polygons] = content._collections.slice(i * 3);
        expect(points.get(0, new BufferPoint()).pickObject).toBe(feature);
        expect(lines.get(0, new BufferPolyline()).pickObject).toBe(feature);
        expect(polygons.get(0, new BufferPolygon()).pickObject).toBe(feature);
        expect(polygons.holeCount).toBe(1);
        expect(polygons.triangleCount).toBe(8);
        feature.show = false;
        expect(lines.get(0, new BufferPolyline()).show).toBe(false);
      }
      content.destroy();
      expect(content.isDestroyed()).toBe(true);
    });

    it("preserves MVT column types and missing values across sparse features", async function () {
      const layer = [
        ...encodeString(1, "places"),
        ...encodeString(3, "label"),
        ...encodeString(3, "population"),
        ...encodeString(3, "visible"),
        ...encodeString(3, "mixed"),
        ...encodeBytes(4, encodeString(1, "town")),
        ...encodeBytes(4, encodeUInt(5, 7)),
        ...encodeBytes(4, encodeUInt(7, 1)),
      ];
      for (const tags of [
        [0, 0, 1, 1, 2, 2, 3, 1],
        [3, 0],
      ]) {
        layer.push(
          ...encodeBytes(2, [
            ...encodeBytes(2, tags),
            ...encodeUInt(3, 1),
            ...encodeBytes(4, [9, 2, 2]),
          ]),
        );
      }
      const codec = Object.create(MVTDataProvider.prototype)._createCodec();
      const content = await codec.createContent(
        { _featureLayers: new FeatureLayerCollection() },
        {},
        new Resource("https://example.invalid/1/0/0.pbf"),
        encodeTile([layer]),
      );
      const first = content.getFeature(0, 0);
      const second = content.getFeature(1, 0);
      expect(first.getProperty("mixed")).toBe("7");
      expect(second.getProperty("mixed")).toBe("town");
      expect(second.getPropertyIds()).toEqual(first.getPropertyIds());
      expect(second.hasProperty("population")).toBe(true);
      expect(second.getProperty("population")).toBeNaN();
      expect(second.getProperty("visible")).toBe(false);
      expect(second.getProperty("label")).toBe("");
      expect(second.hasProperty("unknown")).toBe(false);
      expect(second.getProperty("unknown")).toBeUndefined();
      content.destroy();
    });

    it("distinguishes empty, undrawable and malformed worker results", async function () {
      const codec = Object.create(MVTDataProvider.prototype)._createCodec();
      const tileset = { _featureLayers: new FeatureLayerCollection() };
      const resource = new Resource("https://example.invalid/1/0/0.pbf");
      const create = (bytes) =>
        codec.createContent(tileset, {}, resource, bytes);
      await expectAsync(
        create(new Uint8Array([0x1a, 0xff]).buffer),
      ).toBeRejected();
      const empty = await create(encodeTile([]));
      expect(empty instanceof Empty3DTileContent).toBe(true);
      empty.destroy();
      const invalid = encodeTile([
        [...encodeString(1, "x"), ...encodeBytes(2, encodeUInt(3, 0))],
      ]);
      await expectAsync(create(invalid)).toBeRejectedWithError(
        RuntimeError,
        "Decoded MVT tile did not produce vector buffer content.",
      );
      expect(tileset._featureLayers.length).toBe(0);
    });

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

      const content = provider.tileset.root.children[0].content;
      expect(content.ready).toBe(true);
      expect(content._model).toBeUndefined();
      expect(content.pointsLength).toBe(3);
      expect(
        content._collections.map(
          (collection) => content._collectionFeatureLayers.get(collection).name,
        ),
      ).toEqual(["roads", "water"]);
      expect(added).toEqual(["roads", "water"]);
      expect(provider.featureLayers.length).toBe(2);
      expect(provider.featureLayers.getByName("roads").length).toBe(1);
      expect(provider.featureLayers.getByName("water").length).toBe(1);
      expect(provider.featureLayers.getByName("empty")).toEqual([]);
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
