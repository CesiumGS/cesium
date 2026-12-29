import { Cartesian2, Cartesian3, Cartesian4, Matrix3 } from "@cesium/core";
import {
  Cesium3DTilesVoxelProvider,
  ClippingPlane,
  ClippingPlaneCollection,
  VoxelPrimitive,
  buildVoxelDrawCommands,
} from "../../index.js";
import createScene from "../../../../Specs/createScene.js";
import convertLocalToEllipsoidUv from "../../Source/Shaders/Voxels/convertLocalToEllipsoidUv.js";

describe("Scene/buildVoxelDrawCommands", function () {
  let scene;
  let provider;

  beforeAll(async function () {
    scene = createScene();

    provider = await Cesium3DTilesVoxelProvider.fromUrl(
      "./Data/Cesium3DTiles/Voxel/VoxelEllipsoid3DTiles/tileset.json",
    );
  });

  afterAll(function () {
    scene.destroyForSpecs();
  });

  it("sets up basic voxel draw commands", function () {
    const primitive = new VoxelPrimitive({ provider });
    primitive.update(scene.frameState);

    buildVoxelDrawCommands(primitive, scene.context);
    expect(primitive._drawCommand).toBeDefined();
    expect(primitive._drawCommandPick).toBeDefined();
  });

  it("adds clipping function for primitive with clipping planes", function () {
    const primitive = new VoxelPrimitive({ provider });

    const planes = [
      new ClippingPlane(Cartesian3.UNIT_X, 1.0),
      new ClippingPlane(Cartesian3.UNIT_Y, 2.0),
    ];

    primitive.clippingPlanes = new ClippingPlaneCollection({
      planes: planes,
    });

    primitive.update(scene.frameState);

    buildVoxelDrawCommands(primitive, scene.context);

    const { shaderProgram } = primitive._drawCommand;
    const fragmentShaderText = shaderProgram._fragmentShaderText;
    const clippingFunctionSignature =
      "vec4 getClippingPlane(highp sampler2D packedPlanes, int planeNumber)";

    expect(fragmentShaderText.includes(clippingFunctionSignature)).toBe(true);
  });

  function expectEllipsoidTileCoordinates(bounded) {
    const defines = bounded
      ? "#define ELLIPSOID_HAS_SHAPE_BOUNDS_LONGITUDE\n#define ELLIPSOID_HAS_SHAPE_BOUNDS_LATITUDE\n"
      : "";
    // At level 2, the camera is at longitude PI - 0.1; the sample is at -PI + 0.1.
    // The bounded case uses longitude and latitude scales of 2.0 and 1.5.
    const fs = `${defines}
      struct TileAndUvCoordinate {
        ivec4 tileCoords;
        vec3 tileUv;
      };
      ${convertLocalToEllipsoidUv}
      void main() {
        float longitude = 0.2;
        float latitude = 0.1;
        float radius = 1120.0;
        vec3 positionEC = vec3(
          radius * cos(latitude) * sin(longitude),
          radius * sin(latitude),
          radius * cos(latitude) * cos(longitude) - 1100.0
        );
        TileAndUvCoordinate result = getTileAndUvCoordinate(positionEC);
        ivec4 expectedTile = ivec4(${bounded ? 2 : 0}, 2, 1, 2);
        vec3 expectedUv = vec3(${bounded ? 0.527324 : 0.063662}, ${bounded ? 0.190986 : 0.127324}, 0.48);
        bool matches = all(equal(result.tileCoords, expectedTile)) &&
          all(lessThan(abs(result.tileUv - expectedUv), vec3(0.0001)));
        out_FragColor = vec4(matches);
      }`;
    const uniformMap = {
      u_cameraPositionCartographic: () => new Cartesian3(Math.PI - 0.1, 0, 100),
      u_ellipsoidCurvatureAtLatitude: () => new Cartesian2(0.001, 0.001),
      u_ellipsoidEcToEastNorthUp: () => Matrix3.IDENTITY,
      u_ellipsoidLocalToShapeUvScale: () => new Cartesian3(2.0, 1.5, 0.001),
      u_ellipsoidShapeUvLongitudeRangeOrigin: () => 0.7,
      u_cameraTileCoordinates: () => new Cartesian4(bounded ? 2 : 3, 2, 1, 2),
      u_cameraTileUv: () =>
        new Cartesian3(bounded ? 0.272676 : 0.936338, 0.0, 0.4),
    };
    expect({
      context: scene.context,
      fragmentShader: fs,
      uniformMap: uniformMap,
    }).contextToRender();
  }

  it("maps ellipsoid voxel coordinates across the antimeridian", function () {
    expectEllipsoidTileCoordinates(false);
  });

  it("maps bounded ellipsoid voxel coordinates across the antimeridian", function () {
    expectEllipsoidTileCoordinates(true);
  });
});
