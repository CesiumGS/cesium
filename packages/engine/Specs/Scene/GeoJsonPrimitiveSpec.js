import { RuntimeError } from "@cesium/core";
import {
  BufferPoint,
  BufferPolygon,
  BufferPolyline,
  GeoJsonFeatureLayerProvider,
  GeoJsonPrimitive,
  GeographicTilingScheme,
  HeightReference,
  SceneMode,
  VectorProvider,
} from "../../index.js";
import createContext from "../../../../Specs/createContext.js";

describe("Scene/GeoJsonPrimitive", function () {
  it("builds buffer primitive collections from mixed feature geometries", function () {
    const geoJson = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          id: "feature-0",
          properties: { name: "mixed" },
          geometry: {
            type: "GeometryCollection",
            geometries: [
              {
                type: "MultiPoint",
                coordinates: [
                  [0.0, 0.0],
                  [1.0, 1.0],
                ],
              },
              {
                type: "MultiLineString",
                coordinates: [
                  [
                    [0.0, 0.0],
                    [0.0, 1.0],
                  ],
                  [
                    [1.0, 1.0],
                    [2.0, 2.0],
                    [3.0, 3.0],
                  ],
                ],
              },
              {
                type: "Polygon",
                coordinates: [
                  [
                    [0.0, 0.0],
                    [2.0, 0.0],
                    [2.0, 2.0],
                    [0.0, 2.0],
                    [0.0, 0.0],
                  ],
                  [
                    [0.5, 0.5],
                    [1.5, 0.5],
                    [1.5, 1.5],
                    [0.5, 1.5],
                    [0.5, 0.5],
                  ],
                ],
              },
            ],
          },
        },
        {
          type: "Feature",
          id: 42,
          properties: { name: "multiPolygon" },
          geometry: {
            type: "MultiPolygon",
            coordinates: [
              [
                [
                  [10.0, 0.0],
                  [12.0, 0.0],
                  [12.0, 2.0],
                  [10.0, 2.0],
                  [10.0, 0.0],
                ],
              ],
              [
                [
                  [20.0, 0.0],
                  [21.0, 0.0],
                  [21.0, 1.0],
                  [20.0, 1.0],
                  [20.0, 0.0],
                ],
              ],
            ],
          },
        },
      ],
    };

    const loader = GeoJsonPrimitive.fromGeoJson(geoJson);

    expect(loader.featureCount).toBe(2);
    expect(loader.ids).toEqual(["feature-0", 42]);
    expect(loader.getId(0)).toBe("feature-0");
    expect(loader.getId(1)).toBe(42);
    expect(loader.getProperties(0).name).toBe("mixed");
    expect(loader.getProperties(1).name).toBe("multiPolygon");

    expect(loader.points).toBeDefined();
    expect(loader.polylines).toBeDefined();
    expect(loader.polygons).toBeDefined();

    expect(loader.points.primitiveCount).toBe(2);
    expect(loader.polylines.primitiveCount).toBe(2);
    expect(loader.polygons.primitiveCount).toBe(3);
    expect(loader.polygons.holeCount).toBe(1);
    expect(loader.polygons.triangleCount).toBeGreaterThan(0);

    const point = new BufferPoint();
    loader.points.get(0, point);
    expect(point.featureId).toBe(0);
    loader.points.get(1, point);
    expect(point.featureId).toBe(0);

    const polyline = new BufferPolyline();
    loader.polylines.get(0, polyline);
    expect(polyline.featureId).toBe(0);
    loader.polylines.get(1, polyline);
    expect(polyline.featureId).toBe(0);

    const polygon = new BufferPolygon();
    loader.polygons.get(0, polygon);
    expect(polygon.featureId).toBe(0);
    loader.polygons.get(1, polygon);
    expect(polygon.featureId).toBe(1);
    loader.polygons.get(2, polygon);
    expect(polygon.featureId).toBe(1);
  });

  it("accepts top-level geometry objects", function () {
    const geoJson = {
      type: "MultiPoint",
      coordinates: [
        [100.0, 0.0],
        [101.0, 1.0],
      ],
    };

    const loader = GeoJsonPrimitive.fromGeoJson(geoJson);
    expect(loader.featureCount).toBe(1);
    expect(loader.ids.length).toBe(1);
    expect(loader.ids[0]).toBeUndefined();
    expect(loader.points.primitiveCount).toBe(2);
    expect(loader.polylines).toBeUndefined();
    expect(loader.polygons).toBeUndefined();
  });

  it("throws for unsupported top-level types", function () {
    const invalid = {
      type: "Topology",
      objects: {},
    };

    expect(function () {
      GeoJsonPrimitive.fromGeoJson(invalid);
    }).toThrowError(RuntimeError);
  });

  it("fromUrl rejects without a URL", async function () {
    await expectAsync(
      GeoJsonPrimitive.fromUrl(),
    ).toBeRejectedWithDeveloperError();
  });

  it("update assigns pick IDs to draped collections", function () {
    const context = createContext();
    const vectorProvider = new VectorProvider({
      tilingScheme: new GeographicTilingScheme(),
    });
    const geoJson = {
      type: "Feature",
      properties: {},
      geometry: {
        type: "GeometryCollection",
        geometries: [
          {
            type: "LineString",
            coordinates: [
              [-95.0, 40.0],
              [-90.0, 40.0],
            ],
          },
          {
            type: "Polygon",
            coordinates: [
              [
                [-95.0, 40.0],
                [-90.0, 40.0],
                [-90.0, 45.0],
                [-95.0, 40.0],
              ],
            ],
          },
        ],
      },
    };

    const loader = GeoJsonPrimitive.fromGeoJson(geoJson, {
      heightReference: HeightReference.CLAMP_TO_GROUND,
      scene: { vectorProvider },
    });

    loader.update({
      mode: SceneMode.SCENE3D,
      passes: { render: true },
      frameNumber: 0,
      context,
    });

    const polylines = loader.polylines;
    const polylineId = polylines.get(0, new BufferPolyline())._pickId;
    expect(vectorProvider.has(polylines)).toBe(true);
    expect(context.getObjectByPickColor(polylineId)).toEqual(
      jasmine.objectContaining({ collection: polylines, index: 0 }),
    );
    expect(polylines._renderContext).toBeNull();

    const polygons = loader.polygons;
    const polygonId = polygons.get(0, new BufferPolygon())._pickId;
    expect(vectorProvider.has(polygons)).toBe(true);
    expect(context.getObjectByPickColor(polygonId)).toEqual(
      jasmine.objectContaining({ collection: polygons, index: 0 }),
    );
    expect(polygons._renderContext).toBeNull();

    context.destroyForSpecs();
  });
  describe("fromProvider", function () {
    const geoJson = {
      type: "Feature",
      properties: { kind: "tower" },
      geometry: { type: "Point", coordinates: [0.0, 0.0] },
    };

    it("draws the features of a provider", function () {
      const provider = GeoJsonFeatureLayerProvider.fromGeoJson(geoJson);
      const layer = provider.featureLayers.get(0);
      const primitive = GeoJsonPrimitive.fromProvider(provider);
      expect(primitive.featureCount).toBe(1);
      expect(primitive.points.get(0, new BufferPoint()).pickObject).toEqual(
        jasmine.objectContaining({
          featureLayer: layer,
          properties: { kind: "tower" },
        }),
      );
    });

    it("looks up own feature properties from pick objects", function () {
      const provider = GeoJsonFeatureLayerProvider.fromGeoJson(geoJson);
      const primitive = GeoJsonPrimitive.fromProvider(provider);
      const pickObject = primitive.points.get(0, new BufferPoint()).pickObject;

      expect(pickObject.getPropertyInherited("kind")).toBe("tower");
      expect(pickObject.getPropertyInherited("constructor")).toBeUndefined();
    });

    it("draws nothing while the layer is hidden", function () {
      const provider = GeoJsonFeatureLayerProvider.fromGeoJson(geoJson);
      const layer = provider.featureLayers.get(0);
      const primitive = GeoJsonPrimitive.fromProvider(provider);
      const update = spyOn(primitive.points, "update");

      layer.show = false;
      primitive.update({});
      expect(update).not.toHaveBeenCalled();

      layer.show = true;
      primitive.update({});
      expect(update).toHaveBeenCalled();
    });

    it("throws for a provider without GeoJSON", function () {
      expect(function () {
        GeoJsonPrimitive.fromProvider({});
      }).toThrowDeveloperError();
    });
  });
});
