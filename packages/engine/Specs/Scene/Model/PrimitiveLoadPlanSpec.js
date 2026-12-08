import { AttributeType, IndexDatatype } from "@cesium/core";
import { PrimitiveLoadPlan, ModelComponents } from "../../../index.js";

describe("Scene/Model/PrimitiveLoadPlan", function () {
  function mockPrimitive() {
    const primitive = new ModelComponents.Primitive();

    // Simulate a simple case of 4 vertices making a 2-triangle quad:
    //
    // 3---2
    // | / |
    // 0---1
    const position = new ModelComponents.Attribute();
    position.count = 4;
    // prettier-ignore
    position.typedArray = new Float32Array([
      0, 0, 0,
      1, 0, 0,
      1, 1, 0,
      0, 1, 0
    ]);

    const indices = new ModelComponents.Indices();
    // prettier-ignore
    indices.typedArray = new Uint8Array([
      0, 1, 2,
      0, 2, 3
    ]);

    primitive.attributes.push(position);
    primitive.indices = indices;

    return primitive;
  }

  function mockLoadPlan() {
    const primitive = mockPrimitive();
    const loadPlan = new PrimitiveLoadPlan(primitive);
    loadPlan.attributes.push(primitive.attributes[0]);
    return loadPlan;
  }

  // Outline 3 out of the 4 sides of the quad.
  //
  // 3---2
  //     |
  // 0---1
  // prettier-ignore
  const mockOutlineIndices = [
    0, 1,
    1, 2,
    2, 3
  ];

  it("throws for undefined primitive", function () {
    expect(function () {
      return new PrimitiveLoadPlan(undefined);
    }).toThrowDeveloperError();
  });

  it("constructs", function () {
    const primitive = mockPrimitive();
    const loadPlan = new PrimitiveLoadPlan(primitive);
    expect(loadPlan.primitive).toBe(primitive);
    expect(loadPlan.attributes).toEqual([]);
    expect(loadPlan.needsOutlines).toBe(false);
    expect(loadPlan.outlineIndices).not.toBeDefined();
  });

  it("generates outlines", function () {
    const loadPlan = mockLoadPlan();
    const primitive = loadPlan.primitive;
    const [attribute] = loadPlan.attributes;

    // These will be modified by the outline generation step so save a copy
    const originalPositions = attribute.typedArray.slice();

    loadPlan.needsOutlines = true;
    loadPlan.outlineIndices = mockOutlineIndices;
    loadPlan.generateOutlines();

    // A new attribute is created for the outline coordinates
    const outlineCoordinates = primitive.outlineCoordinates;
    expect(outlineCoordinates.name).toBe("_OUTLINE_COORDINATES");
    expect(outlineCoordinates.type).toBe(AttributeType.VEC3);
    expect(outlineCoordinates.normalized).toBe(false);
    expect(outlineCoordinates.count).toBe(5);
    expect(outlineCoordinates.typedArray.length).toBe(15);
    expect(primitive.attributes).not.toContain(outlineCoordinates);

    // The outline generation process will copy vertex 0
    const originalLength = originalPositions.length;
    const expectedPositions = new Float32Array(originalLength + 3);
    expectedPositions.set(originalPositions);
    expectedPositions[originalLength] = originalPositions[0];
    expectedPositions[originalLength + 1] = originalPositions[1];
    expectedPositions[originalLength + 2] = originalPositions[2];
    expect(attribute.typedArray).toEqual(expectedPositions);

    // prettier-ignore
    const expectedIndices = new Uint8Array([
      0, 1, 2,
      4, 2, 3 // 4 is a copy of vertex 0
    ]);
    const indices = primitive.indices;
    expect(indices.typedArray).toEqual(expectedIndices);
    expect(indices.indexDatatype).toBe(IndexDatatype.UNSIGNED_BYTE);
  });
});
