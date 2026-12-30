import {
  AttributeType,
  Cartesian3,
  Math as CesiumMath,
  Matrix4,
  PrimitiveType,
  Quaternion,
} from "@cesium/core";
import {
  Axis,
  CullFace,
  InstanceAttributeSemantic,
  ModelUtility,
  VertexAttributeSemantic,
} from "../../../index.js";

describe("Scene/Model/ModelUtility", function () {
  it("getNodeTransform works when node has a matrix", function () {
    const nodeWithMatrix = {
      matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    };

    const computedTransform = ModelUtility.getNodeTransform(nodeWithMatrix);
    expect(Matrix4.equals(computedTransform, Matrix4.IDENTITY)).toEqual(true);
  });

  it("getNodeTransform works when node has translation, rotation, scale", function () {
    const nodeWithTRS = {
      translation: new Cartesian3(0, 0, 0),
      rotation: new Quaternion(0, 0, 0, 1),
      scale: new Cartesian3(1, 1, 1),
    };

    const computedTransform = ModelUtility.getNodeTransform(nodeWithTRS);
    expect(Matrix4.equals(computedTransform, Matrix4.IDENTITY)).toEqual(true);
  });

  it("hasQuantizedAttributes returns false for undefined attributes", function () {
    expect(ModelUtility.hasQuantizedAttributes()).toBe(false);
  });

  it("hasQuantizedAttributes detects quantized attributes", function () {
    const attributes = [
      {
        semantic: "POSITION",
        max: new Cartesian3(0.5, 0.5, 0.5),
        min: new Cartesian3(-0.5, -0.5, -0.5),
      },
      {
        semantic: "NORMAL",
      },
    ];

    expect(ModelUtility.hasQuantizedAttributes(attributes)).toBe(false);

    attributes[1].quantization = {};
    expect(ModelUtility.hasQuantizedAttributes(attributes)).toBe(true);
  });

  it("getAttributeInfo works for built-in attributes", function () {
    const attribute = {
      semantic: "POSITION",
      type: AttributeType.VEC3,
      max: new Cartesian3(0.5, 0.5, 0.5),
      min: new Cartesian3(-0.5, -0.5, -0.5),
    };

    expect(ModelUtility.getAttributeInfo(attribute)).toEqual({
      attribute: attribute,
      isQuantized: false,
      variableName: "positionMC",
      hasSemantic: true,
      glslType: "vec3",
      quantizedGlslType: undefined,
    });
  });

  it("getAttributeInfo works for attributes with a set index", function () {
    const attribute = {
      semantic: "TEXCOORD",
      setIndex: 0,
      type: AttributeType.VEC2,
    };

    expect(ModelUtility.getAttributeInfo(attribute)).toEqual({
      attribute: attribute,
      isQuantized: false,
      variableName: "texCoord_0",
      hasSemantic: true,
      glslType: "vec2",
      quantizedGlslType: undefined,
    });
  });

  it("getAttributeInfo promotes vertex colors to vec4 for GLSL", function () {
    const attribute = {
      semantic: "COLOR",
      setIndex: 0,
      type: AttributeType.VEC3,
    };

    expect(ModelUtility.getAttributeInfo(attribute)).toEqual({
      attribute: attribute,
      isQuantized: false,
      variableName: "color_0",
      hasSemantic: true,
      glslType: "vec4",
      quantizedGlslType: undefined,
    });
  });

  it("getAttributeInfo works for custom attributes", function () {
    const attribute = {
      name: "_TEMPERATURE",
      type: AttributeType.SCALAR,
    };

    expect(ModelUtility.getAttributeInfo(attribute)).toEqual({
      attribute: attribute,
      isQuantized: false,
      variableName: "temperature",
      hasSemantic: false,
      glslType: "float",
      quantizedGlslType: undefined,
    });
  });

  it("getAttributeInfo works for quantized attributes", function () {
    let attribute = {
      semantic: "POSITION",
      type: AttributeType.VEC3,
      max: new Cartesian3(0.5, 0.5, 0.5),
      min: new Cartesian3(-0.5, -0.5, -0.5),
      quantization: {
        type: AttributeType.VEC3,
      },
    };

    expect(ModelUtility.getAttributeInfo(attribute)).toEqual({
      attribute: attribute,
      isQuantized: true,
      variableName: "positionMC",
      hasSemantic: true,
      glslType: "vec3",
      quantizedGlslType: "vec3",
    });

    attribute = {
      semantic: "NORMAL",
      type: AttributeType.VEC3,
      quantization: {
        type: AttributeType.VEC2,
      },
    };

    expect(ModelUtility.getAttributeInfo(attribute)).toEqual({
      attribute: attribute,
      isQuantized: true,
      variableName: "normalMC",
      hasSemantic: true,
      glslType: "vec3",
      quantizedGlslType: "vec2",
    });
  });

  it("getAttributeInfo handles quantized vertex colors correctly", function () {
    const attribute = {
      semantic: "COLOR",
      setIndex: 0,
      type: AttributeType.VEC3,
      quantization: {
        type: AttributeType.VEC3,
      },
    };

    expect(ModelUtility.getAttributeInfo(attribute)).toEqual({
      attribute: attribute,
      isQuantized: true,
      variableName: "color_0",
      hasSemantic: true,
      glslType: "vec4",
      quantizedGlslType: "vec4",
    });
  });

  it("getPositionMinMax works", function () {
    const attributes = [
      {
        semantic: "POSITION",
        max: new Cartesian3(0.5, 0.5, 0.5),
        min: new Cartesian3(-0.5, -0.5, -0.5),
      },
    ];
    const mockPrimitive = {
      attributes: attributes,
    };

    const minMax = ModelUtility.getPositionMinMax(mockPrimitive);

    expect(minMax.min).toEqual(attributes[0].min);
    expect(minMax.max).toEqual(attributes[0].max);
  });

  it("getPositionMinMax works with instancing", function () {
    const attributes = [
      {
        semantic: "POSITION",
        max: new Cartesian3(0.5, 0.5, 0.5),
        min: new Cartesian3(-0.5, -0.5, -0.5),
      },
    ];
    const mockPrimitive = {
      attributes: attributes,
    };

    const minMax = ModelUtility.getPositionMinMax(
      mockPrimitive,
      new Cartesian3(-5, -5, -5),
      new Cartesian3(5, 5, 5),
    );

    const expectedMin = new Cartesian3(-5.5, -5.5, -5.5);
    const expectedMax = new Cartesian3(5.5, 5.5, 5.5);
    expect(minMax.min).toEqual(expectedMin);
    expect(minMax.max).toEqual(expectedMax);
  });

  it("getPositionMinMax pads rotated or scaled instances by their largest scale", function () {
    const attributes = [
      {
        semantic: "POSITION",
        max: new Cartesian3(0.5, 0.5, 0.5),
        min: new Cartesian3(-0.5, -0.5, -0.5),
      },
    ];
    const mockPrimitive = {
      attributes: attributes,
    };

    const minMax = ModelUtility.getPositionMinMax(
      mockPrimitive,
      new Cartesian3(-5, -5, -5),
      new Cartesian3(5, 5, 5),
      2.0,
    );

    const radius = Math.sqrt(0.75) * 2.0;
    expect(minMax.min).toEqualEpsilon(
      new Cartesian3(-5 - radius, -5 - radius, -5 - radius),
      CesiumMath.EPSILON14,
    );
    expect(minMax.max).toEqualEpsilon(
      new Cartesian3(5 + radius, 5 + radius, 5 + radius),
      CesiumMath.EPSILON14,
    );
  });

  it("getPositionMinMax pads world-space instances after the node transform", function () {
    const attributes = [
      {
        semantic: "POSITION",
        max: new Cartesian3(0.5, 0.5, 0.5),
        min: new Cartesian3(-0.5, -0.5, -0.5),
      },
    ];
    const mockPrimitive = {
      attributes: attributes,
    };

    const minMax = ModelUtility.getPositionMinMax(
      mockPrimitive,
      new Cartesian3(0, 0, 0),
      new Cartesian3(0, 0, 0),
      1.0,
      Matrix4.fromTranslation(new Cartesian3(5, 0, 0)),
    );

    const padding = Math.sqrt(5.5 * 5.5 + 0.5);
    const halfSize = (5.0 + padding * Math.sqrt(3.0)) / Math.sqrt(3.0);
    expect(minMax.min).toEqualEpsilon(
      new Cartesian3(-halfSize, -halfSize, -halfSize),
      CesiumMath.EPSILON14,
    );
    expect(minMax.max).toEqualEpsilon(
      new Cartesian3(halfSize, halfSize, halfSize),
      CesiumMath.EPSILON14,
    );
  });

  it("getPositionMinMax bounds world-space instances with a zero-scale node", function () {
    const attributes = [
      {
        semantic: "POSITION",
        max: new Cartesian3(0.5, 0.5, 0.5),
        min: new Cartesian3(-0.5, -0.5, -0.5),
      },
    ];
    const mockPrimitive = {
      attributes: attributes,
    };

    const minMax = ModelUtility.getPositionMinMax(
      mockPrimitive,
      new Cartesian3(0, 0, 0),
      new Cartesian3(0, 0, 0),
      1.0,
      Matrix4.fromScale(new Cartesian3(1.0, 0.0, 1.0)),
    );

    const halfSize = Math.sqrt(0.5);
    expect(minMax.min).toEqualEpsilon(
      new Cartesian3(-halfSize, -halfSize, -halfSize),
      CesiumMath.EPSILON14,
    );
    expect(minMax.max).toEqualEpsilon(
      new Cartesian3(halfSize, halfSize, halfSize),
      CesiumMath.EPSILON14,
    );
  });

  it("getAxisCorrectionMatrix works", function () {
    const expectedYToZMatrix = Axis.Y_UP_TO_Z_UP;
    const expectedXToZMatrix = Axis.X_UP_TO_Z_UP;
    const expectedCombinedMatrix = Matrix4.multiplyTransformation(
      expectedYToZMatrix,
      Axis.Z_UP_TO_X_UP,
      new Matrix4(),
    );

    // If already in ECEF, this should return identity
    let resultMatrix = ModelUtility.getAxisCorrectionMatrix(
      Axis.Z,
      Axis.X,
      new Matrix4(),
    );
    expect(Matrix4.equals(resultMatrix, Matrix4.IDENTITY)).toBe(true);

    // This is the most common case, glTF uses y-up, z-forward
    resultMatrix = ModelUtility.getAxisCorrectionMatrix(
      Axis.Y,
      Axis.Z,
      new Matrix4(),
    );
    expect(Matrix4.equals(resultMatrix, expectedCombinedMatrix)).toBe(true);

    // Other cases
    resultMatrix = ModelUtility.getAxisCorrectionMatrix(
      Axis.Y,
      Axis.X,
      new Matrix4(),
    );
    expect(Matrix4.equals(resultMatrix, expectedYToZMatrix)).toBe(true);

    resultMatrix = ModelUtility.getAxisCorrectionMatrix(
      Axis.X,
      Axis.Y,
      new Matrix4(),
    );
    expect(Matrix4.equals(resultMatrix, expectedXToZMatrix)).toBe(true);
  });

  it("getAttributeBySemantic works", function () {
    const nodeIntanceAttributes = {
      attributes: [
        { semantic: InstanceAttributeSemantic.TRANSLATION },
        { semantic: InstanceAttributeSemantic.ROTATION },
        { semantic: InstanceAttributeSemantic.SCALE },
        { semantic: InstanceAttributeSemantic.FEATURE_ID },
      ],
    };

    expect(
      ModelUtility.getAttributeBySemantic(
        nodeIntanceAttributes,
        InstanceAttributeSemantic.TRANSLATION,
      ),
    ).toBeDefined();
    expect(
      ModelUtility.getAttributeBySemantic(
        nodeIntanceAttributes,
        InstanceAttributeSemantic.ROTATION,
      ),
    ).toBeDefined();
    expect(
      ModelUtility.getAttributeBySemantic(
        nodeIntanceAttributes,
        InstanceAttributeSemantic.SCALE,
      ),
    ).toBeDefined();
    expect(
      ModelUtility.getAttributeBySemantic(
        nodeIntanceAttributes,
        InstanceAttributeSemantic.FEATURE_ID,
      ),
    ).toBeDefined();
    expect(
      ModelUtility.getAttributeBySemantic(nodeIntanceAttributes, "UNKNOWN"),
    ).toBeUndefined();

    const primitiveAttributes = {
      attributes: [
        { semantic: VertexAttributeSemantic.POSITION },
        { semantic: VertexAttributeSemantic.NORMAL },
        { semantic: VertexAttributeSemantic.TANGENT },
        { semantic: VertexAttributeSemantic.TEXCOORD, setIndex: 0 },
        { semantic: VertexAttributeSemantic.TEXCOORD, setIndex: 1 },
      ],
    };

    expect(
      ModelUtility.getAttributeBySemantic(
        primitiveAttributes,
        VertexAttributeSemantic.POSITION,
      ),
    ).toBeDefined();
    expect(
      ModelUtility.getAttributeBySemantic(
        primitiveAttributes,
        VertexAttributeSemantic.NORMAL,
      ),
    ).toBeDefined();
    expect(
      ModelUtility.getAttributeBySemantic(
        primitiveAttributes,
        VertexAttributeSemantic.TANGENT,
      ),
    ).toBeDefined();
    expect(
      ModelUtility.getAttributeBySemantic(
        primitiveAttributes,
        VertexAttributeSemantic.TEXCOORD,
        0,
      ),
    ).toBeDefined();
    expect(
      ModelUtility.getAttributeBySemantic(
        primitiveAttributes,
        VertexAttributeSemantic.TEXCOORD,
        1,
      ),
    ).toBeDefined();
    expect(
      ModelUtility.getAttributeBySemantic(primitiveAttributes, "UNKNOWN"),
    ).toBeUndefined();
  });

  it("getFeatureIdsByLabel gets feature ID sets by label", function () {
    const featureIds = [{ label: "perVertex" }, { label: "perFace" }];

    expect(ModelUtility.getFeatureIdsByLabel(featureIds, "perVertex")).toBe(
      featureIds[0],
    );
    expect(ModelUtility.getFeatureIdsByLabel(featureIds, "perFace")).toBe(
      featureIds[1],
    );
  });

  it("getFeatureIdsByLabel gets feature ID sets by positional label", function () {
    const featureIds = [
      { positionalLabel: "featureId_0" },
      { positionalLabel: "featureId_1" },
    ];

    expect(ModelUtility.getFeatureIdsByLabel(featureIds, "featureId_0")).toBe(
      featureIds[0],
    );
    expect(ModelUtility.getFeatureIdsByLabel(featureIds, "featureId_1")).toBe(
      featureIds[1],
    );
  });

  it("getFeatureIdsByLabel returns undefined for unknown label", function () {
    const featureIds = [{ label: "perVertex" }, { label: "perFace" }];

    expect(
      ModelUtility.getFeatureIdsByLabel(featureIds, "other"),
    ).not.toBeDefined();
  });

  function expectCullFace(matrix, primitiveType, cullFace) {
    expect(ModelUtility.getCullFace(matrix, primitiveType)).toBe(cullFace);
  }

  it("getCullFace returns CullFace.BACK when primitiveType is not triangles", function () {
    const matrix = Matrix4.fromUniformScale(-1.0);
    expectCullFace(matrix, PrimitiveType.POINTS, CullFace.BACK);
    expectCullFace(matrix, PrimitiveType.LINES, CullFace.BACK);
    expectCullFace(matrix, PrimitiveType.LINE_LOOP, CullFace.BACK);
    expectCullFace(matrix, PrimitiveType.LINE_STRIP, CullFace.BACK);
  });

  it("getCullFace return CullFace.BACK when determinant is greater than zero", function () {
    const matrix = Matrix4.IDENTITY;
    expectCullFace(matrix, PrimitiveType.TRIANGLES, CullFace.BACK);
    expectCullFace(matrix, PrimitiveType.TRIANGLE_STRIP, CullFace.BACK);
    expectCullFace(matrix, PrimitiveType.TRIANGLE_FAN, CullFace.BACK);
  });

  it("getCullFace return CullFace.FRONT when determinant is less than zero", function () {
    const matrix = Matrix4.fromUniformScale(-1.0);
    expectCullFace(matrix, PrimitiveType.TRIANGLES, CullFace.FRONT);
    expectCullFace(matrix, PrimitiveType.TRIANGLE_STRIP, CullFace.FRONT);
    expectCullFace(matrix, PrimitiveType.TRIANGLE_FAN, CullFace.FRONT);
  });

  it("sanitizeGlslIdentifier removes non-alphanumeric characters", function () {
    const identifier = "temperature ℃";
    const result = ModelUtility.sanitizeGlslIdentifier(identifier);
    expect(result).toEqual("temperature_");
  });

  it("sanitizeGlslIdentifier removes consecutive underscores", function () {
    const identifier = "custom__property";
    const result = ModelUtility.sanitizeGlslIdentifier(identifier);
    expect(result).toEqual("custom_property");
  });

  it("sanitizeGlslIdentifier removes gl_ prefix", function () {
    const identifier = "gl_customProperty";
    const result = ModelUtility.sanitizeGlslIdentifier(identifier);
    expect(result).toEqual("customProperty");
  });

  it("sanitizeGlslIdentifier adds underscore to digit identifier", function () {
    const identifier = "1234";
    const result = ModelUtility.sanitizeGlslIdentifier(identifier);
    expect(result).toEqual("_1234");
  });

  it("sanitizeGlslIdentifier handles all cases", function () {
    const identifier = "gl_1st__test℃_variable";
    const result = ModelUtility.sanitizeGlslIdentifier(identifier);
    expect(result).toEqual("_1st_test_variable");
  });

  it("checkSupportedExtensions throws for unsupported extension", function () {
    const extensionsRequired = [
      "AGI_articulations",
      "NOT_supported_extension",
      "CESIUM_primitive_outline",
    ];
    expect(function () {
      ModelUtility.checkSupportedExtensions(extensionsRequired);
    }).toThrowError();
  });

  it("checkSupportedExtensions doesn't throw for supported extensions", function () {
    const extensionsRequired = [
      "AGI_articulations",
      "CESIUM_mesh_vector",
      "CESIUM_primitive_outline",
    ];
    expect(function () {
      ModelUtility.checkSupportedExtensions(extensionsRequired);
    }).not.toThrowError();
  });
});
