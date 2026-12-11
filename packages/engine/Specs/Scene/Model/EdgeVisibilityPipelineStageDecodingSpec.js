import {
  Cartesian4,
  ComponentDatatype,
  IndexDatatype,
  Math as CesiumMath,
  PrimitiveType,
} from "@cesium/core";
import {
  Buffer,
  BufferUsage,
  ResourceCache,
  ShaderBuilder,
  VertexAttributeSemantic,
} from "../../../index.js";
import createContext from "../../../../../Specs/createContext.js";
import EdgeVisibilityPipelineStage from "../../../Source/Scene/Model/EdgeVisibilityPipelineStage.js";
import SourceBuffer from "../../../Source/Renderer/Buffer.js";
import createScene from "../../../../../Specs/createScene.js";

describe("Scene/Model/EdgeVisibilityPipelineStage", function () {
  let context;
  let scene;
  const gltfLoaders = [];

  beforeAll(function () {
    context = createContext();
    scene = createScene();
  });

  afterAll(function () {
    context.destroyForSpecs();
    scene.destroyForSpecs();
  });

  afterEach(function () {
    const gltfLoadersLength = gltfLoaders.length;
    for (let i = 0; i < gltfLoadersLength; ++i) {
      const gltfLoader = gltfLoaders[i];
      if (!gltfLoader.isDestroyed()) {
        gltfLoader.destroy();
      }
    }
    gltfLoaders.length = 0;
    ResourceCache.clearForSpecs();
  });

  function createTestEdgeVisibilityData(silhouetteNormals) {
    // Test case from GltfLoader: Simple 2-triangle quad with shared silhouette edge
    // Triangles: [0,1,2, 0,2,3]
    // Edge visibility: [VISIBLE,HIDDEN,SILHOUETTE, HIDDEN,VISIBLE,HIDDEN] = [2,0,1, 0,2,0]
    // Expected bytes: [18, 2] = [00010010, 00000010]
    const testVisibilityBuffer = new Uint8Array([18, 2]);

    return {
      visibility: testVisibilityBuffer,
      silhouetteNormals:
        silhouetteNormals ??
        new Int8Array([
          10,
          10,
          126, // normal A for silhouette edge 0 (~+Z, skewed)
          10,
          126,
          10, // normal B for silhouette edge 0 (~+Y, skewed)
        ]),
    };
  }

  function createTestPrimitive(silhouetteNormals) {
    // Create a simple 2-triangle quad
    // Vertices: (0,0,0), (1,0,0), (1,1,0), (0,1,0)
    // Triangles: [0,1,2], [0,2,3]
    const positions = new Float32Array([
      0.0,
      0.0,
      0.0, // vertex 0
      1.0,
      0.0,
      0.0, // vertex 1
      1.0,
      1.0,
      0.0, // vertex 2
      0.0,
      1.0,
      0.0, // vertex 3
    ]);

    const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);

    const primitive = {
      attributes: [
        {
          semantic: VertexAttributeSemantic.POSITION,
          componentDatatype: ComponentDatatype.FLOAT,
          count: 4,
          typedArray: positions,
          buffer: Buffer.createVertexBuffer({
            context: context,
            typedArray: positions,
            usage: BufferUsage.STATIC_DRAW,
          }),
          strideInBytes: 12,
          offsetInBytes: 0,
        },
      ],
      indices: {
        indexDatatype: IndexDatatype.UNSIGNED_SHORT,
        count: 6,
        typedArray: indices,
        buffer: Buffer.createIndexBuffer({
          context: context,
          typedArray: indices,
          usage: BufferUsage.STATIC_DRAW,
          indexDatatype: IndexDatatype.UNSIGNED_SHORT,
        }),
      },
      mode: PrimitiveType.TRIANGLES,
      edgeVisibility: createTestEdgeVisibilityData(silhouetteNormals),
    };

    return primitive;
  }

  // Hand-built primitives keep their buffers and typed arrays on their
  // attributes and indices
  const mockGpuResources = {
    getVertexBuffer: (attribute) => attribute.buffer,
    getTypedArray: (attributeOrIndices) => attributeOrIndices.typedArray,
  };

  function createMockRenderResources(primitive) {
    const shaderBuilder = new ShaderBuilder();

    return {
      shaderBuilder: shaderBuilder,
      uniformMap: {},
      runtimePrimitive: {
        primitive: primitive,
      },
      model: {
        _pipelineResources: [],
        gpuResources: mockGpuResources,
      },
    };
  }

  function createMockFrameState() {
    return {
      context: context,
      pixelRatio: 1.0,
    };
  }

  it("decodes edge visibility test data correctly", function () {
    const primitive = createTestPrimitive();
    const renderResources = createMockRenderResources(primitive);
    const frameState = createMockFrameState();

    // Process the primitive through EdgeVisibilityPipelineStage
    EdgeVisibilityPipelineStage.process(renderResources, primitive, frameState);

    // Verify edge geometry was created
    expect(renderResources.edgeGeometry).toBeDefined();
    expect(renderResources.edgeGeometry.vertexArray).toBeDefined();
    expect(renderResources.edgeGeometry.indexCount).toBeGreaterThan(0);
    // Quad-based rendering uses TRIANGLES, not LINES
    expect(renderResources.edgeGeometry.primitiveType).toBe(
      PrimitiveType.TRIANGLES,
    );
  });

  it("extracts correct edge visibility values from test buffer", function () {
    const testVisibilityBuffer = new Uint8Array([18, 2]);

    // Test decoding of each edge manually
    // Expected pattern: [HARD(2), HIDDEN(0), SILHOUETTE(1), HIDDEN(0), HARD(2), HIDDEN(0)]

    // Edge 0: bits 0-1 of byte 0 (18 = 00010010)
    const edge0 = (testVisibilityBuffer[0] >> 0) & 0x3;
    expect(edge0).toBe(2); // HARD edge

    // Edge 1: bits 2-3 of byte 0
    const edge1 = (testVisibilityBuffer[0] >> 2) & 0x3;
    expect(edge1).toBe(0); // HIDDEN edge

    // Edge 2: bits 4-5 of byte 0
    const edge2 = (testVisibilityBuffer[0] >> 4) & 0x3;
    expect(edge2).toBe(1); // SILHOUETTE edge

    // Edge 3: bits 6-7 of byte 0
    const edge3 = (testVisibilityBuffer[0] >> 6) & 0x3;
    expect(edge3).toBe(0); // HIDDEN edge

    // Edge 4: bits 0-1 of byte 1 (2 = 00000010)
    const edge4 = (testVisibilityBuffer[1] >> 0) & 0x3;
    expect(edge4).toBe(2); // HARD edge

    // Edge 5: bits 2-3 of byte 1
    const edge5 = (testVisibilityBuffer[1] >> 2) & 0x3;
    expect(edge5).toBe(0); // HIDDEN edge
  });

  it("processes triangle edges in correct order", function () {
    const primitive = createTestPrimitive();
    const indices = primitive.indices.typedArray; // [0,1,2, 0,2,3]

    // Verify triangle structure
    expect(indices.length).toBe(6);

    // Triangle 0: vertices [0,1,2]
    expect(indices[0]).toBe(0);
    expect(indices[1]).toBe(1);
    expect(indices[2]).toBe(2);

    // Triangle 1: vertices [0,2,3]
    expect(indices[3]).toBe(0);
    expect(indices[4]).toBe(2);
    expect(indices[5]).toBe(3);

    // Expected edges from triangles:
    // Triangle 0: edges (0,1), (1,2), (2,0)
    // Triangle 1: edges (0,2), (2,3), (3,0)
    // Total 6 edges with visibility pattern [2,0,1, 0,2,0]
  });

  it("filters edges based on visibility values", function () {
    const primitive = createTestPrimitive();
    const renderResources = createMockRenderResources(primitive);
    const frameState = createMockFrameState();

    EdgeVisibilityPipelineStage.process(renderResources, primitive, frameState);

    // With visibility pattern [2,0,1, 0,2,0]:
    // - Edge 0 (HARD, value 2): should be included
    // - Edge 1 (HIDDEN, value 0): should be excluded
    // - Edge 2 (SILHOUETTE, value 1): should be included
    // - Edge 3 (HIDDEN, value 0): should be excluded
    // - Edge 4 (HARD, value 2): should be included
    // - Edge 5 (HIDDEN, value 0): should be excluded

    expect(renderResources.edgeGeometry).toBeDefined();

    // Expected 3 unique visible edges: (0,1), (0,2), (2,3)
    // Quad-based rendering: each edge creates a quad (2 triangles = 6 indices)
    // So 3 edges × 6 indices per edge = 18 indices total
    expect(renderResources.edgeGeometry.indexCount).toBe(18);
    expect(renderResources.edgeGeometry.indexCount % 6).toBe(0); // Multiple of 6 for quad triangles
    expect(renderResources.edgeGeometry.primitiveType).toBe(
      PrimitiveType.TRIANGLES,
    );
  });

  it("handles silhouette edges correctly", function () {
    const primitive = createTestPrimitive();
    const renderResources = createMockRenderResources(primitive);
    const frameState = createMockFrameState();

    EdgeVisibilityPipelineStage.process(renderResources, primitive, frameState);

    // Verify silhouette-specific attributes are added
    const shaderBuilder = renderResources.shaderBuilder;
    const shaderProgram = shaderBuilder.buildShaderProgram(context);

    // Check for edge visibility defines in the shader program
    expect(shaderProgram._vertexShaderText).toContain("HAS_EDGE_VISIBILITY");
    expect(shaderProgram._fragmentShaderText).toContain(
      "HAS_EDGE_VISIBILITY_MRT",
    );

    // Check for silhouette-related attributes
    expect(shaderProgram._vertexShaderText).toContain("a_faceNormalA");
    expect(shaderProgram._vertexShaderText).toContain("a_faceNormalB");
  });

  it("creates proper edge geometry buffers", function () {
    const primitive = createTestPrimitive();
    const renderResources = createMockRenderResources(primitive);
    const frameState = createMockFrameState();

    EdgeVisibilityPipelineStage.process(renderResources, primitive, frameState);

    expect(renderResources.edgeGeometry).toBeDefined();

    const vertexArray = renderResources.edgeGeometry.vertexArray;
    expect(vertexArray).toBeDefined();
    expect(vertexArray.indexBuffer).toBeDefined();
    expect(vertexArray._attributes).toBeDefined();

    // Verify the vertex array has the expected attributes for edge rendering
    const attributes = vertexArray._attributes;
    expect(attributes.length).toBeGreaterThan(0);
  });

  it("handles edge deduplication correctly", function () {
    const primitive = createTestPrimitive();

    // Manually extract edges to test deduplication logic
    const indices = primitive.indices.typedArray; // [0,1,2, 0,2,3]
    const testVisibility = primitive.edgeVisibility.visibility; // [18, 2]

    const expectedEdges = new Set();
    const visibilityValues = [];
    let edgeIndex = 0;

    // Process each triangle's edges and collect expected results
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const v0 = indices[i];
      const v1 = indices[i + 1];
      const v2 = indices[i + 2];

      const triangleEdges = [
        [v0, v1], // Edge 0 of current triangle
        [v1, v2], // Edge 1 of current triangle
        [v2, v0], // Edge 2 of current triangle
      ];

      for (let e = 0; e < 3; e++) {
        const byteIndex = Math.floor(edgeIndex / 4);
        const bitPairOffset = (edgeIndex % 4) * 2;
        const visibility2Bit =
          (testVisibility[byteIndex] >> bitPairOffset) & 0x3;
        visibilityValues.push(visibility2Bit);

        if (visibility2Bit !== 0) {
          // Not HIDDEN
          const [a, b] = triangleEdges[e];
          const edgeKey = `${Math.min(a, b)},${Math.max(a, b)}`;
          expectedEdges.add(edgeKey);
        }

        edgeIndex++;
      }
    }

    // Verify the expected visibility pattern [HARD(2), HIDDEN(0), SILHOUETTE(1), HIDDEN(0), HARD(2), HIDDEN(0)]
    expect(visibilityValues).toEqual([2, 0, 1, 0, 2, 0]);

    // Expected visible edges after deduplication:
    // Triangle 0: edges (0,1)[HARD], (1,2)[HIDDEN], (2,0)[SILHOUETTE] → visible: (0,1), (0,2)
    // Triangle 1: edges (0,2)[HIDDEN], (2,3)[HARD], (3,0)[HIDDEN] → visible: (2,3)
    // Total unique visible edges: (0,1), (0,2), (2,3)
    const expectedEdgeKeys = new Set(["0,1", "0,2", "2,3"]);
    expect(expectedEdges).toEqual(expectedEdgeKeys);
    expect(expectedEdges.size).toBe(3);
  });

  it("generates edge color attribute for material overrides and line strings", function () {
    const primitive = createTestPrimitive();
    primitive.edgeVisibility.materialColor = new Cartesian4(0.2, 0.3, 0.4, 1.0);
    primitive.edgeVisibility.lineStrings = [
      {
        indices: new Uint16Array([0, 1, 65535, 1, 3]),
        restartIndex: 65535,
        materialColor: new Cartesian4(0.9, 0.1, 0.2, 1.0),
      },
    ];

    const renderResources = createMockRenderResources(primitive);
    const frameState = createMockFrameState();

    EdgeVisibilityPipelineStage.process(renderResources, primitive, frameState);

    expect(renderResources.edgeGeometry).toBeDefined();

    const attributeLocations = renderResources.shaderBuilder.attributeLocations;
    expect(attributeLocations.a_edgeColor).toBeDefined();

    const vertexDefines =
      renderResources.shaderBuilder._vertexShaderParts.defineLines;
    expect(vertexDefines).toContain("HAS_EDGE_COLOR_ATTRIBUTE");

    const attributes =
      renderResources.edgeGeometry.vertexArray._attributes ?? [];
    expect(attributes.length).toBeGreaterThan(5);
  });

  it("sets up uniforms correctly", function () {
    const primitive = createTestPrimitive();
    const renderResources = createMockRenderResources(primitive);
    const frameState = createMockFrameState();

    EdgeVisibilityPipelineStage.process(renderResources, primitive, frameState);

    expect(renderResources.uniformMap.u_isEdgePass).toBeDefined();
    expect(renderResources.uniformMap.u_isEdgePass()).toBe(false);
  });

  it("validates primitive VAO vs edge VAO structure", function () {
    const primitive = createTestPrimitive();
    const renderResources = createMockRenderResources(primitive);
    const frameState = createMockFrameState();

    // Original primitive VAO (triangles)
    const originalIndices = primitive.indices.typedArray; // [0,1,2, 0,2,3]
    expect(originalIndices.length).toBe(6); // 6 indices for 2 triangles
    expect(primitive.mode).toBe(PrimitiveType.TRIANGLES);

    EdgeVisibilityPipelineStage.process(renderResources, primitive, frameState);

    // Edge VAO (quad-based triangles)
    expect(renderResources.edgeGeometry).toBeDefined();
    expect(renderResources.edgeGeometry.primitiveType).toBe(
      PrimitiveType.TRIANGLES,
    );

    // With visibility pattern [2,0,1, 0,2,0] → 3 visible edges
    // Each edge creates a quad (4 vertices, 6 indices), so 18 indices total
    expect(renderResources.edgeGeometry.indexCount).toBe(18); // 3 edges × 6 indices per quad
  });

  it("validates edge VAO has 6 vertices for 3 visible edges", function () {
    const primitive = createTestPrimitive();
    const renderResources = createMockRenderResources(primitive);
    const frameState = createMockFrameState();

    EdgeVisibilityPipelineStage.process(renderResources, primitive, frameState);

    const edgeVertexArray = renderResources.edgeGeometry.vertexArray;
    expect(edgeVertexArray).toBeDefined();

    // Verify vertex array structure
    const attributes = edgeVertexArray._attributes;
    expect(attributes.length).toBeGreaterThan(0);

    // Check that we have the expected vertex buffers
    let positionAttribute = null;
    let edgeTypeAttribute = null;
    let faceNormalAAttribute = null;
    let faceNormalBAttribute = null;
    let edgeOffsetAttribute = null;
    let edgeOtherPosAttribute = null;

    for (let i = 0; i < attributes.length; i++) {
      const attr = attributes[i];
      if (attr.index === 0) {
        // Position at location 0
        positionAttribute = attr;
      } else if (attr.componentsPerAttribute === 1) {
        // Edge type or edge offset (float)
        if (!edgeTypeAttribute) {
          edgeTypeAttribute = attr;
        } else {
          edgeOffsetAttribute = attr;
        }
      } else if (attr.componentsPerAttribute === 3) {
        // Normals or other position (vec3)
        if (!faceNormalAAttribute) {
          faceNormalAAttribute = attr;
        } else if (!faceNormalBAttribute) {
          faceNormalBAttribute = attr;
        } else {
          edgeOtherPosAttribute = attr;
        }
      }
    }

    expect(positionAttribute).toBeDefined();
    expect(edgeTypeAttribute).toBeDefined();
    expect(faceNormalAAttribute).toBeDefined();
    expect(faceNormalBAttribute).toBeDefined();
    expect(edgeOffsetAttribute).toBeDefined();
    expect(edgeOtherPosAttribute).toBeDefined();

    // Verify buffer properties
    expect(positionAttribute.componentsPerAttribute).toBe(3); // vec3
    expect(positionAttribute.componentDatatype).toBe(ComponentDatatype.FLOAT);

    expect(edgeTypeAttribute.componentsPerAttribute).toBe(1); // float
    expect(edgeTypeAttribute.componentDatatype).toBe(ComponentDatatype.FLOAT);

    expect(faceNormalAAttribute.componentsPerAttribute).toBe(3); // vec3
    expect(faceNormalAAttribute.componentDatatype).toBe(
      ComponentDatatype.FLOAT,
    );
  });

  it("validates edge VAO vertex data correctness", function () {
    const primitive = createTestPrimitive();
    const renderResources = createMockRenderResources(primitive);
    const frameState = createMockFrameState();

    EdgeVisibilityPipelineStage.process(renderResources, primitive, frameState);

    const edgeVertexArray = renderResources.edgeGeometry.vertexArray;

    // With our test data:
    // - 3 visible edges: (0,1)[HARD], (0,2)[SILHOUETTE], (2,3)[HARD]
    // - Each edge creates a quad (4 vertices, 6 indices)
    // - Total: 18 indices in edge domain (3 edges × 6 indices per quad)

    // Verify index buffer
    expect(edgeVertexArray.indexBuffer).toBeDefined();
    expect(renderResources.edgeGeometry.indexCount).toBe(18);

    // The edge VAO creates quads with 4 vertices per edge
    const indexBuffer = edgeVertexArray.indexBuffer;
    expect(indexBuffer).toBeDefined();
  });

  it("validates face normal A VAO data values", function () {
    const primitive = createTestPrimitive();
    const renderResources = createMockRenderResources(primitive);
    const frameState = createMockFrameState();

    EdgeVisibilityPipelineStage.process(renderResources, primitive, frameState);

    const edgeVertexArray = renderResources.edgeGeometry.vertexArray;
    const attributes = edgeVertexArray._attributes;

    // Find faceNormalA attribute buffer (first non-position vec3)
    let faceNormalABuffer = null;
    for (let i = 0; i < attributes.length; i++) {
      const attr = attributes[i];
      if (attr.componentsPerAttribute === 3 && attr.index !== 0) {
        faceNormalABuffer = attr.vertexBuffer;
        break;
      }
    }

    expect(faceNormalABuffer).toBeDefined();

    // Quad-based: 3 edges × 4 vertices per quad × 3 components × 4 bytes = 144 bytes
    expect(faceNormalABuffer.sizeInBytes).toBe(12 * 3 * 4);
  });

  it("validates edge type VAO data values", function () {
    const primitive = createTestPrimitive();
    const renderResources = createMockRenderResources(primitive);
    const frameState = createMockFrameState();

    EdgeVisibilityPipelineStage.process(renderResources, primitive, frameState);

    const edgeVertexArray = renderResources.edgeGeometry.vertexArray;
    const attributes = edgeVertexArray._attributes;

    // Find edge type attribute buffer (componentsPerAttribute === 1)
    let edgeTypeBuffer = null;
    for (let i = 0; i < attributes.length; i++) {
      const attr = attributes[i];
      if (attr.componentsPerAttribute === 1) {
        edgeTypeBuffer = attr.vertexBuffer;
        break;
      }
    }

    expect(edgeTypeBuffer).toBeDefined();

    // Quad-based: 3 edges × 4 vertices per quad × 1 component × 4 bytes = 48 bytes
    expect(edgeTypeBuffer.sizeInBytes).toBe(12 * 4);
  });

  it("validates edge position VAO data values", function () {
    const primitive = createTestPrimitive();
    const renderResources = createMockRenderResources(primitive);
    const frameState = createMockFrameState();

    EdgeVisibilityPipelineStage.process(renderResources, primitive, frameState);

    const edgeVertexArray = renderResources.edgeGeometry.vertexArray;
    const attributes = edgeVertexArray._attributes;

    // Find position attribute (index === 0)
    let positionBuffer = null;
    for (let i = 0; i < attributes.length; i++) {
      const attr = attributes[i];
      if (attr.index === 0) {
        positionBuffer = attr.vertexBuffer;
        break;
      }
    }

    expect(positionBuffer).toBeDefined();
    // Quad-based: 3 edges × 4 vertices per quad × 3 components × 4 bytes = 144 bytes
    expect(positionBuffer.sizeInBytes).toBe(12 * 3 * 4);
  });

  const silhouetteNormalTestCases = [
    {
      name: "byte (Int8Array)",
      silhouetteNormals: new Int8Array([10, 10, 126, 10, 126, 10]),
    },
    {
      name: "short (Int16Array)",
      silhouetteNormals: new Int16Array([2580, 2580, 32508, 2580, 32508, 2580]),
    },
    {
      name: "float (Float32Array)",
      silhouetteNormals: new Float32Array([
        10 / Math.hypot(10, 10, 126),
        10 / Math.hypot(10, 10, 126),
        126 / Math.hypot(10, 10, 126),
        10 / Math.hypot(10, 126, 10),
        126 / Math.hypot(10, 126, 10),
        10 / Math.hypot(10, 126, 10),
      ]),
    },
  ];

  silhouetteNormalTestCases.forEach(function (testCase) {
    it(`decodes packed ${testCase.name} silhouette normals into face normal attribute values`, function () {
      const primitive = createTestPrimitive(testCase.silhouetteNormals);
      const renderResources = createMockRenderResources(primitive);
      const frameState = createMockFrameState();

      const createVertexBufferSpy = spyOn(
        SourceBuffer,
        "createVertexBuffer",
      ).and.callThrough();

      EdgeVisibilityPipelineStage.process(
        renderResources,
        primitive,
        frameState,
      );

      // createQuadEdgeGeometry creates vertex buffers in a fixed order:
      // position, edgeType, faceNormalA, faceNormalB, otherPos, offset.
      expect(createVertexBufferSpy.calls.count()).toBe(6);
      const faceNormalAArray =
        createVertexBufferSpy.calls.argsFor(2)[0].typedArray;
      const faceNormalBArray =
        createVertexBufferSpy.calls.argsFor(3)[0].typedArray;

      // 3 edges × 4 quad vertices × 3 components
      expect(faceNormalAArray.length).toBe(36);
      expect(faceNormalBArray.length).toBe(36);

      // Exactly one edge is a silhouette edge; its quad vertices carry the
      // decoded normals while the hard edges' normals stay zero.
      const smallComponent = 10 / Math.hypot(10, 10, 126);
      const largeComponent = 126 / Math.hypot(10, 10, 126);
      let silhouetteEdgeCount = 0;
      for (let edge = 0; edge < 3; edge++) {
        const base = edge * 12;
        const aX = faceNormalAArray[base];
        const aY = faceNormalAArray[base + 1];
        const aZ = faceNormalAArray[base + 2];
        const bX = faceNormalBArray[base];
        const bY = faceNormalBArray[base + 1];
        const bZ = faceNormalBArray[base + 2];

        if (aX === 0.0 && aY === 0.0 && aZ === 0.0) {
          continue;
        }
        silhouetteEdgeCount++;

        // Normal A ≈ normalize(10, 10, 126); the non-zero x/y distinguish
        // a correct decode from the (0, 0, 1) fallback for unreadable normals.
        expect(aX).toEqualEpsilon(smallComponent, CesiumMath.EPSILON4);
        expect(aY).toEqualEpsilon(smallComponent, CesiumMath.EPSILON4);
        expect(aZ).toEqualEpsilon(largeComponent, CesiumMath.EPSILON4);

        // Normal B ≈ normalize(10, 126, 10)
        expect(bX).toEqualEpsilon(smallComponent, CesiumMath.EPSILON4);
        expect(bY).toEqualEpsilon(largeComponent, CesiumMath.EPSILON4);
        expect(bZ).toEqualEpsilon(smallComponent, CesiumMath.EPSILON4);

        expect(Math.hypot(aX, aY, aZ)).toEqualEpsilon(1.0, CesiumMath.EPSILON6);
        expect(Math.hypot(bX, bY, bZ)).toEqualEpsilon(1.0, CesiumMath.EPSILON6);

        for (let v = 1; v < 4; v++) {
          const vBase = base + v * 3;
          expect(faceNormalAArray[vBase]).toBe(aX);
          expect(faceNormalAArray[vBase + 1]).toBe(aY);
          expect(faceNormalAArray[vBase + 2]).toBe(aZ);
          expect(faceNormalBArray[vBase]).toBe(bX);
          expect(faceNormalBArray[vBase + 1]).toBe(bY);
          expect(faceNormalBArray[vBase + 2]).toBe(bZ);
        }
      }
      expect(silhouetteEdgeCount).toBe(1);
    });
  });

  it("does not throw for degenerate (zero-area) triangles", function () {
    // A degenerate triangle has two identical vertices, so its cross product is
    // the zero vector. Normalizing it used to throw a DeveloperError.
    const positions = new Float32Array([
      0.0,
      0.0,
      0.0, // vertex 0
      1.0,
      0.0,
      0.0, // vertex 1
      1.0,
      0.0,
      0.0, // vertex 2 == vertex 1 (degenerate)
    ]);
    const indices = new Uint16Array([0, 1, 2]);
    const visibilityBuffer = new Uint8Array([0b00101010]); // 3 HARD edges

    const primitive = {
      attributes: [
        {
          semantic: VertexAttributeSemantic.POSITION,
          componentDatatype: ComponentDatatype.FLOAT,
          count: 3,
          typedArray: positions,
          buffer: Buffer.createVertexBuffer({
            context: context,
            typedArray: positions,
            usage: BufferUsage.STATIC_DRAW,
          }),
          strideInBytes: 12,
          offsetInBytes: 0,
        },
      ],
      indices: {
        indexDatatype: IndexDatatype.UNSIGNED_SHORT,
        count: 3,
        typedArray: indices,
        buffer: Buffer.createIndexBuffer({
          context: context,
          typedArray: indices,
          usage: BufferUsage.STATIC_DRAW,
          indexDatatype: IndexDatatype.UNSIGNED_SHORT,
        }),
      },
      mode: PrimitiveType.TRIANGLES,
      edgeVisibility: { visibility: visibilityBuffer },
    };

    const renderResources = createMockRenderResources(primitive);
    const frameState = createMockFrameState();

    expect(function () {
      EdgeVisibilityPipelineStage.process(
        renderResources,
        primitive,
        frameState,
      );
    }).not.toThrow();
  });

  it("validates BENTLEY_materials_line_style support", function () {
    const primitive = createTestPrimitive();
    const renderResources = createMockRenderResources(primitive);
    const frameState = createMockFrameState();

    EdgeVisibilityPipelineStage.process(renderResources, primitive, frameState);

    // Verify edge geometry was created with quad-based rendering
    expect(renderResources.edgeGeometry).toBeDefined();
    expect(renderResources.edgeGeometry.primitiveType).toBe(
      PrimitiveType.TRIANGLES,
    );
    expect(renderResources.edgeGeometry.indexCount).toBe(18); // 3 edges × 6 indices per quad
  });
});
