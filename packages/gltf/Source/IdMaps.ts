import type { Gltf1 } from "../SchemaTypes/index.js";

/**
 * The id-keyed top-level objects of a glTF 1.0 asset that become arrays in glTF 2.0.
 *
 * @private
 */
export type IdMapKey = keyof Pick<
  Gltf1,
  | "accessors"
  | "animations"
  | "buffers"
  | "bufferViews"
  | "cameras"
  | "images"
  | "materials"
  | "meshes"
  | "nodes"
  | "samplers"
  | "scenes"
  | "skins"
  | "techniques"
  | "textures"
>;

/**
 * Maps the id of each object in a glTF 1.0 asset to the index of its glTF 2.0 object.
 *
 * @private
 */
export type IdMaps = Record<IdMapKey, Record<string, number>>;
