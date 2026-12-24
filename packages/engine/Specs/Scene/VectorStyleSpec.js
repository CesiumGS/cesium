import {
  Cartesian2,
  Cartesian3,
  Color,
  HeadingPitchRange,
  Math as CesiumMath,
} from "@cesium/core";
import {
  BlendOption,
  BufferPoint,
  BufferPointCollection,
  BufferPolylineCollection,
  Camera,
  CircleSymbolizer,
  CircleVectorPrimitive,
  FeatureLayer,
  GeoJsonFeatureLayerProvider,
  ModelSymbolizer,
  ModelVectorPrimitive,
  SceneMode,
  SymbologyLayer,
  VectorStyle,
  VectorStyleRule,
} from "../../index.js";
import createScene from "../../../../Specs/createScene.js";
import pollToPromise from "../../../../Specs/pollToPromise.js";

describe(
  "Scene/VectorStyle",
  () => {
    let scene;
    let collection;

    const position = new Cartesian3(0, -1000, 0);

    beforeAll(function () {
      scene = createScene();
    });

    afterAll(function () {
      scene.destroyForSpecs();
    });

    beforeEach(function () {
      scene.mode = SceneMode.SCENE3D;
      scene.camera = new Camera(scene);
      collection = new BufferPointCollection();
    });

    afterEach(function () {
      scene.primitives.removeAll();
      collection.destroy();
    });

    it("keeps the rules in order", function () {
      const first = new VectorStyleRule({ symbolizers: [] });
      const second = new VectorStyleRule({ symbolizers: [] });
      const style = new VectorStyle({ rules: [first, second] });

      expect(style.rules).toEqual([first, second]);
    });

    it("creates one group per symbology layer, in zIndex then declaration order", function () {
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            condition: "${important}",
            symbologyLayers: [
              new SymbologyLayer({
                name: "poi-icon",
                symbolizers: [
                  new CircleSymbolizer({ radius: 1 }),
                  new CircleSymbolizer({ radius: 2 }),
                ],
              }),
              new SymbologyLayer({
                name: "poi-label",
                zIndex: 1,
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ radius: 3 })],
              }),
            ],
          }),
          new VectorStyleRule({
            symbologyLayers: [
              new SymbologyLayer({
                name: "transit-icon",
                symbolizers: [new CircleSymbolizer({ radius: 4 })],
              }),
              new SymbologyLayer({
                name: "transit-label",
                zIndex: 1,
                symbolizers: [new CircleSymbolizer({ radius: 5 })],
              }),
            ],
          }),
        ],
      });

      const group = style.createPrimitives(collection);

      expect(group.length).toBe(4);
      expect([0, 1, 2, 3].map((i) => group.get(i).name)).toEqual([
        "poi-icon",
        "transit-icon",
        "poi-label",
        "transit-label",
      ]);
      const primitives = group.flatten();
      expect(primitives[0]).toBeInstanceOf(CircleVectorPrimitive);
      expect(primitives.map((primitive) => primitive.radius)).toEqual([
        1, 2, 4, 3, 5,
      ]);
      expect(primitives.map((primitive) => primitive._blendOption)).toEqual([
        BlendOption.OPAQUE_AND_TRANSLUCENT,
        BlendOption.OPAQUE_AND_TRANSLUCENT,
        BlendOption.OPAQUE_AND_TRANSLUCENT,
        BlendOption.OPAQUE,
        BlendOption.OPAQUE_AND_TRANSLUCENT,
      ]);
      expect(primitives.map((primitive) => primitive._zIndex)).toEqual([
        0, 0, 0, 1, 1,
      ]);
      expect(primitives.every((p) => p.collection === collection)).toBe(true);

      group.destroy();
    });

    it("shares one primitive between rules at the same level", function () {
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            condition: "${important}",
            symbolizers: [
              new CircleSymbolizer({ radius: 1, color: Color.RED }),
            ],
          }),
          new VectorStyleRule({
            symbolizers: [
              new CircleSymbolizer({ radius: 2, color: Color.RED }),
            ],
          }),
        ],
      });

      const group = style.createPrimitives(collection);

      expect(group.length).toBe(1);
      const primitives = group.flatten();
      expect(primitives.length).toBe(1);
      expect(primitives[0].radius).toEqual(jasmine.any(Function));
      expect(primitives[0].color).toEqual(Color.RED);

      group.destroy();
    });

    it("merges symbology layers of different rules that share a name", function () {
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            condition: "${type} === 'poi'",
            symbologyLayers: [
              new SymbologyLayer({
                name: "poi-icons",
                symbolizers: [new CircleSymbolizer({ radius: 10 })],
              }),
              new SymbologyLayer({
                name: "labels",
                zIndex: 1,
                symbolizers: [new CircleSymbolizer({ radius: 3 })],
              }),
            ],
          }),
          new VectorStyleRule({
            condition: "${type} === 'transit'",
            symbologyLayers: [
              new SymbologyLayer({
                name: "labels",
                zIndex: 1,
                symbolizers: [new CircleSymbolizer({ radius: 4 })],
              }),
              new SymbologyLayer({
                name: "transit-icons",
                zIndex: 2,
                symbolizers: [new CircleSymbolizer({ radius: 12 })],
              }),
            ],
          }),
        ],
      });

      const group = style.createPrimitives(collection);

      expect([0, 1, 2].map((i) => group.get(i).name)).toEqual([
        "poi-icons",
        "labels",
        "transit-icons",
      ]);
      expect(group.get(1).length).toBe(1);

      group.destroy();
    });

    it("creates no circle primitives for a polyline collection", function () {
      const polylines = new BufferPolylineCollection();
      const style = new VectorStyle({
        rules: [new VectorStyleRule({ symbolizers: [new CircleSymbolizer()] })],
      });

      const group = style.createPrimitives(polylines);

      expect(group.length).toBe(1);
      expect(group.flatten()).toEqual([]);

      group.destroy();
      polylines.destroy();
    });

    it("draws a point with the first rule its feature matches", function () {
      collection.add(
        {
          position,
          pickObject: {
            getPropertyInherited: (name) =>
              name === "type" ? "school" : undefined,
          },
        },
        new BufferPoint(),
      );
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            condition: "${type} === 'school'",
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.LIME })],
              }),
            ],
          }),
          new VectorStyleRule({
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.RED })],
              }),
            ],
          }),
        ],
      });

      scene.primitives.add(style.createPrimitives(collection));

      expect(scene).toRender([0, 255, 0, 255]);
    });

    it("draws a point with a later rule when earlier rules do not match", function () {
      collection.add(
        {
          position,
          pickObject: {
            getPropertyInherited: (name) =>
              name === "type" ? "shop" : undefined,
          },
        },
        new BufferPoint(),
      );
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            condition: "${type} === 'school'",
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.LIME })],
              }),
            ],
          }),
          new VectorStyleRule({
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.RED })],
              }),
            ],
          }),
        ],
      });

      scene.primitives.add(style.createPrimitives(collection));

      expect(scene).toRender([255, 0, 0, 255]);
    });

    it("matches rules again each frame when primitives are drawn outside their group", function () {
      let type = "school";
      collection.add(
        {
          position,
          pickObject: {
            getPropertyInherited: (name) =>
              name === "type" ? type : undefined,
          },
        },
        new BufferPoint(),
      );
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            condition: "${type} === 'school'",
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.LIME })],
              }),
            ],
          }),
          new VectorStyleRule({
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.RED })],
              }),
            ],
          }),
        ],
      });
      const group = style.createPrimitives(collection);
      const primitives = group.flatten();
      for (const primitive of primitives) {
        scene.primitives.add(primitive);
      }
      expect(scene).toRender([0, 255, 0, 255]);

      type = "shop";
      for (const primitive of primitives) {
        primitive.makeStyleDirty();
      }
      expect(scene).toRender([255, 0, 0, 255]);
    });

    it("matches rules again after a pick between a feature change and the next render", function () {
      let type = "school";
      const points = new BufferPointCollection({ allowPicking: true });
      points.add(
        {
          position,
          pickObject: {
            getPropertyInherited: (name) =>
              name === "type" ? type : undefined,
          },
        },
        new BufferPoint(),
      );
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            condition: "${type} === 'school'",
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.LIME })],
              }),
            ],
          }),
          new VectorStyleRule({
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.RED })],
              }),
            ],
          }),
        ],
      });
      const group = scene.primitives.add(style.createPrimitives(points));
      expect(scene).toRender([0, 255, 0, 255]);

      type = "shop";
      for (const primitive of group.flatten()) {
        primitive.makeStyleDirty();
      }
      scene.pick(new Cartesian2(0, 0));

      expect(scene).toRender([255, 0, 0, 255]);
      scene.primitives.removeAll();
      points.destroy();
    });

    it("draws point features with the model of a ModelSymbolizer", async function () {
      const boxUrl = "./Data/Models/glTF-2.0/Box/glTF/Box.gltf";
      collection.add(
        {
          position,
          pickObject: {
            getPropertyInherited: (name) =>
              name === "model" ? boxUrl : undefined,
          },
        },
        new BufferPoint(),
      );
      collection.add(
        {
          position,
          pickObject: { getPropertyInherited: () => undefined },
        },
        new BufferPoint(),
      );
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            symbolizers: [new ModelSymbolizer({ url: "${model}" })],
          }),
        ],
      });

      const group = scene.primitives.add(style.createPrimitives(collection));
      const primitive = group.flatten()[0];
      await pollToPromise(function () {
        scene.renderForSpecs();
        return primitive._renderContext?.models.length === 1;
      });

      expect(primitive).toBeInstanceOf(ModelVectorPrimitive);
      expect(primitive._renderContext.models[0].length).toBe(1);
    });

    it("does not draw a point that matches no rule", function () {
      collection.add(
        {
          position,
          pickObject: {
            getPropertyInherited: (name) =>
              name === "type" ? "shop" : undefined,
          },
        },
        new BufferPoint(),
      );
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            condition: "${type} === 'school'",
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer()],
              }),
            ],
          }),
        ],
      });

      scene.primitives.add(style.createPrimitives(collection));

      expect(scene).toRender([0, 0, 0, 255]);
    });

    it("draws a later symbology layer of a rule above an earlier one", function () {
      collection.add({ position }, new BufferPoint());
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.RED })],
              }),
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.LIME })],
              }),
            ],
          }),
        ],
      });

      scene.primitives.add(style.createPrimitives(collection));

      expect(scene).toRender([0, 255, 0, 255]);
    });

    it("draws the features of rules that share a level in collection order", function () {
      collection.add(
        { position, pickObject: { getPropertyInherited: () => "transit" } },
        new BufferPoint(),
      );
      collection.add(
        { position, pickObject: { getPropertyInherited: () => "poi" } },
        new BufferPoint(),
      );
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            condition: "${type} === 'poi'",
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.RED })],
              }),
            ],
          }),
          new VectorStyleRule({
            condition: "${type} === 'transit'",
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.LIME })],
              }),
            ],
          }),
        ],
      });

      scene.primitives.add(style.createPrimitives(collection));

      expect(scene).toRender([255, 0, 0, 255]);
    });

    it("draws a symbology layer with a higher zIndex above layers of later rules", function () {
      collection.add(
        { position, pickObject: { getPropertyInherited: () => "poi" } },
        new BufferPoint(),
      );
      collection.add(
        { position, pickObject: { getPropertyInherited: () => "transit" } },
        new BufferPoint(),
      );
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            condition: "${type} === 'poi'",
            symbologyLayers: [
              new SymbologyLayer({
                zIndex: 1,
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.RED })],
              }),
            ],
          }),
          new VectorStyleRule({
            condition: "${type} === 'transit'",
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.LIME })],
              }),
            ],
          }),
        ],
      });

      scene.primitives.add(style.createPrimitives(collection));

      expect(scene).toRender([255, 0, 0, 255]);
    });

    it("does not draw a hidden symbology layer", function () {
      collection.add({ position }, new BufferPoint());
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.RED })],
              }),
              new SymbologyLayer({
                name: "top",
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.LIME })],
              }),
            ],
          }),
        ],
      });
      const group = scene.primitives.add(style.createPrimitives(collection));

      group.getByName("top")[0].show = false;

      expect(scene).toRender([255, 0, 0, 255]);
    });

    it("does not evaluate expressions for features no rule selects", function () {
      collection.add(
        {
          position,
          pickObject: {
            getPropertyInherited: (name) =>
              name === "type" ? "shop" : undefined,
          },
        },
        new BufferPoint(),
      );
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            condition: "${type} === 'school'",
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [
                  new CircleSymbolizer({
                    radius: "${enrollment} > 100 ? 10.0 : 3.0",
                  }),
                ],
              }),
            ],
          }),
        ],
      });

      scene.primitives.add(style.createPrimitives(collection));

      expect(scene).toRender([0, 0, 0, 255]);
    });

    it("evaluates the rule conditions of a point once", function () {
      let lookups = 0;
      collection.add(
        {
          position,
          pickObject: {
            getPropertyInherited: (name) => {
              lookups++;
              return name === "type" ? "b" : undefined;
            },
          },
        },
        new BufferPoint(),
      );
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            condition: "${type} === 'a'",
            symbolizers: [
              new CircleSymbolizer({ radius: 4, color: Color.RED }),
            ],
          }),
          new VectorStyleRule({
            condition: "${type} === 'b'",
            symbolizers: [
              new CircleSymbolizer({ radius: 6, color: Color.LIME }),
            ],
          }),
        ],
      });

      scene.primitives.add(style.createPrimitives(collection));
      scene.renderForSpecs();

      expect(lookups).toBe(2);
    });

    it("evaluates the rule conditions of a point once across levels", function () {
      let lookups = 0;
      collection.add(
        {
          position,
          pickObject: {
            getPropertyInherited: (name) => {
              lookups++;
              return name === "type" ? "poi" : undefined;
            },
          },
        },
        new BufferPoint(),
      );
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            condition: "${type} === 'poi'",
            symbologyLayers: [
              new SymbologyLayer({
                name: "icons",
                symbolizers: [new CircleSymbolizer({ radius: 8 })],
              }),
              new SymbologyLayer({
                name: "labels",
                zIndex: 1,
                symbolizers: [new CircleSymbolizer({ radius: 2 })],
              }),
            ],
          }),
        ],
      });

      scene.primitives.add(style.createPrimitives(collection));
      scene.renderForSpecs();

      expect(lookups).toBe(1);
    });

    it("matches rules again after feature properties change", function () {
      const feature = { type: "poi" };
      collection.add(
        {
          position,
          pickObject: { getPropertyInherited: (name) => feature[name] },
        },
        new BufferPoint(),
      );
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            condition: "${type} === 'poi'",
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.RED })],
              }),
            ],
          }),
          new VectorStyleRule({
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.LIME })],
              }),
            ],
          }),
        ],
      });
      const group = scene.primitives.add(style.createPrimitives(collection));
      expect(scene).toRender([255, 0, 0, 255]);

      feature.type = "transit";
      for (const primitive of group.flatten()) {
        primitive.makeStyleDirty();
      }

      expect(scene).toRender([0, 255, 0, 255]);
    });

    it("evaluates a color expression for each feature", function () {
      collection.add(
        {
          position,
          pickObject: {
            getPropertyInherited: (name) =>
              name === "colorName" ? "lime" : undefined,
          },
        },
        new BufferPoint(),
      );
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [
                  new CircleSymbolizer({ color: "color(${colorName})" }),
                ],
              }),
            ],
          }),
        ],
      });

      scene.primitives.add(style.createPrimitives(collection));

      expect(scene).toRender([0, 255, 0, 255]);
    });

    it("uses the default for a number expression without a value", function () {
      collection.add(
        { position, pickObject: { getPropertyInherited: () => undefined } },
        new BufferPoint(),
      );
      const warn = spyOn(console, "warn");
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [
                  new CircleSymbolizer({
                    radius: "${missingRadius}",
                    color: Color.RED,
                  }),
                ],
              }),
            ],
          }),
        ],
      });

      scene.primitives.add(style.createPrimitives(collection));

      expect(scene).toRender([255, 0, 0, 255]);
      expect(warn).toHaveBeenCalledWith(
        jasmine.stringContaining("${missingRadius}"),
      );
    });

    it("uses the default for a color expression without a value", function () {
      collection.add(
        { position, pickObject: { getPropertyInherited: () => undefined } },
        new BufferPoint(),
      );
      const warn = spyOn(console, "warn");
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [
                  new CircleSymbolizer({ color: "${missingColor}" }),
                ],
              }),
            ],
          }),
        ],
      });

      scene.primitives.add(style.createPrimitives(collection));

      expect(scene).toRender([255, 255, 255, 255]);
      expect(warn).toHaveBeenCalledWith(
        jasmine.stringContaining("${missingColor}"),
      );
    });

    it("compiles a GeoJSON feature layer with feature properties", function () {
      const provider = GeoJsonFeatureLayerProvider.fromGeoJson({
        type: "Feature",
        properties: { type: "school" },
        geometry: { type: "Point", coordinates: [-75.0, 40.0] },
      });
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            condition: "${type} === 'school'",
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.LIME })],
              }),
            ],
          }),
          new VectorStyleRule({
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.RED })],
              }),
            ],
          }),
        ],
      });
      scene.camera.lookAt(
        Cartesian3.fromDegrees(-75.0, 40.0),
        new HeadingPitchRange(0.0, -CesiumMath.PI_OVER_TWO, 100000.0),
      );

      scene.primitives.add(style.compile(provider.featureLayers.get(0)));

      expect(scene).toRender([0, 255, 0, 255]);
    });

    it("stops drawing a compiled GeoJSON feature layer when it is hidden", function () {
      const provider = GeoJsonFeatureLayerProvider.fromGeoJson({
        type: "Feature",
        properties: {},
        geometry: { type: "Point", coordinates: [-75.0, 40.0] },
      });
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [new CircleSymbolizer({ color: Color.LIME })],
              }),
            ],
          }),
        ],
      });
      scene.camera.lookAt(
        Cartesian3.fromDegrees(-75.0, 40.0),
        new HeadingPitchRange(0.0, -CesiumMath.PI_OVER_TWO, 100000.0),
      );
      const featureLayer = provider.featureLayers.get(0);
      scene.primitives.add(style.compile(featureLayer));
      expect(scene).toRender([0, 255, 0, 255]);

      featureLayer.show = false;

      expect(scene).toRender([0, 0, 0, 255]);
    });

    it("destroys the collections of a compiled GeoJSON feature layer", function () {
      const provider = GeoJsonFeatureLayerProvider.fromGeoJson({
        type: "Feature",
        properties: {},
        geometry: { type: "Point", coordinates: [-75.0, 40.0] },
      });
      const style = new VectorStyle({
        rules: [new VectorStyleRule({ symbolizers: [new CircleSymbolizer()] })],
      });
      const group = style.compile(provider.featureLayers.get(0));
      const destroy = spyOn(
        group.flatten()[0].collection,
        "destroy",
      ).and.callThrough();

      group.destroy();

      expect(destroy).toHaveBeenCalled();
    });

    it("keeps the default appearance of GeoJSON collections no symbolizer applies to", function () {
      const provider = GeoJsonFeatureLayerProvider.fromGeoJson({
        type: "Feature",
        properties: {},
        geometry: {
          type: "LineString",
          coordinates: [
            [-75.0, 40.0],
            [-75.1, 40.0],
          ],
        },
      });
      const style = new VectorStyle({
        rules: [new VectorStyleRule({ symbolizers: [new CircleSymbolizer()] })],
      });
      const group = scene.primitives.add(
        style.compile(provider.featureLayers.get(0)),
      );
      const lines = group._collections[0];
      const linesUpdate = spyOn(lines, "update").and.callThrough();

      scene.renderForSpecs();

      expect(group.flatten().length).toBe(0);
      expect(linesUpdate).toHaveBeenCalled();
    });

    it("compiles a tiled feature layer without creating primitives", function () {
      const featureLayer = new FeatureLayer({ name: "roads" });
      const style = new VectorStyle({
        rules: [new VectorStyleRule({ symbolizers: [new CircleSymbolizer()] })],
      });

      const group = style.compile(featureLayer);

      expect(group.name).toBe("roads");
      expect(group.length).toBe(0);
      expect(featureLayer._vectorPrimitiveGroups.has(group)).toBe(true);

      group.destroy();

      expect(featureLayer._vectorPrimitiveGroups.has(group)).toBe(false);
    });

    it("requests a render when a compiled tiled feature layer starts being updated", function () {
      const featureLayer = new FeatureLayer({ name: "roads" });
      const style = new VectorStyle({
        rules: [new VectorStyleRule({ symbolizers: [new CircleSymbolizer()] })],
      });
      const group = style.compile(featureLayer);
      const frameState = { frameNumber: 5, afterRender: [] };

      group.update(frameState);

      expect(frameState.afterRender.length).toBe(1);
      expect(frameState.afterRender[0]()).toBe(true);

      frameState.frameNumber = 6;
      group.update(frameState);

      expect(frameState.afterRender.length).toBe(1);

      group.destroy();
    });

    it("evaluates a number expression for each feature", function () {
      collection.add(
        {
          position,
          pickObject: {
            getPropertyInherited: (name) => (name === "size" ? 0.0 : undefined),
          },
        },
        new BufferPoint(),
      );
      const style = new VectorStyle({
        rules: [
          new VectorStyleRule({
            symbologyLayers: [
              new SymbologyLayer({
                blendOption: BlendOption.OPAQUE,
                symbolizers: [
                  new CircleSymbolizer({
                    radius: "${size}",
                    color: Color.RED,
                    outlineColor: Color.BLUE,
                    outlineWidth: 4.0,
                  }),
                ],
              }),
            ],
          }),
        ],
      });

      scene.primitives.add(style.createPrimitives(collection));

      expect(scene).toRender([0, 0, 255, 255]);
    });
  },
  "WebGL",
);
