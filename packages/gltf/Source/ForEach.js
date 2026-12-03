import { defined } from "@cesium/core";

/** @import { Gltf1, Gltf2 } from "../SchemaTypes/index.js"; */
/** @import { Gltf08 } from "./Gltf08.js"; */
/** @import { ForEachElementHandler } from "./ForEachElementHandler.js"; */
/** @import { ForEachIdHandler } from "./ForEachIdHandler.js"; */
/** @import { ForEachNamedHandler } from "./ForEachNamedHandler.js"; */

/**
 * Contains traversal functions for processing elements of the glTF hierarchy.
 * @namespace ForEach
 *
 * @private
 */
const ForEach = {};

/**
 * Fallback for glTF 1.0
 *
 * @template T
 * @param {Record<string, T>|undefined} objects The id-keyed objects to iterate over.
 * @param {ForEachElementHandler<T>} handler Called with each object and its id.
 * @returns {unknown} The first defined value returned by the handler.
 *
 * @private
 */
ForEach.objectLegacy = function (objects, handler) {
  if (defined(objects)) {
    for (const objectId in objects) {
      if (Object.prototype.hasOwnProperty.call(objects, objectId)) {
        const object = objects[objectId];
        const value = handler(object, objectId);

        if (defined(value)) {
          return value;
        }
      }
    }
  }
};

/**
 * @template T
 * @param {T[]|undefined} arrayOfObjects The objects to iterate over.
 * @param {ForEachElementHandler<T>} handler Called with each object and its index.
 * @returns {unknown} The first defined value returned by the handler.
 *
 * @private
 */
ForEach.object = function (arrayOfObjects, handler) {
  if (defined(arrayOfObjects)) {
    const length = arrayOfObjects.length;
    for (let i = 0; i < length; i++) {
      const object = arrayOfObjects[i];
      const value = handler(object, i);

      if (defined(value)) {
        return value;
      }
    }
  }
};

/**
 * @param {Gltf2} gltf A javascript object containing a glTF asset.
 * @param {ForEachElementHandler<Gltf2.Accessor>} handler Called with each accessor.
 * @returns {unknown} The first defined value returned by the handler.
 *
 * @private
 */
ForEach.accessor = function (gltf, handler) {
  return ForEach.object(gltf.accessors, handler);
};

/**
 * @param {Gltf2} gltf A javascript object containing a glTF asset.
 * @param {string} semantic The attribute semantic prefix to match.
 * @param {ForEachIdHandler} handler Called once with each matching accessor id.
 * @returns {unknown} The first defined value returned by the handler.
 *
 * @private
 */
ForEach.accessorWithSemantic = function (gltf, semantic, handler) {
  /** @type {Object<number, boolean>} */
  const visited = {};
  return ForEach.mesh(gltf, function (mesh) {
    return ForEach.meshPrimitive(mesh, function (primitive) {
      const valueForEach = ForEach.meshPrimitiveAttribute(
        primitive,
        function (accessorId, attributeSemantic) {
          if (
            attributeSemantic.indexOf(semantic) === 0 &&
            !defined(visited[accessorId])
          ) {
            visited[accessorId] = true;
            const value = handler(accessorId);

            if (defined(value)) {
              return value;
            }
          }
        },
      );

      if (defined(valueForEach)) {
        return valueForEach;
      }

      return ForEach.meshPrimitiveTarget(primitive, function (target) {
        return ForEach.meshPrimitiveTargetAttribute(
          target,
          function (accessorId, attributeSemantic) {
            if (
              attributeSemantic.indexOf(semantic) === 0 &&
              !defined(visited[accessorId])
            ) {
              visited[accessorId] = true;
              const value = handler(accessorId);

              if (defined(value)) {
                return value;
              }
            }
          },
        );
      });
    });
  });
};

/**
 * @param {Gltf2} gltf A javascript object containing a glTF asset.
 * @param {ForEachIdHandler} handler Called once with each accessor id used by a vertex attribute.
 * @returns {unknown} The first defined value returned by the handler.
 *
 * @private
 */
ForEach.accessorContainingVertexAttributeData = function (gltf, handler) {
  /** @type {Object<number, boolean>} */
  const visited = {};
  return ForEach.mesh(gltf, function (mesh) {
    return ForEach.meshPrimitive(mesh, function (primitive) {
      const valueForEach = ForEach.meshPrimitiveAttribute(
        primitive,
        function (accessorId) {
          if (!defined(visited[accessorId])) {
            visited[accessorId] = true;
            const value = handler(accessorId);

            if (defined(value)) {
              return value;
            }
          }
        },
      );

      if (defined(valueForEach)) {
        return valueForEach;
      }

      return ForEach.meshPrimitiveTarget(primitive, function (target) {
        return ForEach.meshPrimitiveTargetAttribute(
          target,
          function (accessorId) {
            if (!defined(visited[accessorId])) {
              visited[accessorId] = true;
              const value = handler(accessorId);

              if (defined(value)) {
                return value;
              }
            }
          },
        );
      });
    });
  });
};

/**
 * @param {Gltf2} gltf A javascript object containing a glTF asset.
 * @param {ForEachIdHandler} handler Called once with each accessor id used for indices.
 * @returns {unknown} The first defined value returned by the handler.
 *
 * @private
 */
ForEach.accessorContainingIndexData = function (gltf, handler) {
  /** @type {Object<number, boolean>} */
  const visited = {};
  return ForEach.mesh(gltf, function (mesh) {
    return ForEach.meshPrimitive(mesh, function (primitive) {
      const indices = primitive.indices;
      if (defined(indices) && !defined(visited[indices])) {
        visited[indices] = true;
        const value = handler(indices);

        if (defined(value)) {
          return value;
        }
      }
    });
  });
};

/**
 * @param {Gltf2} gltf A javascript object containing a glTF asset.
 * @param {ForEachElementHandler<Gltf2.Animation>} handler Called with each animation.
 * @returns {unknown} The first defined value returned by the handler.
 *
 * @private
 */
ForEach.animation = function (gltf, handler) {
  return ForEach.object(gltf.animations, handler);
};

/**
 * @param {Gltf2.Animation} animation A glTF animation.
 * @param {ForEachElementHandler<Gltf2.Animation.Channel>} handler Called with each channel.
 * @returns {unknown} The first defined value returned by the handler.
 *
 * @private
 */
ForEach.animationChannel = function (animation, handler) {
  const channels = animation.channels;
  return ForEach.object(channels, handler);
};

/**
 * @param {Gltf2.Animation} animation A glTF animation.
 * @param {ForEachElementHandler<Gltf2.Animation.Sampler>} handler Called with each sampler.
 * @returns {unknown} The first defined value returned by the handler.
 *
 * @private
 */
ForEach.animationSampler = function (animation, handler) {
  const samplers = animation.samplers;
  return ForEach.object(samplers, handler);
};

/**
 * @param {Gltf08 | Gltf1 | Gltf2} gltf A javascript object containing a glTF asset.
 * @param {ForEachElementHandler<Gltf1.Buffer | Gltf2.Buffer>} handler Called with each buffer.
 * @returns {unknown} The first defined value returned by the handler.
 *
 * @private
 */
ForEach.buffer = function (gltf, handler) {
  const buffers = gltf.buffers;
  if (Array.isArray(buffers)) {
    return ForEach.object(buffers, handler);
  }
  return ForEach.objectLegacy(buffers, handler);
};

/**
 * @param {Gltf2} gltf A javascript object containing a glTF asset.
 * @param {ForEachElementHandler<Gltf2.BufferView>} handler Called with each buffer view.
 * @returns {unknown} The first defined value returned by the handler.
 *
 * @private
 */
ForEach.bufferView = function (gltf, handler) {
  return ForEach.object(gltf.bufferViews, handler);
};

/**
 * @param {Gltf2} gltf A javascript object containing a glTF asset.
 * @param {ForEachElementHandler<Gltf2.Material>} handler Called with each material.
 * @returns {unknown} The first defined value returned by the handler.
 *
 * @private
 */
ForEach.material = function (gltf, handler) {
  return ForEach.object(gltf.materials, handler);
};

/**
 * @param {Gltf2} gltf A javascript object containing a glTF asset.
 * @param {ForEachElementHandler<Gltf2.Mesh>} handler Called with each mesh.
 * @returns {unknown} The first defined value returned by the handler.
 *
 * @private
 */
ForEach.mesh = function (gltf, handler) {
  return ForEach.object(gltf.meshes, handler);
};

/**
 * @param {Gltf2.Mesh} mesh A glTF mesh.
 * @param {ForEachElementHandler<Gltf2.Mesh.Primitive>} handler Called with each primitive.
 * @returns {unknown} The first defined value returned by the handler.
 *
 * @private
 */
ForEach.meshPrimitive = function (mesh, handler) {
  const primitives = mesh.primitives;
  if (defined(primitives)) {
    const primitivesLength = primitives.length;
    for (let i = 0; i < primitivesLength; i++) {
      const primitive = primitives[i];
      const value = handler(primitive, i);

      if (defined(value)) {
        return value;
      }
    }
  }
};

/**
 * @param {Gltf2.Mesh.Primitive} primitive A glTF mesh primitive.
 * @param {ForEachNamedHandler<number>} handler Called with each attribute's accessor id and semantic.
 * @returns {unknown} The first defined value returned by the handler.
 *
 * @private
 */
ForEach.meshPrimitiveAttribute = function (primitive, handler) {
  const attributes = primitive.attributes;
  for (const semantic in attributes) {
    if (Object.prototype.hasOwnProperty.call(attributes, semantic)) {
      const value = handler(attributes[semantic], semantic);

      if (defined(value)) {
        return value;
      }
    }
  }
};

/**
 * @param {Gltf2.Mesh.Primitive} primitive A glTF mesh primitive.
 * @param {ForEachElementHandler<Record<string, number>>} handler Called with each morph target.
 * @returns {unknown} The first defined value returned by the handler.
 *
 * @private
 */
ForEach.meshPrimitiveTarget = function (primitive, handler) {
  const targets = primitive.targets;
  if (defined(targets)) {
    const length = targets.length;
    for (let i = 0; i < length; ++i) {
      const value = handler(targets[i], i);

      if (defined(value)) {
        return value;
      }
    }
  }
};

/**
 * @param {Object<string, number>} target A glTF morph target.
 * @param {ForEachNamedHandler<number>} handler Called with each attribute's accessor id and semantic.
 * @returns {unknown} The first defined value returned by the handler.
 *
 * @private
 */
ForEach.meshPrimitiveTargetAttribute = function (target, handler) {
  for (const semantic in target) {
    if (Object.prototype.hasOwnProperty.call(target, semantic)) {
      const accessorId = target[semantic];
      const value = handler(accessorId, semantic);

      if (defined(value)) {
        return value;
      }
    }
  }
};

/**
 * @param {Gltf2} gltf A javascript object containing a glTF asset.
 * @param {ForEachElementHandler<Gltf2.Node>} handler Called with each node.
 * @returns {unknown} The first defined value returned by the handler.
 *
 * @private
 */
ForEach.node = function (gltf, handler) {
  return ForEach.object(gltf.nodes, handler);
};

/**
 * @param {Gltf2} gltf A javascript object containing a glTF asset.
 * @param {ForEachElementHandler<Gltf2.Sampler>} handler Called with each sampler.
 * @returns {unknown} The first defined value returned by the handler.
 *
 * @private
 */
ForEach.sampler = function (gltf, handler) {
  return ForEach.object(gltf.samplers, handler);
};

export default ForEach;
