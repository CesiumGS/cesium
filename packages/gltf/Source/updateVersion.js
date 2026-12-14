import {
  Cartesian3,
  Cartesian4,
  ComponentDatatype,
  Matrix4,
  Quaternion,
  WebGLConstants,
  clone,
  defined,
} from "@cesium/core";
import addExtensionsUsed from "./addExtensionsUsed.js";
import addToArray from "./addToArray.js";
import findAccessorMinMax from "./findAccessorMinMax.js";
import ForEach from "./ForEach.js";
import getAccessorByteStride from "./getAccessorByteStride.js";
import numberOfComponentsForType from "./numberOfComponentsForType.js";
import updateAccessorComponentTypes from "./updateAccessorComponentTypes.js";
import removeExtension from "./removeExtension.js";

/** @import { Gltf1, Gltf2 } from "../SchemaTypes/index.js"; */
/** @import { Rgba } from "./Rgba.js"; */

/**
 * @type {Object<string, function(any): void>}
 *
 * @private
 */
const updateFunctions = {
  0.8: glTF08to10,
  "1.0": glTF10to20,
  "2.0": undefined,
};

/**
 * Update a glTF 0.8 or 1.x asset to version 2.0, and convert `KHR_techniques_webgl` and
 * `KHR_materials_common` materials in an asset of any version to PBR materials.
 * Assets with other versions keep their version.
 * Applies changes made to the glTF spec between revisions so that the core library
 * only has to handle the latest version.
 *
 * @param {Gltf1 | Gltf2} gltf A javascript object containing a glTF asset.
 * @returns {Gltf2} The updated glTF asset.
 *
 * @internal
 */
function updateVersion(gltf) {
  const gltfAny = /** @type {any} */ (gltf);
  // glTF 0.8 stores its version on the root, possibly as a number
  let version = String(gltfAny.version ?? gltfAny.asset?.version ?? "1.0");
  if (version.startsWith("0.8")) {
    version = "0.8";
  } else if (version.split(".")[0] === "1") {
    // Some assets may be labeled 1.1, but glTF 1.0 is the only 1.x specification
    version = "1.0";
  }

  let updateFunction;
  if (Object.prototype.hasOwnProperty.call(updateFunctions, version)) {
    updateFunction = updateFunctions[version];
  }

  while (defined(updateFunction)) {
    updateFunction(gltfAny);
    version = gltfAny.asset.version;
    updateFunction = updateFunctions[version];
  }

  const updatedGltf = /** @type {Gltf2} */ (gltfAny);
  convertTechniquesWebglToPbr(updatedGltf);
  convertMaterialsCommonToPbr(updatedGltf);

  return updatedGltf;
}

/**
 * @param {any} gltf
 *
 * @private
 */
function updateInstanceTechniques(gltf) {
  ForEach.objectLegacy(gltf.materials, function (material) {
    const instanceTechnique = material.instanceTechnique;
    if (!defined(instanceTechnique)) {
      return;
    }

    material.technique = instanceTechnique.technique;
    material.values = instanceTechnique.values;
    delete material.instanceTechnique;
  });
}

/**
 * @param {any} gltf
 *
 * @private
 */
function setPrimitiveModes(gltf) {
  ForEach.objectLegacy(gltf.meshes, function (mesh) {
    const primitives = mesh.primitives;
    if (!defined(primitives)) {
      return;
    }

    const primitivesLength = primitives.length;
    for (let i = 0; i < primitivesLength; ++i) {
      const primitive = primitives[i];
      const defaultMode = primitive.primitive ?? WebGLConstants.TRIANGLES;
      primitive.mode = primitive.mode ?? defaultMode;
      delete primitive.primitive;
    }
  });
}

/**
 * @param {any} gltf
 *
 * @private
 */
function updateNodes(gltf) {
  const axis = new Cartesian3();
  const quat = new Quaternion();
  ForEach.objectLegacy(gltf.nodes, function (node) {
    if (defined(node.rotation)) {
      const rotation = node.rotation;
      Cartesian3.fromArray(rotation, 0, axis);
      Quaternion.fromAxisAngle(axis, rotation[3], quat);
      node.rotation = [quat.x, quat.y, quat.z, quat.w];
    }
    const instanceSkin = node.instanceSkin;
    if (defined(instanceSkin)) {
      node.skeletons = instanceSkin.skeletons;
      node.skin = instanceSkin.skin;
      node.meshes = instanceSkin.meshes;
      delete node.instanceSkin;
    }
  });
}

/**
 * @param {any} gltf
 *
 * @private
 */
function updateAnimations(gltf) {
  const accessors = gltf.accessors;
  const bufferViews = gltf.bufferViews;
  const buffers = gltf.buffers;
  /** @type {Object<string, boolean>} */
  const updatedAccessors = {};
  const axis = new Cartesian3();
  const quat = new Quaternion();
  ForEach.objectLegacy(gltf.animations, function (animation) {
    const channels = animation.channels;
    if (!defined(channels)) {
      return;
    }

    const parameters = animation.parameters;
    const samplers = animation.samplers;
    const channelsLength = channels.length;
    for (let i = 0; i < channelsLength; ++i) {
      const channel = channels[i];
      if (channel.target.path !== "rotation") {
        continue;
      }

      const accessorId = parameters[samplers[channel.sampler].output];
      if (defined(updatedAccessors[accessorId])) {
        continue;
      }
      updatedAccessors[accessorId] = true;
      const accessor = accessors[accessorId];
      const bufferView = bufferViews[accessor.bufferView];
      const buffer = buffers[bufferView.buffer];
      const source = buffer.extras._pipeline.source;
      const byteOffset =
        source.byteOffset + bufferView.byteOffset + accessor.byteOffset;
      const componentType = accessor.componentType;
      const count = accessor.count;
      const componentsLength = numberOfComponentsForType(accessor.type);
      const length = accessor.count * componentsLength;
      // @ts-expect-error https://github.com/CesiumGS/cesium/issues/13420
      const typedArray = ComponentDatatype.createArrayBufferView(
        componentType,
        source.buffer,
        byteOffset,
        length,
      );

      for (let j = 0; j < count; j++) {
        const offset = j * componentsLength;
        Cartesian3.unpack(typedArray, offset, axis);
        const angle = typedArray[offset + 3];
        Quaternion.fromAxisAngle(axis, angle, quat);
        Quaternion.pack(quat, typedArray, offset);
      }
    }
  });
}

/**
 * @param {any} gltf
 *
 * @private
 */
function removeTechniquePasses(gltf) {
  ForEach.objectLegacy(gltf.techniques, function (technique) {
    const passes = technique.passes;
    if (!defined(passes)) {
      return;
    }

    const passName = technique.pass ?? "defaultPass";
    if (Object.prototype.hasOwnProperty.call(passes, passName)) {
      const pass = passes[passName];
      technique.uniforms = technique.uniforms ?? pass.instanceProgram.uniforms;
      technique.states = technique.states ?? pass.states;
    }
    delete technique.passes;
    delete technique.pass;
  });
}

/**
 * @param {any} gltf
 *
 * @private
 */
function glTF08to10(gltf) {
  if (!defined(gltf.asset)) {
    gltf.asset = {};
  }
  gltf.asset.version = "1.0";
  // Version property should be in asset, not on the root element
  if (defined(gltf.version)) {
    delete gltf.version;
  }
  // material.instanceTechnique properties should be directly on the material
  updateInstanceTechniques(gltf);
  // primitive.primitive should be primitive.mode
  setPrimitiveModes(gltf);
  // Node rotation should be quaternion, not axis-angle
  // node.instanceSkin is deprecated
  updateNodes(gltf);
  // Animations that target rotations should be quaternion, not axis-angle
  updateAnimations(gltf);
  // technique.pass and techniques.passes are deprecated
  removeTechniquePasses(gltf);
  // gltf.allExtensions -> extensionsUsed
  if (defined(gltf.allExtensions)) {
    gltf.extensionsUsed = gltf.allExtensions;
    delete gltf.allExtensions;
  }
  // gltf.lights is not used by PBR materials
  delete gltf.lights;
}

/**
 * @param {any} gltf
 *
 * @private
 */
function removeAnimationSamplersIndirection(gltf) {
  ForEach.objectLegacy(gltf.animations, function (animation) {
    const parameters = animation.parameters;
    if (!defined(parameters)) {
      return;
    }

    ForEach.objectLegacy(animation.samplers, function (sampler) {
      sampler.input = parameters[sampler.input];
      sampler.output = parameters[sampler.output];
    });
    delete animation.parameters;
  });
}

/**
 * @param {Object<string, object>} object
 * @param {Object<string, number>} mapping
 * @returns {object[]}
 *
 * @private
 */
function objectToArray(object, mapping) {
  /** @type {object[]} */
  const array = [];
  ForEach.objectLegacy(object, function (value, id) {
    mapping[id] = array.length;
    array.push(value);
    if (!defined(value.name)) {
      value.name = id;
    }
  });
  return array;
}

/**
 * @param {any} gltf
 *
 * @private
 */
function objectsToArrays(gltf) {
  /** @type {Object<string, Object<string, number>>} */
  const globalMapping = {
    accessors: {},
    animations: {},
    buffers: {},
    bufferViews: {},
    cameras: {},
    images: {},
    materials: {},
    meshes: {},
    nodes: {},
    samplers: {},
    scenes: {},
    skins: {},
    textures: {},
    techniques: {},
  };

  // Map joint names to id names
  /** @type {Object<string, *>} */
  const jointNameToId = {};
  ForEach.objectLegacy(gltf.nodes, function (node, id) {
    const jointName = node.jointName;
    if (defined(jointName)) {
      jointNameToId[jointName] = id;
    }
  });

  // Convert top level objects to arrays
  for (const topLevelId in gltf) {
    if (
      !Object.prototype.hasOwnProperty.call(gltf, topLevelId) ||
      !defined(globalMapping[topLevelId])
    ) {
      continue;
    }

    /** @type {Object<string, number>} */
    const objectMapping = {};
    const object = gltf[topLevelId];
    gltf[topLevelId] = objectToArray(object, objectMapping);
    globalMapping[topLevelId] = objectMapping;
  }

  // Remap joint names to array indexes
  ForEach.objectLegacy(jointNameToId, function (nodeId, jointName) {
    jointNameToId[jointName] = globalMapping.nodes[nodeId];
  });

  // Fix references
  if (defined(gltf.scene)) {
    gltf.scene = globalMapping.scenes[gltf.scene];
  }
  ForEach.bufferView(gltf, function (bufferView) {
    if (defined(bufferView.buffer)) {
      bufferView.buffer = globalMapping.buffers[bufferView.buffer];
    }
  });
  ForEach.accessor(gltf, function (accessor) {
    if (defined(accessor.bufferView)) {
      accessor.bufferView = globalMapping.bufferViews[accessor.bufferView];
    }
  });
  ForEach.mesh(gltf, function (mesh) {
    ForEach.meshPrimitive(mesh, function (primitive) {
      if (defined(primitive.indices)) {
        primitive.indices = globalMapping.accessors[primitive.indices];
      }
      ForEach.meshPrimitiveAttribute(
        primitive,
        function (accessorId, semantic) {
          primitive.attributes[semantic] = globalMapping.accessors[accessorId];
        },
      );
      if (defined(primitive.material)) {
        primitive.material = globalMapping.materials[primitive.material];
      }
    });
  });
  ForEach.node(gltf, function (node) {
    let children = node.children;
    if (defined(children)) {
      const childrenLength = children.length;
      for (let i = 0; i < childrenLength; ++i) {
        children[i] = globalMapping.nodes[children[i]];
      }
    }
    if (defined(node.meshes)) {
      // Split out meshes on nodes
      const meshes = node.meshes;
      const meshesLength = meshes.length;
      if (meshesLength > 0) {
        node.mesh = globalMapping.meshes[meshes[0]];
        for (let i = 1; i < meshesLength; ++i) {
          const meshNode = {
            mesh: globalMapping.meshes[meshes[i]],
          };
          const meshNodeId = addToArray(gltf.nodes, meshNode);
          if (!defined(children)) {
            children = [];
            node.children = children;
          }
          children.push(meshNodeId);
        }
      }
      delete node.meshes;
    }
    if (defined(node.camera)) {
      node.camera = globalMapping.cameras[node.camera];
    }
    if (defined(node.skin)) {
      node.skin = globalMapping.skins[node.skin];
    }
    if (defined(node.skeletons)) {
      // Assign skeletons to skins
      const skeletons = node.skeletons;
      const skeletonsLength = skeletons.length;
      if (skeletonsLength > 0 && defined(node.skin)) {
        const skin = gltf.skins[node.skin];
        skin.skeleton = globalMapping.nodes[skeletons[0]];
      }
      delete node.skeletons;
    }
    if (defined(node.jointName)) {
      delete node.jointName;
    }
  });
  ForEach.skin(gltf, function (skin) {
    if (defined(skin.inverseBindMatrices)) {
      skin.inverseBindMatrices =
        globalMapping.accessors[skin.inverseBindMatrices];
    }
    const jointNames = skin.jointNames;
    if (defined(jointNames)) {
      const joints = [];
      const jointNamesLength = jointNames.length;
      for (let i = 0; i < jointNamesLength; ++i) {
        joints[i] = jointNameToId[jointNames[i]];
      }
      skin.joints = joints;
      delete skin.jointNames;
    }
  });
  ForEach.scene(gltf, function (scene) {
    const sceneNodes = scene.nodes;
    if (defined(sceneNodes)) {
      const sceneNodesLength = sceneNodes.length;
      for (let i = 0; i < sceneNodesLength; ++i) {
        sceneNodes[i] = globalMapping.nodes[sceneNodes[i]];
      }
    }
  });
  ForEach.animation(gltf, function (animation) {
    /** @type {Object<string, number>} */
    const samplerMapping = {};
    animation.samplers = objectToArray(animation.samplers, samplerMapping);
    ForEach.animationSampler(animation, function (sampler) {
      sampler.input = globalMapping.accessors[sampler.input];
      sampler.output = globalMapping.accessors[sampler.output];
    });
    ForEach.animationChannel(animation, function (channel) {
      channel.sampler = samplerMapping[channel.sampler];
      const target = channel.target;
      if (defined(target)) {
        target.node = globalMapping.nodes[target.id];
        delete target.id;
      }
    });
  });
  ForEach.material(gltf, function (material) {
    if (defined(material.technique)) {
      material.technique = globalMapping.techniques[material.technique];
    }
    ForEach.materialValue(material, function (value, name) {
      if (typeof value === "string") {
        material.values[name] = {
          index: globalMapping.textures[value],
        };
      }
    });
    const extensions = material.extensions;
    if (defined(extensions)) {
      const materialsCommon = extensions.KHR_materials_common;
      if (defined(materialsCommon) && defined(materialsCommon.values)) {
        ForEach.materialValue(materialsCommon, function (value, name) {
          if (typeof value === "string") {
            materialsCommon.values[name] = {
              index: globalMapping.textures[value],
            };
          }
        });
      }
    }
  });
  ForEach.image(gltf, function (image) {
    const extensions = image.extensions;
    if (defined(extensions)) {
      const binaryGltf = extensions.KHR_binary_glTF;
      if (defined(binaryGltf)) {
        image.bufferView = globalMapping.bufferViews[binaryGltf.bufferView];
        image.mimeType = binaryGltf.mimeType;
        delete extensions.KHR_binary_glTF;
      }
      if (Object.keys(extensions).length === 0) {
        delete image.extensions;
      }
    }
  });
  ForEach.texture(gltf, function (texture) {
    if (defined(texture.sampler)) {
      texture.sampler = globalMapping.samplers[texture.sampler];
    }
    if (defined(texture.source)) {
      texture.source = globalMapping.images[texture.source];
    }
  });
}

/**
 * @param {any} gltf
 *
 * @private
 */
function removeAnimationSamplerNames(gltf) {
  ForEach.animation(gltf, function (animation) {
    ForEach.animationSampler(animation, function (sampler) {
      delete sampler.name;
    });
  });
}

/**
 * @param {any} gltf
 *
 * @private
 */
function removeEmptyArrays(gltf) {
  for (const topLevelId in gltf) {
    if (!Object.prototype.hasOwnProperty.call(gltf, topLevelId)) {
      continue;
    }

    const array = gltf[topLevelId];
    if (Array.isArray(array) && array.length === 0) {
      delete gltf[topLevelId];
    }
  }
  ForEach.node(gltf, function (node) {
    if (defined(node.children) && node.children.length === 0) {
      delete node.children;
    }
  });
}

/**
 * @param {any} gltf
 *
 * @private
 */
function stripAsset(gltf) {
  const asset = gltf.asset;
  delete asset.profile;
  delete asset.premultipliedAlpha;
}

/**
 * @type {Object<string, boolean>}
 *
 * @private
 */
const knownExtensions = {
  CESIUM_RTC: true,
  WEB3D_quantized_attributes: true,
};
/**
 * @param {any} gltf
 *
 * @private
 */
function requireKnownExtensions(gltf) {
  const extensionsUsed = gltf.extensionsUsed;
  gltf.extensionsRequired = gltf.extensionsRequired ?? [];
  if (defined(extensionsUsed)) {
    const extensionsUsedLength = extensionsUsed.length;
    for (let i = 0; i < extensionsUsedLength; ++i) {
      const extension = extensionsUsed[i];
      if (defined(knownExtensions[extension])) {
        gltf.extensionsRequired.push(extension);
      }
    }
  }
}

/**
 * @param {any} gltf
 *
 * @private
 */
function removeBufferType(gltf) {
  ForEach.buffer(gltf, function (buffer) {
    delete buffer.type;
  });
}

/**
 * @param {any} gltf
 *
 * @private
 */
function removeTextureProperties(gltf) {
  ForEach.texture(gltf, function (texture) {
    delete texture.format;
    delete texture.internalFormat;
    delete texture.target;
    delete texture.type;
  });
}

/**
 * @param {any} gltf
 *
 * @private
 */
function requireAttributeSetIndex(gltf) {
  ForEach.mesh(gltf, function (mesh) {
    ForEach.meshPrimitive(mesh, function (primitive) {
      ForEach.meshPrimitiveAttribute(
        primitive,
        function (accessorId, semantic) {
          if (semantic === "TEXCOORD") {
            primitive.attributes.TEXCOORD_0 = accessorId;
          } else if (semantic === "COLOR") {
            primitive.attributes.COLOR_0 = accessorId;
          }
        },
      );
      delete primitive.attributes.TEXCOORD;
      delete primitive.attributes.COLOR;
    });
  });
}

/**
 * @type {Object<string, boolean>}
 *
 * @private
 */
const knownSemantics = {
  POSITION: true,
  NORMAL: true,
  TANGENT: true,
};
/**
 * @type {Object<string, string>}
 *
 * @private
 */
const indexedSemantics = {
  COLOR: "COLOR",
  JOINT: "JOINTS",
  JOINTS: "JOINTS",
  TEXCOORD: "TEXCOORD",
  WEIGHT: "WEIGHTS",
  WEIGHTS: "WEIGHTS",
};
/**
 * @param {any} gltf
 *
 * @private
 */
function underscoreApplicationSpecificSemantics(gltf) {
  /** @type {Object<string, *>} */
  const mappedSemantics = {};
  ForEach.mesh(gltf, function (mesh) {
    ForEach.meshPrimitive(mesh, function (primitive) {
      ForEach.meshPrimitiveAttribute(
        primitive,
        function (accessorId, semantic) {
          if (semantic.charAt(0) !== "_") {
            const setIndex = semantic.search(/_[0-9]+/g);
            let strippedSemantic = semantic;
            let suffix = "_0";
            if (setIndex >= 0) {
              strippedSemantic = semantic.substring(0, setIndex);
              suffix = semantic.substring(setIndex);
            }
            let newSemantic;
            const indexedSemantic = indexedSemantics[strippedSemantic];
            if (defined(indexedSemantic)) {
              newSemantic = indexedSemantic + suffix;
              mappedSemantics[semantic] = newSemantic;
            } else if (!defined(knownSemantics[strippedSemantic])) {
              newSemantic = `_${semantic}`;
              mappedSemantics[semantic] = newSemantic;
            }
          }
        },
      );
      ForEach.objectLegacy(
        mappedSemantics,
        function (mappedSemantic, semantic) {
          const accessorId = primitive.attributes[semantic];
          if (defined(accessorId)) {
            delete primitive.attributes[semantic];
            primitive.attributes[mappedSemantic] = accessorId;
          }
        },
      );
    });
  });
}

/**
 * @param {any} gltf
 *
 * @private
 */
function clampCameraParameters(gltf) {
  ForEach.camera(gltf, function (camera) {
    const perspective = camera.perspective;
    if (defined(perspective)) {
      const aspectRatio = perspective.aspectRatio;
      if (defined(aspectRatio) && aspectRatio === 0.0) {
        delete perspective.aspectRatio;
      }
      const yfov = perspective.yfov;
      if (defined(yfov) && yfov === 0.0) {
        perspective.yfov = 1.0;
      }
    }
  });
}

/**
 * @param {any} gltf
 * @param {any} accessor
 * @returns {number}
 *
 * @private
 */
function computeAccessorByteStride(gltf, accessor) {
  return defined(accessor.byteStride) && accessor.byteStride !== 0
    ? accessor.byteStride
    : getAccessorByteStride(gltf, accessor);
}

/**
 * @param {any} gltf
 *
 * @private
 */
function requireByteLength(gltf) {
  ForEach.buffer(gltf, function (buffer) {
    if (!defined(buffer.byteLength)) {
      buffer.byteLength = buffer.extras._pipeline.source.length;
    }
  });
  ForEach.accessor(gltf, function (accessor) {
    const bufferViewId = accessor.bufferView;
    if (defined(bufferViewId)) {
      const bufferView = gltf.bufferViews[bufferViewId];
      const accessorByteStride = computeAccessorByteStride(gltf, accessor);
      const accessorByteEnd =
        accessor.byteOffset + accessor.count * accessorByteStride;
      bufferView.byteLength = Math.max(
        bufferView.byteLength ?? 0,
        accessorByteEnd,
      );
    }
  });
}

/**
 * @param {any} gltf
 *
 * @private
 */
function moveByteStrideToBufferView(gltf) {
  const bufferViews = gltf.bufferViews;

  /** @type {Object<string, boolean>} */
  const bufferViewHasVertexAttributes = {};
  ForEach.accessorContainingVertexAttributeData(gltf, function (accessorId) {
    const accessor = gltf.accessors[accessorId];
    if (defined(accessor.bufferView)) {
      bufferViewHasVertexAttributes[accessor.bufferView] = true;
    }
  });

  /** @type {Object<string, boolean>} */
  const bufferViewHasImage = {};
  ForEach.image(gltf, function (image) {
    if (defined(image.bufferView)) {
      bufferViewHasImage[image.bufferView] = true;
    }
  });

  // Map buffer views to a list of accessors
  /** @type {Object<string, any[]>} */
  const bufferViewMap = {};
  ForEach.accessor(gltf, function (accessor) {
    if (defined(accessor.bufferView)) {
      bufferViewMap[accessor.bufferView] =
        bufferViewMap[accessor.bufferView] ?? [];
      bufferViewMap[accessor.bufferView].push(accessor);
    }
  });

  // Split accessors with different byte strides
  for (const bufferViewId in bufferViewMap) {
    if (!Object.prototype.hasOwnProperty.call(bufferViewMap, bufferViewId)) {
      continue;
    }

    const bufferView = bufferViews[bufferViewId];
    const bufferViewByteOffset = bufferView.byteOffset;
    const accessors = bufferViewMap[bufferViewId];
    accessors.sort(function (a, b) {
      return a.byteOffset - b.byteOffset;
    });
    // Writing the first group's byteStride to the buffer view changes what getAccessorByteStride returns
    const accessorByteStrides = accessors.map(function (accessor) {
      return computeAccessorByteStride(gltf, accessor);
    });
    let currentByteOffset = 0;
    let currentIndex = 0;
    const accessorsLength = accessors.length;
    for (let i = 0; i < accessorsLength; ++i) {
      const accessor = accessors[i];
      const accessorByteStride = accessorByteStrides[i];
      const accessorByteOffset = accessor.byteOffset;
      const accessorByteLength = accessor.count * accessorByteStride;
      delete accessor.byteStride;

      const hasNextAccessor = i < accessorsLength - 1;
      const nextAccessorByteStride = hasNextAccessor
        ? accessorByteStrides[i + 1]
        : undefined;
      if (accessorByteStride === nextAccessorByteStride) {
        continue;
      }

      // The first group of accessors keeps the original buffer view, unless an image needs its full byte range
      let groupBufferView = bufferView;
      if (currentIndex > 0 || bufferViewHasImage[bufferViewId]) {
        groupBufferView = clone(bufferView, true);
        const groupBufferViewId = addToArray(bufferViews, groupBufferView);
        for (let j = currentIndex; j <= i; ++j) {
          const groupAccessor = accessors[j];
          groupAccessor.bufferView = groupBufferViewId;
          groupAccessor.byteOffset =
            groupAccessor.byteOffset - currentByteOffset;
        }
      }
      if (bufferViewHasVertexAttributes[bufferViewId]) {
        groupBufferView.byteStride = accessorByteStride;
      }
      groupBufferView.byteOffset = bufferViewByteOffset + currentByteOffset;
      groupBufferView.byteLength =
        accessorByteOffset + accessorByteLength - currentByteOffset;
      // Set current byte offset to next accessor's byte offset
      currentByteOffset = hasNextAccessor
        ? accessors[i + 1].byteOffset
        : undefined;
      currentIndex = i + 1;
    }
  }
}

/**
 * @param {any} gltf
 *
 * @private
 */
function requirePositionAccessorMinMax(gltf) {
  ForEach.accessorWithSemantic(gltf, "POSITION", function (accessorId) {
    const accessor = gltf.accessors[accessorId];
    if (!defined(accessor.min) || !defined(accessor.max)) {
      const minMax = findAccessorMinMax(gltf, accessor);
      accessor.min = minMax.min;
      accessor.max = minMax.max;
    }
  });
}

/**
 * @param {any} node
 * @returns {boolean}
 *
 * @private
 */
function isNodeEmpty(node) {
  return (
    (!defined(node.children) || node.children.length === 0) &&
    (!defined(node.meshes) || node.meshes.length === 0) &&
    !defined(node.camera) &&
    !defined(node.skin) &&
    !defined(node.skeletons) &&
    !defined(node.jointName) &&
    (!defined(node.translation) ||
      Cartesian3.fromArray(node.translation).equals(Cartesian3.ZERO)) &&
    (!defined(node.scale) ||
      Cartesian3.fromArray(node.scale).equals(new Cartesian3(1.0, 1.0, 1.0))) &&
    (!defined(node.rotation) ||
      Cartesian4.fromArray(node.rotation).equals(
        new Cartesian4(0.0, 0.0, 0.0, 1.0),
      )) &&
    (!defined(node.matrix) ||
      Matrix4.fromColumnMajorArray(node.matrix).equals(Matrix4.IDENTITY)) &&
    !defined(node.extensions) &&
    !defined(node.extras)
  );
}

/**
 * @param {any} gltf
 * @param {string|number} nodeId
 *
 * @private
 */
function deleteNode(gltf, nodeId) {
  // Remove from list of nodes in scene
  ForEach.scene(gltf, function (scene) {
    const sceneNodes = scene.nodes;
    if (defined(sceneNodes)) {
      const sceneNodesLength = sceneNodes.length;
      for (let i = sceneNodesLength; i >= 0; --i) {
        if (sceneNodes[i] === nodeId) {
          sceneNodes.splice(i, 1);
          return;
        }
      }
    }
  });

  // Remove parent node's reference to this node, and delete the parent if also empty
  ForEach.node(gltf, function (parentNode, parentNodeId) {
    if (defined(parentNode.children)) {
      const index = parentNode.children.indexOf(nodeId);
      if (index > -1) {
        parentNode.children.splice(index, 1);

        if (isNodeEmpty(parentNode)) {
          deleteNode(gltf, parentNodeId);
        }
      }
    }
  });

  delete gltf.nodes[nodeId];
}

/**
 * @param {any} gltf
 *
 * @private
 */
function removeEmptyNodes(gltf) {
  ForEach.node(gltf, function (node, nodeId) {
    if (isNodeEmpty(node)) {
      deleteNode(gltf, nodeId);
    }
  });

  return gltf;
}

/**
 * @param {any} gltf
 *
 * @private
 */
function requireAnimationAccessorMinMax(gltf) {
  ForEach.animation(gltf, function (animation) {
    ForEach.animationSampler(animation, function (sampler) {
      const accessor = gltf.accessors[sampler.input];
      if (!defined(accessor.min) || !defined(accessor.max)) {
        const minMax = findAccessorMinMax(gltf, accessor);
        accessor.min = minMax.min;
        accessor.max = minMax.max;
      }
    });
  });
}

/**
 * @param {any} gltf
 *
 * @private
 */
function validatePresentAccessorMinMax(gltf) {
  ForEach.accessor(gltf, function (accessor) {
    if (defined(accessor.min) || defined(accessor.max)) {
      const minMax = findAccessorMinMax(gltf, accessor);
      if (defined(accessor.min)) {
        accessor.min = minMax.min;
      }
      if (defined(accessor.max)) {
        accessor.max = minMax.max;
      }
    }
  });
}

/**
 * @param {any} gltf
 *
 * @private
 */
function glTF10to20(gltf) {
  gltf.asset = gltf.asset ?? {};
  gltf.asset.version = "2.0";
  // Techniques are converted to PBR materials, which don't use shaders
  delete gltf.programs;
  delete gltf.shaders;
  delete gltf.glExtensionsUsed;
  // material.instanceTechnique properties should be directly on the material. instanceTechnique is a gltf 0.8 property but is seen in some 1.0 models.
  updateInstanceTechniques(gltf);
  // animation.samplers now refers directly to accessors and animation.parameters should be removed
  removeAnimationSamplersIndirection(gltf);
  // Remove empty nodes and re-assign referencing indices
  removeEmptyNodes(gltf);
  // Top-level objects are now arrays referenced by index instead of id
  objectsToArrays(gltf);
  // Animation.sampler objects cannot have names
  removeAnimationSamplerNames(gltf);
  // asset.profile no longer exists
  stripAsset(gltf);
  // Move known extensions from extensionsUsed to extensionsRequired
  requireKnownExtensions(gltf);
  // bufferView.byteLength and buffer.byteLength are required
  requireByteLength(gltf);
  // byteStride moved from accessor to bufferView
  moveByteStrideToBufferView(gltf);
  // accessor.min and accessor.max must be defined for accessors containing POSITION attributes
  requirePositionAccessorMinMax(gltf);
  // An animation sampler's input accessor must have min and max properties defined
  requireAnimationAccessorMinMax(gltf);
  // When an acccessor has a min- or max, then it is recomputed, to capture the actual
  // value, and not use the (possibly imprecise) value from the input
  validatePresentAccessorMinMax(gltf);
  // buffer.type is unnecessary and should be removed
  removeBufferType(gltf);
  // Remove format, internalFormat, target, and type
  removeTextureProperties(gltf);
  // TEXCOORD and COLOR attributes must be written with a set index (TEXCOORD_#)
  requireAttributeSetIndex(gltf);
  // Add underscores to application-specific parameters
  underscoreApplicationSpecificSemantics(gltf);
  // Accessors referenced by JOINTS_0 and WEIGHTS_0 attributes must have correct component types
  updateAccessorComponentTypes(gltf);
  // Clamp camera parameters
  clampCameraParameters(gltf);
  // Techniques are replaced by PBR materials
  convertTechniquesToPbr(gltf);
  // Remove empty arrays
  removeEmptyArrays(gltf);
}

// It's not possible to upgrade glTF 1.0 shaders to 2.0 PBR materials in a generic way,
// but we can look for certain uniform names that are commonly found in glTF 1.0 assets
// and create PBR materials out of those.
const defaultBaseColorTextureNames = [
  "u_tex",
  "u_diffuse",
  "u_emission",
  "u_diffuse_tex",
];
const defaultBaseColorFactorNames = ["u_diffuse", "u_diffuse_mat"];

/**
 * @param {Gltf2.Material} material
 *
 * @private
 */
function initializePbrMaterial(material) {
  material.pbrMetallicRoughness = defined(material.pbrMetallicRoughness)
    ? material.pbrMetallicRoughness
    : {};

  material.pbrMetallicRoughness.roughnessFactor = 1.0;
  material.pbrMetallicRoughness.metallicFactor = 0.0;
}

/**
 * @param {*} value
 * @returns {boolean}
 *
 * @private
 */
function isTexture(value) {
  return defined(value.index);
}

/**
 * @param {*} value
 * @returns {boolean}
 *
 * @private
 */
function isVec4(value) {
  return Array.isArray(value) && value.length === 4;
}

/**
 * @param {Rgba} srgb
 * @returns {Rgba}
 *
 * @private
 */
function srgbToLinear(srgb) {
  /**
   * @type {Rgba}
   *
   * @private
   */
  const linear = [0.0, 0.0, 0.0, srgb[3]];

  for (let i = 0; i < 3; i++) {
    const c = srgb[i];
    if (c <= 0.04045) {
      // eslint-disable-next-line no-loss-of-precision
      linear[i] = srgb[i] * 0.07739938080495356037151702786378;
    } else {
      linear[i] = Math.pow(
        // eslint-disable-next-line no-loss-of-precision
        (c + 0.055) * 0.94786729857819905213270142180095,
        2.4,
      );
    }
  }

  return linear;
}

/**
 * @param {Gltf2.Material} material
 * @param {Object<string, *>} values
 *
 * @private
 */
function assignBaseColorFromUniforms(material, values) {
  // Future work: convert other values like emissive, specular, etc. Only handling diffuse right now.
  ForEach.objectLegacy(
    values,
    /**
     * @param {*} value
     * @param {string} name
     */
    function (value, name) {
      if (
        defaultBaseColorTextureNames.indexOf(name) !== -1 &&
        isTexture(value)
      ) {
        initializePbrMaterial(material);
        material.pbrMetallicRoughness.baseColorTexture = value;
      } else if (
        defaultBaseColorFactorNames.indexOf(name) !== -1 &&
        isVec4(value)
      ) {
        initializePbrMaterial(material);
        material.pbrMetallicRoughness.baseColorFactor = srgbToLinear(value);
      }
    },
  );
}

/**
 * @param {any} gltf
 *
 * @private
 */
function convertTechniquesToPbr(gltf) {
  ForEach.material(gltf, function (material) {
    if (!defined(material.technique)) {
      return;
    }

    // glTF 1.0 material values are keyed by technique parameter name
    const technique = gltf.techniques[material.technique];
    /** @type {Object<string, string|number>} */
    const uniformNames = {};
    ForEach.objectLegacy(
      technique.uniforms,
      function (parameterName, uniformName) {
        uniformNames[parameterName] = uniformName;
      },
    );
    // The material value order decides which value becomes the base color
    /** @type {Object<string, *>} */
    const uniformValues = {};
    ForEach.objectLegacy(material.values, function (value, parameterName) {
      const uniformName = uniformNames[parameterName];
      if (defined(uniformName)) {
        uniformValues[uniformName] = value;
      }
    });
    assignBaseColorFromUniforms(material, uniformValues);

    const states = technique.states;
    if (defined(states)) {
      const enabled = states.enable ?? [];
      if (enabled.indexOf(WebGLConstants.BLEND) !== -1) {
        material.alphaMode = "BLEND";
      }
      if (enabled.indexOf(WebGLConstants.CULL_FACE) === -1) {
        material.doubleSided = true;
      }
    }

    delete material.technique;
    delete material.values;
  });

  delete gltf.techniques;
}

/**
 * @param {Gltf2} gltf
 *
 * @private
 */
function convertTechniquesWebglToPbr(gltf) {
  ForEach.material(gltf, function (material) {
    const techniquesWebgl = material.extensions?.KHR_techniques_webgl;
    if (defined(techniquesWebgl)) {
      assignBaseColorFromUniforms(material, techniquesWebgl.values);
    }
  });

  removeExtension(gltf, "KHR_techniques_webgl");
}

/**
 * @param {Gltf2.Material} material
 * @param {*} baseColor
 *
 * @private
 */
function assignAsBaseColor(material, baseColor) {
  if (defined(baseColor)) {
    if (isVec4(baseColor)) {
      material.pbrMetallicRoughness.baseColorFactor = srgbToLinear(baseColor);
    } else if (isTexture(baseColor)) {
      material.pbrMetallicRoughness.baseColorTexture = baseColor;
    }
  }
}

/**
 * @param {Gltf2.Material} material
 * @param {*} emissive
 *
 * @private
 */
function assignAsEmissive(material, emissive) {
  if (defined(emissive)) {
    if (isVec4(emissive)) {
      material.emissiveFactor = emissive.slice(0, 3);
    } else if (isTexture(emissive)) {
      material.emissiveTexture = emissive;
    }
  }
}

/**
 * @param {Gltf2} gltf
 *
 * @private
 */
function convertMaterialsCommonToPbr(gltf) {
  // Future work: convert KHR_materials_common lights to KHR_lights_punctual
  ForEach.material(gltf, function (material) {
    const materialsCommon = (material.extensions ?? {}).KHR_materials_common;
    if (!defined(materialsCommon)) {
      // Nothing to do
      return;
    }

    const values = materialsCommon.values ?? {};
    const ambient = values.ambient;
    const diffuse = values.diffuse;
    const emission = values.emission;
    const transparency = values.transparency;

    // These actually exist on the extension object, not the values object despite what's shown in the spec
    const doubleSided = materialsCommon.doubleSided;
    const transparent = materialsCommon.transparent;

    // Ignore specular and shininess for now because the conversion to PBR
    // isn't straightforward and depends on the technique
    initializePbrMaterial(material);

    const technique = materialsCommon.technique;
    if (technique === "CONSTANT") {
      // Add the KHR_materials_unlit extension
      addExtensionsUsed(gltf, "KHR_materials_unlit");
      material.extensions = defined(material.extensions)
        ? material.extensions
        : {};
      material.extensions["KHR_materials_unlit"] = {};

      // The CONSTANT technique does not support 'diffuse', so
      // assign either the 'emission' or the 'ambient' as the
      // base color
      assignAsBaseColor(material, emission);
      assignAsBaseColor(material, ambient);
    } else {
      // Assign the 'diffuse' as the base color, and
      // the 'ambient' or 'emissive' as the emissive
      // part if they are present.
      assignAsBaseColor(material, diffuse);
      assignAsEmissive(material, ambient);
      assignAsEmissive(material, emission);
    }

    if (defined(doubleSided)) {
      material.doubleSided = doubleSided;
    }
    if (defined(transparency)) {
      if (defined(material.pbrMetallicRoughness.baseColorFactor)) {
        material.pbrMetallicRoughness.baseColorFactor[3] *= transparency;
      } else {
        material.pbrMetallicRoughness.baseColorFactor = [1, 1, 1, transparency];
      }
    }
    if (defined(transparent)) {
      material.alphaMode = transparent ? "BLEND" : "OPAQUE";
    }
  });

  removeExtension(gltf, "KHR_materials_common");
}

export default updateVersion;
