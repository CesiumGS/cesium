import {
  Cartesian2,
  Cartesian3,
  Math as CesiumMath,
  Matrix3,
  OrientedBoundingBox,
} from "@cesium/core";
import {
  Cesium3DTilesVoxelProvider,
  MetadataComponentType,
  MetadataType,
  SpatialNode,
  VoxelCell,
  VoxelContent,
  VoxelMetadataOrder,
  VoxelPrimitive,
  VoxelShapeType,
} from "../../index.js";
import createCanvas from "../../../../Specs/createCanvas.js";
import createScene from "../../../../Specs/createScene.js";
import pollToPromise from "../../../../Specs/pollToPromise.js";

describe("Scene/VoxelCell", function () {
  const voxelTilesetUrl =
    "Data/Cesium3DTiles/Voxel/VoxelBox3DTiles/tileset.json";
  let scene;
  let voxelPrimitive;

  beforeAll(async function () {
    scene = createScene({ canvas: createCanvas(10, 10) });
    const provider = await Cesium3DTilesVoxelProvider.fromUrl(voxelTilesetUrl);
    voxelPrimitive = new VoxelPrimitive({ provider });
    scene.primitives.add(voxelPrimitive);
    await pollToPromise(function () {
      scene.renderForSpecs();
      const traversal = voxelPrimitive._traversal;
      return traversal.isRenderable(traversal.rootNode);
    });
  });

  afterAll(function () {
    scene.destroyForSpecs();
  });

  it("constructs", function () {
    const tileIndex = 0;
    const sampleIndex = 0;
    const voxelCell = new VoxelCell(voxelPrimitive, tileIndex, sampleIndex);
    expect(voxelCell instanceof VoxelCell).toBe(true);
    expect(voxelCell.primitive).toBe(voxelPrimitive);
    expect(voxelCell.tileIndex).toBe(tileIndex);
    expect(voxelCell.sampleIndex).toBe(sampleIndex);
  });

  it("constructs using factory function fromKeyframeNode", function () {
    const tileIndex = 0;
    const sampleIndex = 0;
    const keyframeNode = voxelPrimitive._traversal.findKeyframeNode(tileIndex);
    const voxelCell = VoxelCell.fromKeyframeNode(
      voxelPrimitive,
      tileIndex,
      sampleIndex,
      keyframeNode,
    );
    expect(voxelCell instanceof VoxelCell).toBe(true);
    expect(voxelCell.primitive).toBe(voxelPrimitive);
    expect(voxelCell.tileIndex).toBe(tileIndex);
    expect(voxelCell.sampleIndex).toBe(sampleIndex);
  });

  it("fromKeyFrameNode throws with missing parameters", function () {
    const tileIndex = 0;
    const sampleIndex = 0;
    const keyframeNode = voxelPrimitive._traversal.findKeyframeNode(tileIndex);
    expect(function () {
      return VoxelCell.fromKeyframeNode(
        undefined,
        tileIndex,
        sampleIndex,
        keyframeNode,
      );
    }).toThrowDeveloperError();
    expect(function () {
      return VoxelCell.fromKeyframeNode(
        voxelPrimitive,
        tileIndex,
        undefined,
        keyframeNode,
      );
    }).toThrowDeveloperError();
    expect(function () {
      return VoxelCell.fromKeyframeNode(
        undefined,
        tileIndex,
        sampleIndex,
        undefined,
      );
    }).toThrowDeveloperError();
  });

  it("reports sample metadata names and properties", function () {
    const tileIndex = 0;
    const sampleIndex = 0;
    const keyframeNode = voxelPrimitive._traversal.findKeyframeNode(tileIndex);
    const voxelCell = VoxelCell.fromKeyframeNode(
      voxelPrimitive,
      tileIndex,
      sampleIndex,
      keyframeNode,
    );
    expect(voxelCell.getNames()).toEqual(["a"]);
    expect(voxelCell.hasProperty("a")).toBe(true);
    expect(voxelCell.getProperty("a")).toEqual(new Float32Array(1));
  });

  it("computes bounding box for the sample", function () {
    const tileIndex = 0;
    const sampleIndex = 7;
    const keyframeNode = voxelPrimitive._traversal.findKeyframeNode(tileIndex);
    const voxelCell = VoxelCell.fromKeyframeNode(
      voxelPrimitive,
      tileIndex,
      sampleIndex,
      keyframeNode,
    );
    const orientedBoundingBox = voxelCell.orientedBoundingBox;
    expect(orientedBoundingBox instanceof OrientedBoundingBox).toBe(true);
    // The z-axis of the y-up samples points along the negative y-axis of the tile
    const expectedCenter = new Cartesian3(0.5, -0.5, 0.5);
    expect(orientedBoundingBox.center).toEqualEpsilon(
      expectedCenter,
      CesiumMath.EPSILON6,
    );
    const expectedHalfAxes = Matrix3.fromUniformScale(0.5);
    expect(orientedBoundingBox.halfAxes).toEqualEpsilon(
      expectedHalfAxes,
      CesiumMath.EPSILON6,
    );
  });

  // Adds a primitive with a single tile of procedural data
  async function addVoxelPrimitive(options) {
    const {
      dimensions,
      paddingBefore = Cartesian3.ZERO,
      paddingAfter = Cartesian3.ZERO,
    } = options;
    const { x, y, z } = Cartesian3.add(
      Cartesian3.add(dimensions, paddingBefore, new Cartesian3()),
      paddingAfter,
      new Cartesian3(),
    );
    const provider = {
      names: ["a"],
      types: [MetadataType.SCALAR],
      componentTypes: [MetadataComponentType.FLOAT32],
      maximumTileCount: 1,
      requestData: function () {
        const data = new Float32Array(x * y * z);
        return Promise.resolve(VoxelContent.fromMetadataArray([data]));
      },
      ...options,
    };
    const primitive = scene.primitives.add(new VoxelPrimitive({ provider }));
    await pollToPromise(function () {
      scene.renderForSpecs();
      const traversal = primitive._traversal;
      return traversal.isRenderable(traversal.rootNode);
    });
    return primitive;
  }

  // Checks the bounding box of a cell against the coordinate of the expected
  // sample, which is without padding and in z-up orientation
  function expectSample(primitive, spatialNode, sampleIndex, expectedSample) {
    const { orientedBoundingBox } = VoxelCell.fromKeyframeNode(
      primitive,
      0,
      sampleIndex,
      { spatialNode },
    );
    const { dimensions } = primitive;
    const expected = primitive._shape.computeOrientedBoundingBoxForSample(
      spatialNode,
      dimensions,
      Cartesian3.divideComponents(expectedSample, dimensions, new Cartesian3()),
      new OrientedBoundingBox(),
    );
    expect(orientedBoundingBox.center).toEqualEpsilon(
      expected.center,
      CesiumMath.EPSILON14,
    );
    expect(orientedBoundingBox.halfAxes).toEqualEpsilon(
      expected.halfAxes,
      CesiumMath.EPSILON14,
    );
  }

  it("computes bounding box for samples of a padded tile", async function () {
    const options = {
      shape: VoxelShapeType.BOX,
      dimensions: new Cartesian3(2, 3, 4),
      paddingBefore: new Cartesian3(1, 2, 0),
    };
    // With padding, this is (2, 2, 3) in a tile of (3, 5, 4) samples
    const expectedSample = new Cartesian3(1, 0, 3);

    let primitive = await addVoxelPrimitive({
      ...options,
      metadataOrder: VoxelMetadataOrder.Z_UP,
    });
    let sampleIndex = 2 + 3 * (2 + 5 * 3);
    let { rootNode } = primitive._traversal;
    expectSample(primitive, rootNode, sampleIndex, expectedSample);
    scene.primitives.remove(primitive);

    // The input dimensions are (3, 4, 5), and the input z-axis points along the
    // negative y-axis of the tile
    primitive = await addVoxelPrimitive({
      ...options,
      metadataOrder: VoxelMetadataOrder.Y_UP,
    });
    sampleIndex = 2 + 3 * (3 + 4 * (5 - 1 - 2));
    rootNode = primitive._traversal.rootNode;
    expectSample(primitive, rootNode, sampleIndex, expectedSample);
    scene.primitives.remove(primitive);
  });

  it("computes bounding box for samples of a y-up cylinder", async function () {
    const options = {
      shape: VoxelShapeType.CYLINDER,
      metadataOrder: VoxelMetadataOrder.Y_UP,
      dimensions: new Cartesian3(2, 6, 4),
    };
    const expectedSample = new Cartesian3(1, 1, 3);

    // The angle of the input samples starts half a turn away in a full circle
    let primitive = await addVoxelPrimitive(options);
    const { rootNode } = primitive._traversal;
    expectSample(primitive, rootNode, 1 + 2 * (3 + 4 * 4), expectedSample);
    expectSample(
      primitive,
      rootNode,
      0 + 2 * (2 + 4 * 1),
      new Cartesian3(0, 4, 2),
    );

    // It does not in a tile that covers only part of the circle
    const childNode = new SpatialNode(
      1,
      0,
      0,
      0,
      rootNode,
      primitive._shape,
      rootNode.dimensions,
    );
    expectSample(primitive, childNode, 1 + 2 * (3 + 4 * 1), expectedSample);
    scene.primitives.remove(primitive);

    primitive = await addVoxelPrimitive({
      ...options,
      minBounds: new Cartesian3(0.0, 0.0, -1.0),
      maxBounds: new Cartesian3(1.0, CesiumMath.PI_OVER_TWO, 1.0),
    });
    expectSample(
      primitive,
      primitive._traversal.rootNode,
      1 + 2 * (3 + 4 * 1),
      expectedSample,
    );
    scene.primitives.remove(primitive);
  });

  [VoxelShapeType.BOX, VoxelShapeType.CYLINDER].forEach((shape) => {
    it(`bounding box contains the picked position for ${shape} shape`, async function () {
      if (!scene.context.webgl2) {
        return;
      }
      voxelPrimitive.show = false;
      const primitive = await addVoxelPrimitive({
        shape,
        metadataOrder: VoxelMetadataOrder.Y_UP,
        dimensions: new Cartesian3(2, 3, 4),
      });

      // Look straight at the top and the bottom from a short distance
      for (const [x, y, z] of [
        [0.6, 0.6, 1.0],
        [0.6, -0.6, 1.0],
        [-0.6, 0.6, -1.0],
        [-0.6, -0.6, -1.0],
      ]) {
        scene.camera.setView({
          destination: new Cartesian3(x, y, 1.2 * z),
          orientation: {
            direction: new Cartesian3(0.0, 0.0, -z),
            up: Cartesian3.UNIT_Y,
          },
        });
        scene.renderForSpecs();
        const position = new Cartesian3(x, y, z);
        expect(scene).toPickVoxelAndCall(
          function (voxelCell) {
            expect(voxelCell.primitive).toBe(primitive);
            const distance = Math.sqrt(
              voxelCell.orientedBoundingBox.distanceSquaredTo(position),
            );
            expect(distance).toBeLessThan(CesiumMath.EPSILON2);
          },
          new Cartesian2(5, 5),
        );
      }

      scene.primitives.remove(primitive);
      voxelPrimitive.show = true;
    });
  });
});
