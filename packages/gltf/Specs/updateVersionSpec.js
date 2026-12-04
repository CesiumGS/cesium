import {
  Cartesian3,
  Math as CesiumMath,
  Quaternion,
  WebGLConstants,
} from "@cesium/core";
import {
  addPipelineExtras,
  numberOfComponentsForType,
  updateVersion,
} from "../index.js";
import ForEach from "../Source/ForEach.js";
import readAccessorPacked from "../Source/readAccessorPacked.js";

const gltf1Techniques = "./Data/Models/glTF-1.0/box/box.gltf";
const gltf1TechniquesTextured =
  "./Data/Models/glTF-1.0/box-textured-embedded/box-textured-embedded.gltf";
const gltf1MaterialsCommon =
  "./Data/Models/glTF-1.0/box-materials-common/box-materials-common.gltf";
const gltf1MaterialsCommonTextured =
  "./Data/Models/glTF-1.0/box-textured-materials-common/box-textured-materials-common.gltf";
const gltf2TechniquesTextured =
  "./Data/Models/glTF-2.0/box-techniques-embedded/box-techniques-embedded.gltf";

function concatUint8Arrays(arrays) {
  const totalLength = arrays.reduce((sum, array) => sum + array.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const array of arrays) {
    result.set(array, offset);
    offset += array.length;
  }
  return result;
}

function decodeBase64(base64) {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

async function resolveBuffer(buffer, gltfUrl) {
  const uri = buffer.uri;
  let source;
  if (uri.startsWith("data:")) {
    source = decodeBase64(uri.substring(uri.indexOf(",") + 1));
  } else {
    const baseUrl = gltfUrl.substring(0, gltfUrl.lastIndexOf("/") + 1);
    const response = await fetch(baseUrl + uri);
    if (!response.ok) {
      throw new Error(`Failed to load ${baseUrl + uri}: ${response.status}`);
    }
    source = new Uint8Array(await response.arrayBuffer());
  }
  buffer.extras._pipeline.source = source;
}

// Loads a glTF fixture and populates buffer.extras._pipeline.source for each
// buffer, mirroring what gltf-pipeline's readResources did for buffers.
async function loadGltf(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to load ${url}: ${response.status}`);
  }
  const gltf = await response.json();
  addPipelineExtras(gltf);
  const promises = [];
  ForEach.buffer(gltf, function (buffer) {
    promises.push(resolveBuffer(buffer, url));
  });
  await Promise.all(promises);
  return gltf;
}

describe("updateVersion", function () {
  it("treats a glTF with no version as 1.0 and updates it to 2.0", function () {
    const gltf = {};
    const updatedGltf = updateVersion(gltf);
    expect(updatedGltf.asset.version).toEqual("2.0");
  });

  it("updates empty glTF with version from 0.8 to 2.0", function () {
    const gltf = {
      version: "0.8",
    };
    const updatedGltf = updateVersion(gltf);
    expect(updatedGltf.version).toBeUndefined();
    expect(updatedGltf.asset.version).toEqual("2.0");
  });

  it("updates empty glTF with version 1.0 to 2.0", function () {
    const gltf = {
      asset: {
        version: "1.0",
      },
    };
    const updatedGltf = updateVersion(gltf);
    expect(updatedGltf.asset.version).toEqual("2.0");
  });

  it("updates a glTF with non-standard version to 2.0", function () {
    const gltf = {
      asset: {
        version: "1.0.1",
      },
    };
    const updatedGltf = updateVersion(gltf);
    expect(updatedGltf.asset.version).toEqual("2.0");
  });

  it("does not update a glTF with an unknown version", function () {
    const gltf = {
      asset: {
        version: "3.0",
      },
    };
    const updatedGltf = updateVersion(gltf);
    expect(updatedGltf.asset.version).toEqual("3.0");
  });

  it("updates glTF from 0.8 to 2.0", function () {
    const times = [0.0, 1.0];
    const axisA = new Cartesian3(0.0, 0.0, 1.0);
    const axisB = new Cartesian3(0.0, 1.0, 0.0);
    const angleA = 0.0;
    const angleB = 0.5;
    const quatA = Quaternion.fromAxisAngle(axisA, angleA);
    const quatB = Quaternion.fromAxisAngle(axisB, angleB);

    const originalBuffer = new Uint8Array(
      new Float32Array([
        times[0],
        times[1],
        axisA.x,
        axisA.y,
        axisA.z,
        angleA,
        axisB.x,
        axisB.y,
        axisB.z,
        angleB,
      ]).buffer,
    );
    const expectedBuffer = new Uint8Array(
      new Float32Array([
        times[0],
        times[1],
        quatA.x,
        quatA.y,
        quatA.z,
        quatA.w,
        quatB.x,
        quatB.y,
        quatB.z,
        quatB.w,
      ]).buffer,
    );

    const gltf = {
      version: "0.8",
      asset: {
        profile: "WebGL 1.0",
      },
      allExtensions: ["extension"],
      lights: {
        someLight: true,
      },
      buffers: {
        buffer: {
          extras: {
            _pipeline: {
              source: originalBuffer,
            },
          },
        },
      },
      bufferViews: {
        bufferViewTime: {
          buffer: "buffer",
          byteLength: 8,
          byteOffset: 0,
        },
        bufferViewRotation: {
          buffer: "buffer",
          byteLength: 32,
          byteOffset: 8,
        },
      },
      accessors: {
        accessorTime: {
          bufferView: "bufferViewTime",
          byteOffset: 0,
          byteStride: 0,
          componentType: WebGLConstants.FLOAT,
          count: 2,
          type: "SCALAR",
        },
        accessorRotation: {
          bufferView: "bufferViewRotation",
          byteOffset: 0,
          byteStride: 0,
          componentType: WebGLConstants.FLOAT,
          count: 2,
          type: "VEC4",
        },
      },
      animations: {
        animationNode: {
          channels: [
            {
              sampler: "sampler",
              target: {
                id: "node",
                path: "rotation",
              },
            },
          ],
          count: 2,
          parameters: {
            time: "accessorTime",
            rotation: "accessorRotation",
          },
          samplers: {
            sampler: {
              input: "time",
              interpolation: "LINEAR",
              output: "rotation",
            },
          },
        },
        animationNodeOther: {
          channels: [
            {
              sampler: "sampler",
              target: {
                id: "nodeOther",
                path: "rotation",
              },
            },
          ],
          count: 2,
          parameters: {
            time: "accessorTime",
            rotation: "accessorRotation",
          },
          samplers: {
            sampler: {
              input: "time",
              interpolation: "LINEAR",
              output: "rotation",
            },
          },
        },
      },
      materials: {
        material: {
          instanceTechnique: {
            technique: "technique",
            values: {
              diffuse: [0.0, 0.0, 0.0, 0.5],
            },
          },
        },
      },
      meshes: {
        mesh: {
          primitives: [
            {
              attributes: {},
              primitive: WebGLConstants.TRIANGLES,
            },
          ],
        },
      },
      nodes: {
        node: {
          rotation: [0.0, 0.0, 1.0, 0.0],
          instanceSkin: {
            skeletons: ["skeleton"],
            skin: "skin",
            meshes: ["mesh"],
          },
        },
        nodeOther: {
          rotation: [0.0, 0.0, 1.0, 0.0],
        },
        skeleton: {
          jointName: "skeleton",
        },
      },
      programs: {
        program: {
          fragmentShader: "fs",
          vertexShader: "vs",
        },
      },
      shaders: {
        fs: {
          type: WebGLConstants.FRAGMENT_SHADER,
          uri: "data:,",
        },
        vs: {
          type: WebGLConstants.VERTEX_SHADER,
          uri: "data:,",
        },
      },
      skins: {
        skin: {},
      },
      techniques: {
        technique: {
          parameters: {
            position: {
              semantic: "POSITION",
            },
            diffuse: {
              type: WebGLConstants.FLOAT_VEC4,
            },
          },
          pass: "pass",
          passes: {
            pass: {
              instanceProgram: {
                attributes: {
                  a_position: "position",
                },
                program: "program",
                uniforms: {
                  u_diffuse: "diffuse",
                },
              },
              states: {
                enable: [WebGLConstants.BLEND],
              },
            },
          },
        },
      },
    };

    const updatedGltf = updateVersion(gltf);

    // Asset updates: version set to 2.0, profile removed
    expect(updatedGltf.asset.version).toEqual("2.0");
    expect(updatedGltf.asset.profile).toBeUndefined();

    // Top-level version removed
    expect(updatedGltf.version).toBeUndefined();

    // allExtensions renamed to extensionsUsed
    expect(updatedGltf.extensionsUsed).toEqual(["extension"]);
    expect(updatedGltf.allExtensions).toBeUndefined();

    // updatedGltf.lights removed
    expect(updatedGltf.lights).toBeUndefined();
    expect(updatedGltf.extensions).toBeUndefined();

    // material.instanceTechnique and technique pass converted to a PBR material
    const material = updatedGltf.materials[0];
    expect(material.instanceTechnique).toBeUndefined();
    expect(material.technique).toBeUndefined();
    expect(material.values).toBeUndefined();
    expect(material.pbrMetallicRoughness.baseColorFactor).toEqual([
      0.0, 0.0, 0.0, 0.5,
    ]);
    expect(material.alphaMode).toBe("BLEND");
    expect(material.doubleSided).toBe(true);
    expect(updatedGltf.techniques).toBeUndefined();

    // primitive.primitive renamed to primitive.mode
    const primitive = updatedGltf.meshes[0].primitives[0];
    expect(primitive.primitive).toBeUndefined();
    expect(primitive.mode).toEqual(WebGLConstants.TRIANGLES);

    // node.instanceSkin is split into node.skin, node.mesh, and skin.skeleton
    const node = getNodeByName(updatedGltf, "node");
    const skeleton = getNodeByName(updatedGltf, "skeleton");
    expect(node.instanceSkin).toBeUndefined();
    expect(node.mesh).toBe(0);
    expect(node.skin).toBe(0);
    expect(updatedGltf.skins[0].skeleton).toBe(
      updatedGltf.nodes.indexOf(skeleton),
    );

    // Node rotation converted from axis-angle to quaternion
    expect(node.rotation).toEqual([0.0, 0.0, 0.0, 1.0]);

    // Animation rotations converted from axis-angle to quaternion
    const { source } = updatedGltf.buffers[0].extras._pipeline;
    expect(source).toEqual(expectedBuffer);
  });

  function getNodeByName(gltf, name) {
    return ForEach.node(gltf, (node) => {
      if (node.name === name) {
        return node;
      }
    });
  }

  function getBufferViewByName(gltf, name) {
    return ForEach.bufferView(gltf, (bufferView) => {
      if (bufferView.name === name) {
        return bufferView;
      }
    });
  }

  it("updates glTF from 1.0 to 2.0", function () {
    const applicationSpecificBuffer = new Uint8Array(
      new Int16Array([-2, 1, 0, 1, 2, 3]).buffer,
    );
    const positionBuffer = new Uint8Array(new Float32Array(9).fill(1.0).buffer);
    const normalBuffer = new Uint8Array(new Float32Array(9).fill(2.0).buffer);
    const texcoordBuffer = new Uint8Array(new Float32Array(6).fill(3.0).buffer);
    const source = concatUint8Arrays([
      applicationSpecificBuffer,
      positionBuffer,
      normalBuffer,
      texcoordBuffer,
    ]);

    const gltf = {
      asset: {
        profile: {
          api: "WebGL",
          version: "1.0.3",
        },
        version: "1.0",
      },
      animations: {
        animation: {
          samplers: {
            sampler: {
              input: "INPUT",
              output: "OUTPUT",
            },
          },
          parameters: {
            INPUT: "accessor_input",
            OUTPUT: "accessor_output",
          },
        },
      },
      extensionsUsed: [
        "KHR_materials_common",
        "WEB3D_quantized_attributes",
        "UNKOWN_EXTENSION",
      ],
      extensions: {
        KHR_materials_common: {
          lights: {
            directionalLight: {
              directional: {
                color: [1, 0, 0],
              },
              type: "directional",
            },
          },
        },
      },
      meshes: {
        mesh: {
          primitives: [
            {
              attributes: {
                POSITION: "accessor_position",
                NORMAL: "accessor_normal",
                TEXCOORD: "accessor_texcoord",
                COLOR: "accessor_color",
                JOINT: "accessor_joint",
                WEIGHT: "accessor_weight",
                APPLICATIONSPECIFIC: "accessor",
                _TEMPERATURE: "accessor_temperature",
              },
              indices: "accessor_indices",
            },
          ],
        },
      },
      materials: {
        material: {
          technique: "technique",
          values: {
            lightAttenuation: 2.0,
            diffuse: [0.0, 0.0, 0.0, 0.5],
          },
        },
      },
      techniques: {
        technique: {
          states: {
            enable: [
              WebGLConstants.SCISSOR_TEST,
              WebGLConstants.BLEND,
              WebGLConstants.CULL_FACE,
            ],
            functions: {
              blendColor: [-1.0, 0.0, 0.0, 2.0],
              blendEquationSeparate: [
                WebGLConstants.FUNC_SUBTRACT,
                WebGLConstants.FUNC_SUBTRACT,
              ],
              depthRange: [1.0, -1.0],
              scissor: [0.0, 0.0, 0.0, 0.0],
            },
          },
          attributes: {
            a_application: "application",
            a_joints: "joints",
            a_weights: "weights",
          },
          uniforms: {
            u_lightAttenuation: "lightAttenuation",
            u_diffuse: "diffuse",
            u_texcoord: "texcoord",
            u_color: "color",
            u_application: "application",
            u_jointMatrix: "jointMatrix",
          },
          parameters: {
            lightAttenuation: {
              value: 1.0,
            },
            diffuse: {
              type: WebGLConstants.FLOAT_VEC4,
            },
            texcoord: {
              semantic: "TEXCOORD",
            },
            color: {
              semantic: "COLOR",
            },
            joints: {
              semantic: "JOINT",
            },
            weights: {
              semantic: "WEIGHT",
            },
            application: {
              semantic: "APPLICATIONSPECIFIC",
              count: 1,
              value: 2,
            },
            jointMatrix: {
              semantic: "JOINTMATRIX",
              count: 2,
            },
          },
          program: "program_0",
        },
      },
      accessors: {
        accessor: {
          byteOffset: 0,
          bufferView: "bufferView",
          componentType: WebGLConstants.SHORT,
          count: 6,
          type: "SCALAR",
        },
        accessor_indices: {
          componentType: WebGLConstants.UNSIGNED_INT,
          count: 3,
          type: "SCALAR",
        },
        accessor_input: {
          componentType: WebGLConstants.FLOAT,
          count: 1,
          type: "SCALAR",
        },
        accessor_output: {
          componentType: WebGLConstants.FLOAT,
          count: 1,
          type: "VEC3",
        },
        accessor_position: {
          bufferView: "bufferViewAttributes",
          byteOffset: 0,
          componentType: WebGLConstants.FLOAT,
          count: 3,
          type: "VEC3",
        },
        accessor_normal: {
          bufferView: "bufferViewAttributes",
          byteOffset: 42,
          componentType: WebGLConstants.BYTE,
          count: 3,
          type: "VEC2",
        },
        accessor_texcoord: {
          bufferView: "bufferViewAttributes",
          byteOffset: 50,
          componentType: WebGLConstants.BYTE,
          count: 3,
          type: "VEC2",
        },
        accessor_color: {
          componentType: WebGLConstants.FLOAT,
          count: 3,
          type: "VEC3",
        },
        accessor_joint: {
          componentType: WebGLConstants.FLOAT,
          count: 1,
          type: "SCALAR",
        },
        accessor_weight: {
          componentType: WebGLConstants.FLOAT,
          count: 1,
          type: "SCALAR",
        },
        accessor_temperature: {
          componentType: WebGLConstants.FLOAT,
          count: 2,
          type: "SCALAR",
        },
      },
      bufferViews: {
        bufferView: {
          buffer: "buffer",
          byteOffset: 0,
        },
        bufferViewAttributes: {
          buffer: "buffer",
          byteOffset: 12,
        },
      },
      buffers: {
        buffer: {
          type: "arraybuffer",
          extras: {
            _pipeline: {
              source: source,
            },
          },
        },
      },
      cameras: {
        camera: {
          perspective: {
            aspectRatio: 0.0,
            yfov: 0.0,
          },
        },
      },
      nodes: {
        rootTransform: {
          children: ["skeletonNode", "meshNode"],
          matrix: [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1],
        },
        skeletonNode: {},
        meshNode: {
          skin: "someSkin",
          skeletons: ["skeletonNode"],
        },
        nodeWithoutChildren: {
          children: [],
          camera: 0,
        },
        nonEmptyNodeParent: {
          children: ["emptyNode"],
          scale: [1, 2, 3],
        },
        emptyNodeParent: {
          children: ["emptyNode"],
        },
        emptyNode: {
          children: [],
          matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        },
        lightNode: {
          extensions: {
            KHR_materials_common: {
              light: "directionalLight",
            },
          },
        },
      },
      programs: {
        program_0: {
          attributes: ["a_application", "a_joints", "a_weights"],
          fragmentShader: "fs",
          vertexShader: "vs",
        },
      },
      samplers: [],
      scene: "defaultScene",
      scenes: {
        defaultScene: {
          nodes: ["rootTransform", "emptyNodeParent", "lightNode"],
        },
      },
      shaders: {
        fs: {
          type: 35632,
          uri: "data:,",
        },
        vs: {
          type: 35633,
          uri: "data:,",
        },
      },
      skins: {
        someSkin: {},
      },
      textures: [
        {
          source: 0,
          format: WebGLConstants.RGBA,
          internalFormat: WebGLConstants.RGBA,
          target: WebGLConstants.TEXTURE_2D,
          type: WebGLConstants.UNSIGNED_BYTE,
        },
      ],
      glExtensionsUsed: ["OES_element_index_uint"],
    };

    const updatedGltf = updateVersion(gltf);

    // Asset updates: version set to 2.0, profile removed
    expect(updatedGltf.asset.version).toEqual("2.0");
    expect(updatedGltf.asset.profile).toBeUndefined();

    // Extensions used become extensions required
    const extensionsUsed = updatedGltf.extensionsUsed;
    expect(extensionsUsed).toEqual([
      "WEB3D_quantized_attributes",
      "UNKOWN_EXTENSION",
    ]);
    const extensionsRequired = updatedGltf.extensionsRequired;
    expect(extensionsRequired).toEqual(["WEB3D_quantized_attributes"]);

    // animation.parameters removed
    const animation = updatedGltf.animations[0];
    const sampler = animation.samplers[0];
    expect(sampler.name).toBeUndefined();
    expect(sampler.input).toEqual(2);
    expect(sampler.output).toEqual(3);
    expect(animation.parameters).toBeUndefined();

    // Empty arrays removed
    expect(updatedGltf.samplers).toBeUndefined();
    expect(
      getNodeByName(updatedGltf, "nodeWithoutChildren").children,
    ).toBeUndefined();

    // Empty nodes removed
    expect(getNodeByName(updatedGltf, "nonEmptyNodeParent")).toBeDefined();
    expect(getNodeByName(updatedGltf, "emptyNodeParent")).toBeUndefined();
    expect(getNodeByName(updatedGltf, "emptyNode")).toBeUndefined();
    expect(getNodeByName(updatedGltf, "lightNode")).toBeDefined();
    expect(updatedGltf.scenes[0].nodes.length).toBe(2);

    // Technique converted to a PBR material, using uniform names to find the base color
    const material = updatedGltf.materials[0];
    expect(material.technique).toBeUndefined();
    expect(material.values).toBeUndefined();
    expect(material.extensions).toBeUndefined();
    expect(material.pbrMetallicRoughness.baseColorFactor).toEqual([
      0.0, 0.0, 0.0, 0.5,
    ]);
    expect(material.doubleSided).toBeUndefined();
    expect(material.alphaMode).toBe("BLEND");
    expect(updatedGltf.techniques).toBeUndefined();
    expect(updatedGltf.programs).toBeUndefined();
    expect(updatedGltf.shaders).toBeUndefined();
    expect(updatedGltf.extensions).toBeUndefined();

    // TEXCOORD and COLOR are now TEXCOORD_0 and COLOR_0
    const primitive = updatedGltf.meshes[0].primitives[0];
    expect(primitive.attributes.TEXCOORD).toBeUndefined();
    expect(primitive.attributes.TEXCOORD_0).toEqual(6);
    expect(primitive.attributes.COLOR).toBeUndefined();
    expect(primitive.attributes.COLOR_0).toEqual(7);

    // JOINT is now JOINTS_0 and WEIGHT is not WEIGHTS_0
    expect(primitive.attributes.JOINT).toBeUndefined();
    expect(primitive.attributes.JOINTS_0).toEqual(8);
    expect(primitive.attributes.WEIGHT).toBeUndefined();
    expect(primitive.attributes.WEIGHTS_0).toEqual(9);

    // Underscore added to application specific attributes
    expect(primitive.attributes.APPLICATIONSPECIFIC).toBeUndefined();
    expect(primitive.attributes._APPLICATIONSPECIFIC).toEqual(0);
    expect(primitive.attributes._TEMPERATURE).toEqual(10);

    // JOINTS_0 has converted component type
    expect(updatedGltf.accessors[8].componentType).toBe(
      WebGLConstants.UNSIGNED_SHORT,
    );

    // Clamp camera parameters
    const camera = updatedGltf.cameras[0];
    expect(camera.perspective.aspectRatio).toBeUndefined();
    expect(camera.perspective.yfov).toEqual(1.0);

    // Sets byteLength for buffers and bufferViews
    const buffer = updatedGltf.buffers[0];
    expect(buffer.type).toBeUndefined();
    expect(buffer.byteLength).toEqual(source.byteLength);

    const bufferView = getBufferViewByName(updatedGltf, "bufferView");
    expect(bufferView.byteLength).toEqual(12);

    // Min and max are added to all POSITION accessors
    ForEach.accessorWithSemantic(updatedGltf, "POSITION", (accessorId) => {
      const accessor = updatedGltf.accessors[accessorId];
      expect(accessor.min.length).toEqual(
        numberOfComponentsForType(accessor.type),
      );
      expect(accessor.max.length).toEqual(
        numberOfComponentsForType(accessor.type),
      );
    });

    // Min and max are added to all animation sampler input accessors
    ForEach.animation(updatedGltf, (animation) => {
      ForEach.animationSampler(animation, (sampler) => {
        const accessor = updatedGltf.accessors[sampler.input];
        expect(accessor.min.length).toEqual(
          numberOfComponentsForType(accessor.type),
        );
        expect(accessor.max.length).toEqual(
          numberOfComponentsForType(accessor.type),
        );
      });
    });

    // byteStride moved from accessor to bufferView
    const positionAccessor =
      updatedGltf.accessors[primitive.attributes.POSITION];
    const normalAccessor = updatedGltf.accessors[primitive.attributes.NORMAL];
    const texcoordAccessor =
      updatedGltf.accessors[primitive.attributes.TEXCOORD_0];
    const positionBufferView =
      updatedGltf.bufferViews[positionAccessor.bufferView];
    const texcoordBufferView =
      updatedGltf.bufferViews[texcoordAccessor.bufferView];
    expect(positionAccessor.bufferView).toBe(1);
    expect(normalAccessor.bufferView).toBe(2);
    expect(texcoordAccessor.bufferView).toBe(2);
    expect(positionBufferView.byteLength).toBe(36);
    expect(positionBufferView.byteOffset).toBe(12); // First unrelated buffer view is 12 bytes
    expect(positionBufferView.byteStride).toBe(12);
    expect(texcoordBufferView.byteLength).toBe(50 - 42 + 6); // Padding to next buffer view
    expect(texcoordBufferView.byteOffset).toBe(42 + 12); // Byte offset of previous accessor plus byte length
    expect(texcoordBufferView.byteStride).toBe(2);
    expect(positionAccessor.byteStride).toBeUndefined();
    expect(normalAccessor.byteStride).toBeUndefined();
    expect(texcoordAccessor.byteStride).toBeUndefined();

    // glExtensionsUsed removed
    expect(updatedGltf.glExtensionsUsed).toBeUndefined();
  });

  function createTechniqueGltf(states) {
    return {
      asset: {
        version: "1.0",
      },
      materials: {
        material: {
          technique: "technique",
        },
      },
      techniques: {
        technique: {
          states: states,
        },
      },
    };
  }

  it("sets material.doubleSided if a glTF 1.0 technique does not enable CULL_FACE", function () {
    let updatedGltf = updateVersion(
      createTechniqueGltf({
        enable: [WebGLConstants.DEPTH_TEST, WebGLConstants.CULL_FACE],
      }),
    );
    expect(updatedGltf.materials[0].doubleSided).toBeUndefined();

    updatedGltf = updateVersion(
      createTechniqueGltf({
        enable: [WebGLConstants.DEPTH_TEST],
      }),
    );
    expect(updatedGltf.materials[0].doubleSided).toBe(true);

    updatedGltf = updateVersion(createTechniqueGltf(undefined));
    expect(updatedGltf.materials[0].doubleSided).toBeUndefined();
  });

  it("sets material.alphaMode if a glTF 1.0 technique enables BLEND", function () {
    let updatedGltf = updateVersion(
      createTechniqueGltf({
        enable: [WebGLConstants.DEPTH_TEST, WebGLConstants.BLEND],
      }),
    );
    expect(updatedGltf.materials[0].alphaMode).toBe("BLEND");

    updatedGltf = updateVersion(
      createTechniqueGltf({
        enable: [WebGLConstants.DEPTH_TEST],
      }),
    );
    expect(updatedGltf.materials[0].alphaMode).toBeUndefined();
  });

  it("chooses the base color texture of a glTF 1.0 technique in material value order", function () {
    const gltf = {
      asset: {
        version: "1.0",
      },
      materials: {
        material: {
          technique: "technique",
          values: {
            emission: "emissionTexture",
            diffuse: "diffuseTexture",
          },
        },
      },
      techniques: {
        technique: {
          uniforms: {
            u_diffuse: "diffuse",
            u_emission: "emission",
          },
        },
      },
      textures: {
        emissionTexture: {},
        diffuseTexture: {},
      },
    };
    const updatedGltf = updateVersion(gltf);
    expect(
      updatedGltf.materials[0].pbrMetallicRoughness.baseColorTexture,
    ).toEqual({
      index: 1,
    });
  });

  it("keeps the full byte range of a glTF 1.0 image buffer view that an accessor also references", function () {
    const gltf = {
      asset: {
        version: "1.0",
      },
      buffers: {
        buffer: {
          byteLength: 80,
        },
      },
      bufferViews: {
        bufferViewImage: {
          buffer: "buffer",
          byteOffset: 12,
          byteLength: 68,
        },
      },
      accessors: {
        accessor: {
          bufferView: "bufferViewImage",
          byteOffset: 0,
          componentType: WebGLConstants.UNSIGNED_BYTE,
          count: 1,
          type: "VEC4",
        },
      },
      images: {
        image: {
          extensions: {
            KHR_binary_glTF: {
              bufferView: "bufferViewImage",
              mimeType: "image/png",
              height: 1,
              width: 1,
            },
          },
        },
      },
    };

    const updatedGltf = updateVersion(gltf);

    const image = updatedGltf.images[0];
    const imageBufferView = updatedGltf.bufferViews[image.bufferView];
    expect(imageBufferView.byteOffset).toBe(12);
    expect(imageBufferView.byteLength).toBe(68);

    const accessor = updatedGltf.accessors[0];
    expect(accessor.bufferView).not.toBe(image.bufferView);
    const accessorBufferView = updatedGltf.bufferViews[accessor.bufferView];
    expect(accessorBufferView.byteOffset).toBe(12);
    expect(accessorBufferView.byteLength).toBe(4);
  });

  it("puts interleaved glTF 1.0 vertex attributes in one buffer view", function () {
    const gltf = {
      asset: {
        version: "1.0",
      },
      buffers: {
        buffer: {
          byteLength: 72,
          extras: {
            _pipeline: {
              source: new Uint8Array(new Float32Array(18).buffer),
            },
          },
        },
      },
      bufferViews: {
        bufferView: {
          buffer: "buffer",
          byteOffset: 0,
        },
      },
      accessors: {
        accessorPosition: {
          bufferView: "bufferView",
          byteOffset: 0,
          byteStride: 24,
          componentType: WebGLConstants.FLOAT,
          count: 3,
          type: "VEC3",
        },
        accessorNormal: {
          bufferView: "bufferView",
          byteOffset: 12,
          byteStride: 24,
          componentType: WebGLConstants.FLOAT,
          count: 3,
          type: "VEC3",
        },
      },
      meshes: {
        mesh: {
          primitives: [
            {
              attributes: {
                POSITION: "accessorPosition",
                NORMAL: "accessorNormal",
              },
            },
          ],
        },
      },
    };

    const updatedGltf = updateVersion(gltf);

    expect(updatedGltf.bufferViews.length).toBe(1);
    expect(updatedGltf.accessors[0].bufferView).toBe(0);
    expect(updatedGltf.accessors[1].bufferView).toBe(0);
    expect(updatedGltf.bufferViews[0].byteStride).toBe(24);
    expect(updatedGltf.bufferViews[0].byteLength).toBe(72);
  });

  it("keeps the values of a strided accessor in a glTF 1.0 buffer view with vertex attributes", function () {
    const values = new Float32Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    const gltf = {
      asset: {
        version: "1.0",
      },
      buffers: {
        buffer: {
          byteLength: 48,
          extras: {
            _pipeline: {
              source: new Uint8Array(values.buffer),
            },
          },
        },
      },
      bufferViews: {
        bufferView: {
          buffer: "buffer",
          byteOffset: 0,
        },
      },
      accessors: {
        accessorPosition: {
          bufferView: "bufferView",
          byteOffset: 0,
          byteStride: 12,
          componentType: WebGLConstants.FLOAT,
          count: 3,
          type: "VEC3",
        },
        // Every other float, starting at float 9: [9, 11]
        accessorStrided: {
          bufferView: "bufferView",
          byteOffset: 36,
          byteStride: 8,
          componentType: WebGLConstants.FLOAT,
          count: 2,
          type: "SCALAR",
        },
      },
      meshes: {
        mesh: {
          primitives: [
            {
              attributes: {
                POSITION: "accessorPosition",
              },
            },
          ],
        },
      },
    };

    const updatedGltf = updateVersion(gltf);

    expect(readAccessorPacked(updatedGltf, updatedGltf.accessors[1])).toEqual([
      9, 11,
    ]);
  });

  it("updates glTF 1.0 techniques to PBR materials", async function () {
    const gltf = await loadGltf(gltf1Techniques);
    const updatedGltf = updateVersion(gltf);

    const material = updatedGltf.materials[0];
    expect(material.pbrMetallicRoughness.roughnessFactor).toBe(1.0);
    expect(material.pbrMetallicRoughness.metallicFactor).toBe(0.0);
    expect(
      CesiumMath.equalsEpsilon(
        material.pbrMetallicRoughness.baseColorFactor[0],
        0.6038273388553378, // Original 0.8 before srgb -> linear conversion
        CesiumMath.EPSILON9,
      ),
    ).toBe(true);
    expect(material.pbrMetallicRoughness.baseColorFactor[1]).toBe(0.0);
    expect(material.pbrMetallicRoughness.baseColorFactor[2]).toBe(0.0);
    expect(material.pbrMetallicRoughness.baseColorFactor[3]).toBe(1.0);

    expect(updatedGltf.extensionsRequired).toBeUndefined();
    expect(updatedGltf.extensionsUsed).toBeUndefined();
    expect(material.extensions).toBeUndefined();
  });

  it("updates glTF 1.0 techniques with textures to PBR materials", async function () {
    const gltf = await loadGltf(gltf1TechniquesTextured);
    const updatedGltf = updateVersion(gltf);

    const material = updatedGltf.materials[0];
    expect(material.pbrMetallicRoughness.roughnessFactor).toBe(1.0);
    expect(material.pbrMetallicRoughness.metallicFactor).toBe(0.0);
    expect(material.pbrMetallicRoughness.baseColorTexture.index).toBe(0);
  });

  it("updates glTF 1.0 with KHR_materials_common to PBR materials", async function () {
    const gltf = await loadGltf(gltf1MaterialsCommon);
    const updatedGltf = updateVersion(gltf);

    const material = updatedGltf.materials[0];
    expect(material.pbrMetallicRoughness.roughnessFactor).toBe(1.0);
    expect(material.pbrMetallicRoughness.metallicFactor).toBe(0.0);
    expect(
      CesiumMath.equalsEpsilon(
        material.pbrMetallicRoughness.baseColorFactor[0],
        0.6038273388553378, // Original 0.8 before srgb -> linear conversion
        CesiumMath.EPSILON9,
      ),
    ).toBe(true);
    expect(material.pbrMetallicRoughness.baseColorFactor[1]).toBe(0.0);
    expect(material.pbrMetallicRoughness.baseColorFactor[2]).toBe(0.0);
    expect(material.pbrMetallicRoughness.baseColorFactor[3]).toBe(1.0);
    expect(material.doubleSided).toBe(false);
    expect(material.alphaMode).toBe("OPAQUE");

    expect(updatedGltf.extensionsRequired).toBeUndefined();
    expect(updatedGltf.extensionsUsed).toBeUndefined();
    expect(material.extensions).toBeUndefined();
  });

  it("updates glTF 1.0 with KHR_materials_common with textures to PBR materials", async function () {
    const gltf = await loadGltf(gltf1MaterialsCommonTextured);
    const updatedGltf = updateVersion(gltf);

    const material = updatedGltf.materials[0];
    expect(material.pbrMetallicRoughness.roughnessFactor).toBe(1.0);
    expect(material.pbrMetallicRoughness.metallicFactor).toBe(0.0);
    expect(material.pbrMetallicRoughness.baseColorTexture.index).toBe(0);
    expect(material.doubleSided).toBe(false);
    expect(material.alphaMode).toBe("OPAQUE");
  });

  it("updates glTF 1.0 with KHR_materials_common with CONSTANT technique to PBR materials", async function () {
    const gltf = await loadGltf(gltf1MaterialsCommon);

    const materialsCommon =
      gltf.materials["Effect-Red"].extensions.KHR_materials_common;
    materialsCommon.technique = "CONSTANT";
    const updatedGltf = updateVersion(gltf);

    const material = updatedGltf.materials[0];
    expect(material.extensions.KHR_materials_unlit).toBeDefined();
    expect(updatedGltf.extensionsUsed.indexOf("KHR_materials_unlit") !== -1);
  });

  it("updates glTF 1.0 with KHR_materials_common with CONSTANT technique to PBR materials using emissive as the base color texture when diffuse is not present", async function () {
    const gltf = await loadGltf(gltf1MaterialsCommonTextured);

    const materialsCommon =
      gltf.materials["Effect-Texture"].extensions.KHR_materials_common;
    // Move the 'diffuse' texture definition into 'emission', and expect
    // this to show up as the base color texture after the update
    materialsCommon.values.emission = materialsCommon.values.diffuse;
    delete materialsCommon.values.diffuse;
    materialsCommon.technique = "CONSTANT";
    const updatedGltf = updateVersion(gltf);

    const material = updatedGltf.materials[0];
    expect(material.pbrMetallicRoughness.baseColorTexture).toBeDefined();
    expect(material.extensions.KHR_materials_unlit).toBeDefined();
    expect(updatedGltf.extensionsUsed.indexOf("KHR_materials_unlit") !== -1);
  });

  it("updates glTF 1.0 with KHR_materials_common with other values to PBR materials", async function () {
    const gltf = await loadGltf(gltf1MaterialsCommon);

    const materialsCommon =
      gltf.materials["Effect-Red"].extensions.KHR_materials_common;

    materialsCommon.doubleSided = true;
    materialsCommon.transparent = true;
    materialsCommon.values.ambient = [0.2, 0.2, 0.2, 1.0];
    materialsCommon.values.emission = [0.2, 0.2, 0.2, 1.0];
    materialsCommon.values.transparency = 0.5;

    const updatedGltf = updateVersion(gltf);

    const material = updatedGltf.materials[0];
    expect(material.emissiveFactor).toEqual([0.2, 0.2, 0.2]);
    expect(material.doubleSided).toBe(true);
    expect(material.alphaMode).toBe("BLEND");
    expect(material.pbrMetallicRoughness.baseColorFactor[3]).toBe(0.5);
  });

  it("updates glTF 2.0 with KHR_techniques_webgl to PBR materials", async function () {
    const gltf = await loadGltf(gltf2TechniquesTextured);
    const updatedGltf = updateVersion(gltf);

    const material = updatedGltf.materials[0];
    expect(material.pbrMetallicRoughness.roughnessFactor).toBe(1.0);
    expect(material.pbrMetallicRoughness.metallicFactor).toBe(0.0);
    expect(material.pbrMetallicRoughness.baseColorTexture.index).toBe(0);

    expect(updatedGltf.extensionsRequired).toBeUndefined();
    expect(updatedGltf.extensionsUsed).toBeUndefined();
    expect(material.extensions).toBeUndefined();
  });

  it("keeps the version of glTF 2.1 with KHR_techniques_webgl and converts it to PBR materials", async function () {
    const gltf = await loadGltf(gltf2TechniquesTextured);
    gltf.asset.version = "2.1";
    const updatedGltf = updateVersion(gltf);

    expect(updatedGltf.asset.version).toEqual("2.1");
    const material = updatedGltf.materials[0];
    expect(material.pbrMetallicRoughness.baseColorTexture.index).toBe(0);
    expect(material.extensions).toBeUndefined();
  });
});
