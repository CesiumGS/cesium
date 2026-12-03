import {
  Cartesian3,
  ComponentDatatype,
  Quaternion,
  WebGLConstants,
  defined,
} from "@cesium/core";
import ForEach from "./ForEach.js";
import numberOfComponentsForType from "./numberOfComponentsForType.js";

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

export default gltf08to1;
