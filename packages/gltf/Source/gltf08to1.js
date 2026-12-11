import {
  Cartesian3,
  ComponentDatatype,
  Quaternion,
  WebGLConstants,
  defined,
} from "@cesium/core";
import convert08Material from "./convert08Material.js";
import numberOfComponentsForType from "./numberOfComponentsForType.js";

/** @import { Gltf1 } from "../SchemaTypes/index.js"; */
/** @import { Gltf08 } from "./Gltf08.js"; */
/** @import { PipelineBuffer } from "./PipelineBuffer.js"; */

/**
 * Builds a glTF 1.0 asset from a glTF 0.8 asset.
 *
 * @param {Gltf08} gltf The glTF 0.8 asset. The keyframe rotations of its rotation
 * animations are modified in place in its buffers.
 * @returns {Gltf1} The glTF 1.0 asset. It shares objects with the input, so
 * modifying it can modify the input.
 *
 * @private
 */
function gltf08to1(gltf) {
  const {
    version,
    asset,
    allExtensions,
    // gltf.lights is not used by PBR materials
    lights,
    materials,
    meshes,
    nodes,
    techniques,
    ...rest
  } = gltf;

  convert08AnimationRotations(gltf);

  // A glTF 0.8 profile is a string, which glTF 1.0 doesn't allow
  const { profile, ...convertedAsset } = asset ?? {};
  /** @type {Gltf1} */
  const result = { ...rest, asset: { ...convertedAsset, version: "1.0" } };
  if (defined(allExtensions)) {
    result.extensionsUsed = allExtensions;
  }
  if (defined(materials)) {
    result.materials = convertValues(materials, convert08Material);
  }
  if (defined(meshes)) {
    result.meshes = convertValues(meshes, convert08Mesh);
  }
  if (defined(nodes)) {
    result.nodes = convertValues(nodes, convert08Node);
  }
  if (defined(techniques)) {
    result.techniques = convertValues(techniques, convert08Technique);
  }
  return result;
}

/**
 * Converts each value of an object, keeping its key.
 *
 * @template T, U
 * @param {Record<string, T>} objects
 * @param {function(T): U} convert
 * @returns {Record<string, U>}
 *
 * @private
 */
function convertValues(objects, convert) {
  return Object.fromEntries(
    Object.entries(objects).map(([id, object]) => [id, convert(object)]),
  );
}

/**
 * @param {Gltf08.Mesh} mesh
 * @returns {Gltf1.Mesh}
 *
 * @private
 */
function convert08Mesh(mesh) {
  const { primitives, ...rest } = mesh;
  if (!defined(primitives)) {
    return rest;
  }

  return { ...rest, primitives: primitives.map(convert08Primitive) };
}

/**
 * Converts the glTF 0.8 primitive.primitive property to primitive.mode.
 *
 * @param {Gltf08.Mesh.Primitive} primitive
 * @returns {Gltf1.Mesh.Primitive}
 *
 * @private
 */
function convert08Primitive(primitive) {
  const { primitive: primitiveMode, ...rest } = primitive;
  return {
    ...rest,
    mode: rest.mode ?? primitiveMode ?? WebGLConstants.TRIANGLES,
  };
}

const scratchAxis = new Cartesian3();
const scratchQuaternion = new Quaternion();

/**
 * Converts a glTF 0.8 axis-angle rotation to a quaternion, and moves the properties
 * of the deprecated node.instanceSkin onto the node.
 *
 * @param {Gltf08.Node} node
 * @returns {Gltf1.Node}
 *
 * @private
 */
function convert08Node(node) {
  const { rotation, instanceSkin, ...rest } = node;
  /** @type {Gltf1.Node} */
  const convertedNode = { ...rest };
  if (defined(rotation)) {
    Cartesian3.fromArray(rotation, 0, scratchAxis);
    const quaternion = Quaternion.fromAxisAngle(
      scratchAxis,
      rotation[3],
      scratchQuaternion,
    );
    convertedNode.rotation = [
      quaternion.x,
      quaternion.y,
      quaternion.z,
      quaternion.w,
    ];
  }
  if (defined(instanceSkin)) {
    convertedNode.skeletons = instanceSkin.skeletons;
    convertedNode.skin = instanceSkin.skin;
    convertedNode.meshes = instanceSkin.meshes;
  }
  return convertedNode;
}

/**
 * Moves the program, uniforms, and states of a glTF 0.8 technique's pass onto the
 * technique.
 *
 * @param {Gltf08.Technique} technique
 * @returns {Gltf1.Technique}
 *
 * @private
 */
function convert08Technique(technique) {
  const { pass: passName, passes, ...rest } = technique;
  const pass = passes?.[passName ?? "defaultPass"];
  return {
    ...rest,
    program: pass?.instanceProgram.program,
    uniforms: rest.uniforms ?? pass?.instanceProgram.uniforms,
    states: rest.states ?? pass?.states,
  };
}

/**
 * Converts the keyframe rotations of glTF 0.8 rotation animations from axis-angle
 * to quaternions, in place in the buffer data.
 *
 * @param {Gltf08} gltf The glTF 0.8 asset. The keyframe rotations of its rotation
 * animations are modified in place in its buffers.
 *
 * @private
 */
function convert08AnimationRotations(gltf) {
  const accessors = gltf.accessors;
  const bufferViews = gltf.bufferViews;
  const buffers = gltf.buffers;
  /** @type {Object<string, boolean>} */
  const updatedAccessors = {};
  const axis = new Cartesian3();
  const quat = new Quaternion();
  for (const animation of Object.values(gltf.animations ?? {})) {
    const channels = animation.channels;
    if (!defined(channels)) {
      continue;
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
      const buffer = /** @type {PipelineBuffer} */ (buffers[bufferView.buffer]);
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
  }
}

export default gltf08to1;
