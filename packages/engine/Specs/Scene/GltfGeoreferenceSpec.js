import {
  Cartesian3,
  Cartographic,
  Ellipsoid,
  FixedFrameTransforms,
  Math as CesiumMath,
  Matrix4,
  RuntimeError,
} from "@cesium/core";
import { GltfGeoreference } from "../../index.js";

describe("Scene/GltfGeoreference", function () {
  const georeference = {
    longitude: -75.16,
    latitude: 39.95,
    height: 10.0,
  };

  function eastNorthUpAt(longitude, latitude, height, ellipsoid) {
    return FixedFrameTransforms.eastNorthUpToFixedFrame(
      Cartesian3.fromDegrees(longitude, latitude, height, ellipsoid),
      ellipsoid,
    );
  }

  function wkid(authority, code) {
    return {
      extensions: {
        EXT_geospatial_crs: {
          format: "wkid",
          extensions: {
            EXT_geospatial_crs_wkid: { authority: authority, wkid: code },
          },
        },
      },
    };
  }

  it("isUsed checks whether a node uses EXT_georeference", function () {
    expect(GltfGeoreference.isUsed({})).toBe(false);
    expect(GltfGeoreference.isUsed({ nodes: [{}, { extensions: {} }] })).toBe(
      false,
    );
    expect(
      GltfGeoreference.isUsed({
        nodes: [{}, { extensions: { EXT_georeference: georeference } }],
      }),
    ).toBe(true);
  });

  it("getTransform places the local origin at the longitude, latitude and height", function () {
    const transform = GltfGeoreference.getTransform(
      georeference,
      Ellipsoid.WGS84,
      new Matrix4(),
    );
    expect(Matrix4.getTranslation(transform, new Cartesian3())).toEqualEpsilon(
      Cartesian3.fromDegrees(-75.16, 39.95, 10.0, Ellipsoid.WGS84),
      CesiumMath.EPSILON9,
    );
  });

  it("getTransform uses a height of zero by default", function () {
    const transform = GltfGeoreference.getTransform(
      { longitude: 10.0, latitude: 20.0 },
      Ellipsoid.WGS84,
      new Matrix4(),
    );
    expect(Matrix4.getTranslation(transform, new Cartesian3())).toEqualEpsilon(
      Cartesian3.fromDegrees(10.0, 20.0, 0.0, Ellipsoid.WGS84),
      CesiumMath.EPSILON9,
    );
  });

  it("getTransform aligns -x with east, +z with north and +y with up", function () {
    const ellipsoid = Ellipsoid.WGS84;
    // A large height, so that the up axis must be the geodetic normal at the
    // longitude and latitude rather than the normal through the origin
    const transform = GltfGeoreference.getTransform(
      { longitude: -75.16, latitude: 39.95, height: 100000.0 },
      ellipsoid,
      new Matrix4(),
    );
    const longitude = CesiumMath.toRadians(-75.16);
    const up = ellipsoid.geodeticSurfaceNormalCartographic(
      Cartographic.fromDegrees(-75.16, 39.95),
    );
    const east = new Cartesian3(-Math.sin(longitude), Math.cos(longitude), 0.0);
    const north = Cartesian3.cross(up, east, new Cartesian3());

    function transformDirection(x, y, z) {
      return Matrix4.multiplyByPointAsVector(
        transform,
        new Cartesian3(x, y, z),
        new Cartesian3(),
      );
    }

    expect(transformDirection(-1.0, 0.0, 0.0)).toEqualEpsilon(
      east,
      CesiumMath.EPSILON14,
    );
    expect(transformDirection(0.0, 0.0, 1.0)).toEqualEpsilon(
      north,
      CesiumMath.EPSILON14,
    );
    expect(transformDirection(0.0, 1.0, 0.0)).toEqualEpsilon(
      up,
      CesiumMath.EPSILON14,
    );
    expect(Matrix4.getTranslation(transform, new Cartesian3())).toEqualEpsilon(
      Cartesian3.fromDegrees(-75.16, 39.95, 100000.0, ellipsoid),
      CesiumMath.EPSILON9,
    );
  });

  it("getTransform uses the given ellipsoid", function () {
    const transform = GltfGeoreference.getTransform(
      georeference,
      Ellipsoid.MOON,
      new Matrix4(),
    );
    expect(Matrix4.getTranslation(transform, new Cartesian3())).toEqualEpsilon(
      Cartesian3.fromDegrees(-75.16, 39.95, 10.0, Ellipsoid.MOON),
      CesiumMath.EPSILON9,
    );
  });

  it("getTransform throws without a longitude or latitude", function () {
    expect(function () {
      GltfGeoreference.getTransform(
        { latitude: 10.0 },
        Ellipsoid.WGS84,
        new Matrix4(),
      );
    }).toThrowError(RuntimeError);
    expect(function () {
      GltfGeoreference.getTransform(
        { longitude: 10.0 },
        Ellipsoid.WGS84,
        new Matrix4(),
      );
    }).toThrowError(RuntimeError);
  });

  it("getNodeTransform applies the georeference after the node's translation, rotation and scale", function () {
    const node = {
      translation: [1.0, 2.0, 3.0],
      // 90 degrees about +y
      rotation: [0.0, Math.SQRT1_2, 0.0, Math.SQRT1_2],
      scale: [2.0, 2.0, 2.0],
      extensions: { EXT_georeference: georeference },
    };
    const transform = GltfGeoreference.getNodeTransform(
      node,
      Ellipsoid.WGS84,
      new Matrix4(),
    );

    // (1, 0, 0) scales to (2, 0, 0), rotates to (0, 0, -2) and translates
    // to (1, 2, 1), which is 1 m west, 1 m north and 2 m up
    const point = Matrix4.multiplyByPoint(
      transform,
      new Cartesian3(1.0, 0.0, 0.0),
      new Cartesian3(),
    );
    const expected = Matrix4.multiplyByPoint(
      eastNorthUpAt(-75.16, 39.95, 10.0, Ellipsoid.WGS84),
      new Cartesian3(-1.0, 1.0, 2.0),
      new Cartesian3(),
    );
    expect(point).toEqualEpsilon(expected, CesiumMath.EPSILON9);
  });

  it("getNodeTransform applies the georeference after the node's matrix", function () {
    const node = {
      matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 4, 5, 6, 1],
      extensions: { EXT_georeference: georeference },
    };
    const transform = GltfGeoreference.getNodeTransform(
      node,
      Ellipsoid.WGS84,
      new Matrix4(),
    );
    const expected = Matrix4.multiplyByPoint(
      eastNorthUpAt(-75.16, 39.95, 10.0, Ellipsoid.WGS84),
      new Cartesian3(-4.0, 6.0, 5.0),
      new Cartesian3(),
    );
    expect(Matrix4.getTranslation(transform, new Cartesian3())).toEqualEpsilon(
      expected,
      CesiumMath.EPSILON9,
    );
  });

  it("getEllipsoid returns WGS 84 for WGS 84 coordinate reference systems", function () {
    expect(
      GltfGeoreference.getEllipsoid(wkid("EPSG", 4978), Ellipsoid.MOON),
    ).toBe(Ellipsoid.WGS84);
    expect(
      GltfGeoreference.getEllipsoid(wkid("EPSG", 4979), Ellipsoid.MOON),
    ).toBe(Ellipsoid.WGS84);
  });

  it("getEllipsoid returns GRS 1980 for ITRF, ETRS89 and NAD83(2011) coordinate reference systems", function () {
    for (const code of [4936, 6317, 7789, 9988]) {
      const ellipsoid = GltfGeoreference.getEllipsoid(
        wkid("EPSG", code),
        Ellipsoid.MOON,
      );
      expect(ellipsoid.radii).toEqualEpsilon(
        new Cartesian3(6378137.0, 6378137.0, 6356752.314140356),
        CesiumMath.EPSILON15,
      );
    }
  });

  it("getEllipsoid returns the Moon for IAU_2015:30100", function () {
    expect(
      GltfGeoreference.getEllipsoid(wkid("IAU_2015", 30100), Ellipsoid.WGS84),
    ).toBe(Ellipsoid.MOON);
  });

  it("getEllipsoid returns WGS 84 when EXT_geospatial_crs is missing", function () {
    expect(GltfGeoreference.getEllipsoid({}, Ellipsoid.MOON)).toBe(
      Ellipsoid.WGS84,
    );
  });

  it("getEllipsoid warns and returns the fallback ellipsoid for an unknown coordinate reference system", function () {
    spyOn(console, "warn");
    expect(
      GltfGeoreference.getEllipsoid(wkid("EPSG", 32618), Ellipsoid.MARS),
    ).toBe(Ellipsoid.MARS);
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(console.warn.calls.argsFor(0)[0]).toContain("EPSG:32618");
  });

  it("getEllipsoid returns the fallback ellipsoid for a WKT2 coordinate reference system", function () {
    const gltfJson = {
      extensions: {
        EXT_geospatial_crs: {
          format: "wkt2",
          extensions: { EXT_geospatial_crs_wkt2: { wkt2: "GEODCRS[]" } },
        },
      },
    };
    expect(GltfGeoreference.getEllipsoid(gltfJson, Ellipsoid.MARS)).toBe(
      Ellipsoid.MARS,
    );
  });
});
