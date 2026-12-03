import {
  Cartesian3,
  Cartesian4,
  ComponentDatatype,
  Matrix4,
  Quaternion,
  WebGLConstants,
  defined,
} from "@cesium/core";
import addExtensionsUsed from "./addExtensionsUsed.js";
import addToArray from "./addToArray.js";
import findAccessorMinMax from "./findAccessorMinMax.js";
import ForEach from "./ForEach.js";
import numberOfComponentsForType from "./numberOfComponentsForType.js";
import updateAccessorComponentTypes from "./updateAccessorComponentTypes.js";
import removeExtension from "./removeExtension.js";

/** @import { Gltf1, Gltf2 } from "../SchemaTypes/index.js"; */
/** @import { Rgba } from "./Rgba.js"; */
/** @import { IdMaps, IdMapKey } from "./IdMaps.js"; */
/** @import { PipelineBuffer } from "./PipelineBuffer.js"; */

/**
 * Update a glTF 0.8 or 1.x asset to version 2.0, and convert `KHR_techniques_webgl` and
 * `KHR_materials_common` materials in an asset of any version to PBR materials.
 * Assets with other versions keep their version.
 * Applies changes made to the glTF spec between revisions so that the core library
 * only has to handle the latest version.
 *
 * @param {Gltf1 | Gltf2} gltf A javascript object containing a glTF asset. It may be modified.
 * @returns {Gltf2} The updated glTF asset, which may be a new object. Use it in place of the input.
 *
 * @internal
 */
function updateVersion(gltf) {
  // glTF 0.8 stores its version on the root, possibly as a number
  const rootVersion = /** @type {any} */ (gltf).version;
  let version = String(rootVersion ?? gltf.asset?.version ?? "1.0");
  if (version.startsWith("0.8")) {
    gltf08to1(gltf);
    version = gltf.asset.version;
  }

  /** @type {Gltf2} */
  let updatedGltf;
  // Some assets may be labeled 1.1, but glTF 1.0 is the only 1.x specification
  if (version.split(".")[0] === "1") {
    // Some glTF 1.0 assets have the glTF 0.8 material.instanceTechnique property
    updateInstanceTechniques(gltf);
    updatedGltf = gltf1to2(/** @type {Gltf1} */ (gltf));
  } else {
    updatedGltf = /** @type {Gltf2} */ (gltf);
  }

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
function gltf08to1(gltf) {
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
 * Copies id-keyed glTF 1.0 objects into an array. Each copy without a name is named
 * after its id.
 *
 * @template {{ name?: string }} T
 * @param {Record<string, T>|undefined} objects
 * @returns {T[]}
 *
 * @private
 */
function objectToArray(objects) {
  return Object.entries(objects ?? {}).map(([id, object]) => ({
    ...object,
    name: object.name ?? id,
  }));
}

/**
 * Maps each key of a glTF 1.0 object to the corresponding index in a glTF 2.0 array.
 *
 * @param {Record<string, unknown>|undefined} objects
 * @returns {Record<string, number>}
 *
 * @private
 */
function getIdMap(objects) {
  /** @type {Record<string, number>} */
  const idMap = {};
  Object.keys(objects ?? {}).forEach((id, index) => {
    idMap[id] = index;
  });
  return idMap;
}

/**
 * Converts the nodes, then splits the second and later meshes of each node into
 * child nodes, appended after the converted nodes.
 *
 * @param {Gltf1.Node[]} nodes
 * @param {IdMaps} idMaps
 * @returns {Gltf2.Node[]}
 *
 * @private
 */
function convertNodes(nodes, idMaps) {
  const convertedNodes = nodes.map((node) => convertNode(node, idMaps));

  for (let i = 0; i < nodes.length; ++i) {
    const meshIds = nodes[i].meshes ?? [];
    for (let j = 1; j < meshIds.length; ++j) {
      const meshNodeIndex = addToArray(convertedNodes, {
        mesh: idMaps.meshes[meshIds[j]],
      });
      const convertedNode = convertedNodes[i];
      convertedNode.children = convertedNode.children ?? [];
      convertedNode.children.push(meshNodeIndex);
    }
  }

  return convertedNodes;
}

/**
 * @param {Gltf1.Node} node
 * @param {IdMaps} idMaps
 * @returns {Gltf2.Node}
 *
 * @private
 */
function convertNode(node, idMaps) {
  const { camera, children, skeletons, skin, jointName, meshes, ...rest } =
    node;
  /** @type {Gltf2.Node} */
  const convertedNode = { ...rest };
  if (defined(camera)) {
    convertedNode.camera = idMaps.cameras[camera];
  }
  if (defined(children)) {
    const convertedChildren = convertNodeIds(children, idMaps.nodes);
    if (convertedChildren.length > 0) {
      convertedNode.children = convertedChildren;
    }
  }
  if (defined(skin)) {
    convertedNode.skin = idMaps.skins[skin];
  }
  if (defined(meshes) && meshes.length > 0) {
    convertedNode.mesh = idMaps.meshes[meshes[0]];
  }
  return convertedNode;
}

/**
 * Converts node ids to indices, leaving out the ids of nodes that were removed.
 *
 * @param {string[]} nodeIds
 * @param {Record<string, number>} nodeMap
 * @returns {number[]}
 *
 * @private
 */
function convertNodeIds(nodeIds, nodeMap) {
  return nodeIds
    .filter((nodeId) => defined(nodeMap[nodeId]))
    .map((nodeId) => nodeMap[nodeId]);
}

/**
 * @param {Gltf1.Scene} scene
 * @param {IdMaps} idMaps
 * @returns {Gltf2.Scene}
 *
 * @private
 */
function convertScene(scene, idMaps) {
  const { nodes, ...rest } = scene;
  /** @type {Gltf2.Scene} */
  const convertedScene = { ...rest };
  if (defined(nodes)) {
    convertedScene.nodes = convertNodeIds(nodes, idMaps.nodes);
  }
  return convertedScene;
}

/**
 * @param {Gltf1.Skin} skin
 * @param {Record<string, number>} jointNames The node index of each joint name.
 * @param {number|undefined} skeleton The node index of the skeleton of the skin.
 * @param {IdMaps} idMaps
 * @returns {Gltf2.Skin}
 *
 * @private
 */
function convertSkin(skin, jointNames, skeleton, idMaps) {
  const { inverseBindMatrices, jointNames: skinJointNames, ...rest } = skin;
  /** @type {Gltf2.Skin} */
  const convertedSkin = {
    ...rest,
    joints: (skinJointNames ?? []).map((jointName) => jointNames[jointName]),
  };
  if (defined(inverseBindMatrices)) {
    convertedSkin.inverseBindMatrices = idMaps.accessors[inverseBindMatrices];
  }
  if (defined(skeleton)) {
    convertedSkin.skeleton = skeleton;
  }
  return convertedSkin;
}

/**
 * @param {Gltf1.Node[]} nodes
 * @returns {Record<string, number>} The node index of each joint name.
 *
 * @private
 */
function getJointNames(nodes) {
  /** @type {Record<string, number>} */
  const jointNames = {};
  for (let i = 0; i < nodes.length; ++i) {
    const jointName = nodes[i].jointName;
    if (defined(jointName)) {
      jointNames[jointName] = i;
    }
  }
  return jointNames;
}

/**
 * @param {Gltf1.Node[]} nodes
 * @param {IdMaps} idMaps
 * @returns {Record<string, number>} The node index of the skeleton of each skin, by skin index.
 *
 * @private
 */
function getSkeletons(nodes, idMaps) {
  /** @type {Record<string, number>} */
  const skeletons = {};
  for (const node of nodes) {
    const { skin, skeletons: skeletonIds } = node;
    if (defined(skin) && defined(skeletonIds) && skeletonIds.length > 0) {
      skeletons[idMaps.skins[skin]] = idMaps.nodes[skeletonIds[0]];
    }
  }
  return skeletons;
}

/**
 * Deletes the empty top-level arrays. glTF 2.0 allows them to be missing but not empty.
 *
 * @param {Gltf2} gltf
 *
 * @private
 */
function removeEmptyArrays(gltf) {
  /** @type {Array<IdMapKey | "extensionsUsed" | "extensionsRequired">} */
  const arrayNames = [
    "accessors",
    "animations",
    "buffers",
    "bufferViews",
    "cameras",
    "images",
    "materials",
    "meshes",
    "nodes",
    "samplers",
    "scenes",
    "skins",
    "textures",
    "extensionsUsed",
    "extensionsRequired",
  ];
  for (const arrayName of arrayNames) {
    if (defined(gltf[arrayName]) && gltf[arrayName].length === 0) {
      delete gltf[arrayName];
    }
  }
}

/**
 * @param {Gltf1.Asset} asset
 * @returns {Gltf2.Asset}
 *
 * @private
 */
function convertAsset(asset) {
  const { profile, premultipliedAlpha, ...convertedAsset } = asset;
  return { ...convertedAsset, version: "2.0" };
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
 * @param {Gltf1.Buffer} buffer
 * @returns {Gltf2.Buffer}
 *
 * @private
 */
function convertBuffer(buffer) {
  const { type, ...convertedBuffer } = buffer;
  const pipelineBuffer = /** @type {PipelineBuffer} */ (buffer);
  return {
    ...convertedBuffer,
    byteLength:
      buffer.byteLength ?? pipelineBuffer.extras._pipeline.source.length,
  };
}

/**
 * @param {Gltf1.Texture} texture
 * @param {IdMaps} idMaps
 * @returns {Gltf2.Texture}
 *
 * @private
 */
function convertTexture(texture, idMaps) {
  const { format, internalFormat, target, type, sampler, source, ...rest } =
    texture;
  /** @type {Gltf2.Texture} */
  const convertedTexture = { ...rest };
  if (defined(sampler)) {
    convertedTexture.sampler = idMaps.samplers[sampler];
  }
  if (defined(source)) {
    convertedTexture.source = idMaps.images[source];
  }
  return convertedTexture;
}

/**
 * @param {Gltf1.Image} image
 * @param {IdMaps} idMaps
 * @returns {Gltf2.Image}
 *
 * @private
 */
function convertImage(image, idMaps) {
  const { extensions, ...rest } = image;
  /** @type {Gltf2.Image} */
  const convertedImage = { ...rest };
  if (!defined(extensions)) {
    return convertedImage;
  }

  const { KHR_binary_glTF: binaryGltf, ...otherExtensions } = extensions;
  if (defined(binaryGltf)) {
    convertedImage.bufferView = idMaps.bufferViews[binaryGltf.bufferView];
    convertedImage.mimeType = binaryGltf.mimeType;
  }
  if (Object.keys(otherExtensions).length > 0) {
    convertedImage.extensions = otherExtensions;
  }
  return convertedImage;
}

/**
 * @param {Gltf1.Mesh} mesh
 * @param {IdMaps} idMaps
 * @returns {Gltf2.Mesh}
 *
 * @private
 */
function convertMesh(mesh, idMaps) {
  const { primitives, ...rest } = mesh;
  return {
    ...rest,
    primitives: (primitives ?? []).map((primitive) =>
      convertMeshPrimitive(primitive, idMaps),
    ),
  };
}

/**
 * @param {Gltf1.Mesh.Primitive} primitive
 * @param {IdMaps} idMaps
 * @returns {Gltf2.Mesh.Primitive}
 *
 * @private
 */
function convertMeshPrimitive(primitive, idMaps) {
  const { attributes, indices, material, ...rest } = primitive;
  /** @type {Gltf2.Mesh.Primitive} */
  const convertedPrimitive = { ...rest, attributes: {} };
  for (const [semantic, accessorId] of Object.entries(attributes ?? {})) {
    convertedPrimitive.attributes[convertAttributeSemantic(semantic)] =
      idMaps.accessors[accessorId];
  }
  if (defined(indices)) {
    convertedPrimitive.indices = idMaps.accessors[indices];
  }
  if (defined(material)) {
    convertedPrimitive.material = idMaps.materials[material];
  }
  return convertedPrimitive;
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
 * @param {string} semantic
 * @returns {string}
 *
 * @private
 */
function convertAttributeSemantic(semantic) {
  if (semantic.charAt(0) === "_") {
    return semantic;
  }

  // Indexed semantics without a set index, such as TEXCOORD, get the set index _0
  const setIndex = semantic.search(/_[0-9]+/g);
  let strippedSemantic = semantic;
  let suffix = "_0";
  if (setIndex >= 0) {
    strippedSemantic = semantic.substring(0, setIndex);
    suffix = semantic.substring(setIndex);
  }
  const indexedSemantic = indexedSemantics[strippedSemantic];
  if (defined(indexedSemantic)) {
    return indexedSemantic + suffix;
  }

  // Application-specific semantics start with an underscore
  if (!defined(knownSemantics[strippedSemantic])) {
    return `_${semantic}`;
  }

  return semantic;
}

/**
 * @param {Gltf1.Animation} animation
 * @param {IdMaps} idMaps
 * @returns {Gltf2.Animation}
 *
 * @private
 */
function convertAnimation(animation, idMaps) {
  const { parameters, samplers, channels, ...rest } = animation;

  /** @type {Record<string, number>} */
  const samplerMap = {};
  /** @type {Gltf2.Animation.Sampler[]} */
  const convertedSamplers = [];
  for (const [samplerId, sampler] of Object.entries(samplers ?? {})) {
    samplerMap[samplerId] = convertedSamplers.length;
    convertedSamplers.push(
      convertAnimationSampler(sampler, parameters, idMaps),
    );
  }

  return {
    ...rest,
    channels: (channels ?? []).map((channel) =>
      convertAnimationChannel(channel, samplerMap, idMaps),
    ),
    samplers: convertedSamplers,
  };
}

/**
 * @param {Gltf1.Animation.Channel} channel
 * @param {Record<string, number>} samplerMap
 * @param {IdMaps} idMaps
 * @returns {Gltf2.Animation.Channel}
 *
 * @private
 */
function convertAnimationChannel(channel, samplerMap, idMaps) {
  const { sampler, target, ...rest } = channel;
  const { id, ...targetRest } = target;
  return {
    ...rest,
    sampler: samplerMap[sampler],
    target: { ...targetRest, node: idMaps.nodes[id] },
  };
}

/**
 * @param {Gltf1.Animation.Sampler} sampler
 * @param {Record<string, string>|undefined} parameters
 * @param {IdMaps} idMaps
 * @returns {Gltf2.Animation.Sampler}
 *
 * @private
 */
function convertAnimationSampler(sampler, parameters, idMaps) {
  const { input, output, ...rest } = sampler;
  // A sampler refers to its accessors through the names in animation.parameters
  const inputAccessorId = defined(parameters) ? parameters[input] : input;
  const outputAccessorId = defined(parameters) ? parameters[output] : output;
  return {
    ...rest,
    input: idMaps.accessors[inputAccessorId],
    output: idMaps.accessors[outputAccessorId],
  };
}

/**
 * @param {Gltf1.Camera} camera
 * @returns {Gltf2.Camera}
 *
 * @private
 */
function convertCamera(camera) {
  if (!defined(camera.perspective)) {
    return { ...camera };
  }

  // Fix zero values in perspective
  const perspective = { ...camera.perspective };
  if (perspective.aspectRatio === 0.0) {
    delete perspective.aspectRatio;
  }
  if (perspective.yfov === 0.0) {
    perspective.yfov = 1.0;
  }
  return { ...camera, perspective: perspective };
}

/**
 * Converts the bufferViews and accessors, splitting each bufferView into a bufferView
 * for each group of its accessors with the same byte stride.
 *
 * @param {Gltf1.BufferView[]} bufferViews
 * @param {Gltf1.Accessor[]} accessors
 * @param {Gltf1.Image[]} images
 * @param {Gltf1.Mesh[]} meshes
 * @param {IdMaps} idMaps
 * @returns {Pick<Gltf2, "bufferViews" | "accessors">}
 *
 * @private
 */
function convertBufferViewsAndAccessors(
  bufferViews,
  accessors,
  images,
  meshes,
  idMaps,
) {
  // Find the bufferViews used by images
  /** @type {Set<number>} */
  const imageBufferViewIndices = new Set();
  for (const image of images) {
    const binaryGltf = image.extensions?.KHR_binary_glTF;
    if (defined(binaryGltf)) {
      imageBufferViewIndices.add(idMaps.bufferViews[binaryGltf.bufferView]);
    }
  }

  // Find the accessors used as vertex attributes
  /** @type {Set<number>} */
  const attributeAccessorIndices = new Set();
  for (const mesh of meshes) {
    for (const primitive of mesh.primitives ?? []) {
      for (const accessorId of Object.values(primitive.attributes ?? {})) {
        attributeAccessorIndices.add(idMaps.accessors[accessorId]);
      }
    }
  }

  // Find each accessor's byte stride and the byte offset just past its last element,
  // and list the accessors in each bufferView
  /** @type {number[]} */
  const byteStrides = [];
  /** @type {number[]} */
  const byteEnds = [];
  const bufferViewAccessorIndices = bufferViews.map(
    () => /** @type {number[]} */ ([]),
  );
  for (let i = 0; i < accessors.length; ++i) {
    const accessor = accessors[i];
    const elementByteSize =
      // @ts-expect-error https://github.com/CesiumGS/cesium/issues/13420
      ComponentDatatype.getSizeInBytes(accessor.componentType) *
      numberOfComponentsForType(accessor.type);
    const byteStride =
      defined(accessor.byteStride) && accessor.byteStride !== 0
        ? accessor.byteStride
        : elementByteSize;
    byteStrides.push(byteStride);
    byteEnds.push(
      accessor.byteOffset + (accessor.count - 1) * byteStride + elementByteSize,
    );

    const bufferViewIndex = idMaps.bufferViews[accessor.bufferView];
    if (defined(bufferViewIndex)) {
      bufferViewAccessorIndices[bufferViewIndex].push(i);
    }
  }

  // Convert each bufferView, and record the glTF 2.0 bufferView and byteOffset of
  // each accessor. Converted glTF 1.0 bufferViews keep their indices, and new
  // bufferViews are appended after them.
  /** @type {Gltf2.BufferView[]} */
  const convertedBufferViews = new Array(bufferViews.length);
  /** @type {number[]} */
  const accessorBufferViews = [];
  /** @type {number[]} */
  const accessorByteOffsets = [];
  for (let i = 0; i < bufferViews.length; ++i) {
    const bufferView = bufferViews[i];
    const accessorIndices = bufferViewAccessorIndices[i].sort(
      (a, b) => accessors[a].byteOffset - accessors[b].byteOffset,
    );

    // A glTF 2.0 bufferView has one byteStride for all its accessors,
    // so split accessors with different byte strides
    /** @type {number[][]} */
    const groups = [];
    for (const accessorIndex of accessorIndices) {
      const group = groups[groups.length - 1];
      if (
        defined(group) &&
        byteStrides[group[0]] === byteStrides[accessorIndex]
      ) {
        group.push(accessorIndex);
      } else {
        groups.push([accessorIndex]);
      }
    }

    // The first group's bufferView takes the glTF 1.0 bufferView's index. If there
    // are no groups, or an image uses the whole bufferView, convert it as it is.
    const firstGroupKeepsIndex =
      groups.length > 0 && !imageBufferViewIndices.has(i);
    if (!firstGroupKeepsIndex) {
      convertedBufferViews[i] = convertBufferView(
        bufferView,
        bufferView.byteOffset,
        bufferView.byteLength ?? 0,
        idMaps,
      );
    }

    // Strided data isn't repacked, so keep its byteStride. (Not valid glTF 2.0
    // except for vertex attributes: we should repack other data.)
    const hasVertexAttributes = accessorIndices.some((accessorIndex) =>
      attributeAccessorIndices.has(accessorIndex),
    );
    for (let j = 0; j < groups.length; ++j) {
      // Each group gets a segment of the bufferView, from its first accessor to the end
      // of its last element. The first segment starts at the start of the bufferView.
      const group = groups[j];
      const groupByteOffset = j === 0 ? 0 : accessors[group[0]].byteOffset;
      const groupByteEnd = Math.max(
        ...group.map((accessorIndex) => byteEnds[accessorIndex]),
      );
      const groupBufferView = convertBufferView(
        bufferView,
        bufferView.byteOffset + groupByteOffset,
        groupByteEnd - groupByteOffset,
        idMaps,
      );
      if (hasVertexAttributes) {
        groupBufferView.byteStride = byteStrides[group[0]];
      }

      let groupBufferViewIndex;
      if (j === 0 && firstGroupKeepsIndex) {
        convertedBufferViews[i] = groupBufferView;
        groupBufferViewIndex = i;
      } else {
        groupBufferViewIndex = addToArray(
          convertedBufferViews,
          groupBufferView,
        );
      }

      // Accessor byte offsets are relative to the start of the segment
      for (const accessorIndex of group) {
        accessorBufferViews[accessorIndex] = groupBufferViewIndex;
        accessorByteOffsets[accessorIndex] =
          accessors[accessorIndex].byteOffset - groupByteOffset;
      }
    }
  }

  return {
    bufferViews: convertedBufferViews,
    accessors: accessors.map((accessor, i) =>
      convertAccessor(accessor, accessorBufferViews[i], accessorByteOffsets[i]),
    ),
  };
}

/**
 * Converts a segment of a glTF 1.0 bufferView to a glTF 2.0 bufferView.
 *
 * @param {Gltf1.BufferView} bufferView
 * @param {number} byteOffset The byte offset of the segment in the buffer.
 * @param {number} byteLength The byte length of the segment.
 * @param {IdMaps} idMaps
 * @returns {Gltf2.BufferView}
 *
 * @private
 */
function convertBufferView(bufferView, byteOffset, byteLength, idMaps) {
  const { buffer, ...rest } = bufferView;
  return {
    ...rest,
    buffer: idMaps.buffers[buffer],
    byteOffset: byteOffset,
    byteLength: byteLength,
  };
}

/**
 * Converts a glTF 1.0 accessor to a glTF 2.0 accessor in the given bufferView.
 *
 * @param {Gltf1.Accessor} accessor
 * @param {number} [bufferViewIndex] The index of the glTF 2.0 bufferView.
 * @param {number} [byteOffsetInBufferView] The byte offset of the accessor in that bufferView.
 * @returns {Gltf2.Accessor}
 *
 * @private
 */
function convertAccessor(accessor, bufferViewIndex, byteOffsetInBufferView) {
  const { bufferView, byteOffset, byteStride, ...rest } = accessor;
  // bufferViewIndex may be undefined for badly formed input
  if (!defined(bufferViewIndex)) {
    // Return an accessor without a bufferView, which will read as zeros
    return rest;
  }
  return {
    ...rest,
    bufferView: bufferViewIndex,
    byteOffset: byteOffsetInBufferView,
  };
}

/**
 * @param {Gltf2} gltf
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
 * @param {Gltf1.Node} node
 * @param {Record<string, Gltf1.Node>} nodes The nodes not yet found empty.
 * @returns {boolean}
 *
 * @private
 */
function isNodeEmpty(node, nodes) {
  return (
    (!defined(node.children) ||
      node.children.every((childId) => !defined(nodes[childId]))) &&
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
 * Returns a copy of the id-keyed nodes without the empty nodes. Also discards parent
 * nodes that are empty after their empty children are discarded.
 *
 * @param {Record<string, Gltf1.Node>} nodes
 * @returns {Record<string, Gltf1.Node>} The nodes that aren't empty.
 *
 * @private
 */
function getNonEmptyNodes(nodes) {
  const nonEmptyNodes = { ...nodes };
  let removedNode;
  do {
    removedNode = false;
    for (const nodeId of Object.keys(nonEmptyNodes)) {
      if (isNodeEmpty(nonEmptyNodes[nodeId], nonEmptyNodes)) {
        delete nonEmptyNodes[nodeId];
        removedNode = true;
      }
    }
  } while (removedNode);

  return nonEmptyNodes;
}

/**
 * @param {Gltf2} gltf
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
 * @param {Gltf2} gltf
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
 * Builds a glTF 2.0 asset from a glTF 1.0 asset.
 *
 * @param {Gltf1} gltf
 * @returns {Gltf2}
 *
 * @private
 */
function gltf1to2(gltf) {
  const nonEmptyNodes = getNonEmptyNodes(gltf.nodes ?? {});

  /** @type {IdMaps} */
  const idMaps = {
    accessors: getIdMap(gltf.accessors),
    animations: getIdMap(gltf.animations),
    buffers: getIdMap(gltf.buffers),
    bufferViews: getIdMap(gltf.bufferViews),
    cameras: getIdMap(gltf.cameras),
    images: getIdMap(gltf.images),
    materials: getIdMap(gltf.materials),
    meshes: getIdMap(gltf.meshes),
    nodes: getIdMap(nonEmptyNodes),
    samplers: getIdMap(gltf.samplers),
    scenes: getIdMap(gltf.scenes),
    skins: getIdMap(gltf.skins),
    textures: getIdMap(gltf.textures),
  };

  // Copy the id-keyed top-level objects into arrays
  const accessors = objectToArray(gltf.accessors);
  const animations = objectToArray(gltf.animations);
  const buffers = objectToArray(gltf.buffers);
  const bufferViews = objectToArray(gltf.bufferViews);
  const cameras = objectToArray(gltf.cameras);
  const images = objectToArray(gltf.images);
  const materials = objectToArray(gltf.materials);
  const meshes = objectToArray(gltf.meshes);
  const nodes = objectToArray(nonEmptyNodes);
  const samplers = objectToArray(gltf.samplers);
  const scenes = objectToArray(gltf.scenes);
  const skins = objectToArray(gltf.skins);
  const textures = objectToArray(gltf.textures);

  const convertedBufferViewsAndAccessors = convertBufferViewsAndAccessors(
    bufferViews,
    accessors,
    images,
    meshes,
    idMaps,
  );
  const techniques = gltf.techniques ?? {};
  const jointNames = getJointNames(nodes);
  const skeletons = getSkeletons(nodes, idMaps);
  const extensionsUsed = gltf.extensionsUsed ?? [];

  // Techniques are converted to PBR materials, so programs, shaders, techniques,
  // and glExtensionsUsed are left out
  /** @type {Gltf2} */
  const result = {
    asset: convertAsset(gltf.asset ?? { version: "1.0" }),
    accessors: convertedBufferViewsAndAccessors.accessors,
    animations: animations.map((animation) =>
      convertAnimation(animation, idMaps),
    ),
    buffers: buffers.map((buffer) => convertBuffer(buffer)),
    bufferViews: convertedBufferViewsAndAccessors.bufferViews,
    cameras: cameras.map((camera) => convertCamera(camera)),
    images: images.map((image) => convertImage(image, idMaps)),
    materials: materials.map((material) =>
      convertMaterial(material, techniques, idMaps),
    ),
    meshes: meshes.map((mesh) => convertMesh(mesh, idMaps)),
    nodes: convertNodes(nodes, idMaps),
    samplers: samplers,
    scenes: scenes.map((scene) => convertScene(scene, idMaps)),
    skins: skins.map((skin, index) =>
      convertSkin(skin, jointNames, skeletons[index], idMaps),
    ),
    textures: textures.map((texture) => convertTexture(texture, idMaps)),
    extensionsUsed: extensionsUsed,
    extensionsRequired: extensionsUsed.filter((extension) =>
      defined(knownExtensions[extension]),
    ),
  };
  if (defined(gltf.scene)) {
    result.scene = idMaps.scenes[gltf.scene];
  }
  if (defined(gltf.extensions)) {
    result.extensions = gltf.extensions;
  }
  if (defined(gltf.extras)) {
    result.extras = gltf.extras;
  }

  // The result is not a valid glTF 2.0 asset until these passes run.
  // accessor.min and accessor.max must be defined for accessors containing POSITION attributes
  requirePositionAccessorMinMax(result);
  // An animation sampler's input accessor must have min and max properties defined
  requireAnimationAccessorMinMax(result);
  // When an accessor has a min- or max, then it is recomputed, to capture the actual
  // value, and not use the (possibly imprecise) value from the input
  validatePresentAccessorMinMax(result);
  // Accessors referenced by JOINTS_0 and WEIGHTS_0 attributes must have correct component types
  updateAccessorComponentTypes(result);
  removeEmptyArrays(result);

  return result;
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
 * @param {Gltf1.Material} material
 * @param {Record<string, Gltf1.Technique>} techniques The techniques of the asset by id.
 * @param {IdMaps} idMaps
 * @returns {Gltf2.Material}
 *
 * @private
 */
function convertMaterial(material, techniques, idMaps) {
  const { technique: techniqueId, values, extensions, ...rest } = material;
  /** @type {Gltf2.Material} */
  const convertedMaterial = { ...rest };
  if (defined(extensions)) {
    convertedMaterial.extensions = convertMaterialExtensions(
      extensions,
      idMaps,
    );
  }

  const technique = defined(techniqueId) ? techniques[techniqueId] : undefined;
  if (!defined(technique)) {
    return convertedMaterial;
  }

  // glTF 1.0 material values are keyed by technique parameter name
  const convertedValues = convertMaterialValues(values ?? {}, idMaps);
  /** @type {Record<string, string>} */
  const uniformNames = {};
  for (const [uniformName, parameterName] of Object.entries(
    technique.uniforms ?? {},
  )) {
    uniformNames[parameterName] = uniformName;
  }
  // The material value order decides which value becomes the base color
  /** @type {Record<string, unknown>} */
  const uniformValues = {};
  for (const [parameterName, value] of Object.entries(convertedValues)) {
    const uniformName = uniformNames[parameterName];
    if (defined(uniformName)) {
      uniformValues[uniformName] = value;
    }
  }
  assignBaseColorFromUniforms(convertedMaterial, uniformValues);

  const states = technique.states;
  if (defined(states)) {
    /** @type {number[]} */
    const enabled = states.enable ?? [];
    if (enabled.indexOf(WebGLConstants.BLEND) !== -1) {
      convertedMaterial.alphaMode = "BLEND";
    }
    if (enabled.indexOf(WebGLConstants.CULL_FACE) === -1) {
      convertedMaterial.doubleSided = true;
    }
  }

  return convertedMaterial;
}

/**
 * @param {Gltf1.Property.Extensions} extensions
 * @param {IdMaps} idMaps
 * @returns {Gltf2.Material.Extensions}
 *
 * @private
 */
function convertMaterialExtensions(extensions, idMaps) {
  // KHR_materials_common has no schema
  const materialsCommon = /** @type {Record<string, unknown>|undefined} */ (
    extensions.KHR_materials_common
  );
  const values = /** @type {Record<string, unknown>|undefined} */ (
    materialsCommon?.values
  );
  if (!defined(values)) {
    return extensions;
  }

  return {
    ...extensions,
    KHR_materials_common: {
      ...materialsCommon,
      values: convertMaterialValues(values, idMaps),
    },
  };
}

/**
 * Converts the texture ids in material values to texture indices.
 *
 * @param {Record<string, unknown>} values
 * @param {IdMaps} idMaps
 * @returns {Record<string, unknown>}
 *
 * @private
 */
function convertMaterialValues(values, idMaps) {
  /** @type {Record<string, unknown>} */
  const convertedValues = {};
  for (const [name, value] of Object.entries(values)) {
    convertedValues[name] =
      typeof value === "string" ? { index: idMaps.textures[value] } : value;
  }
  return convertedValues;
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
