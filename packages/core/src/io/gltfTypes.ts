/**
 * The CPU-side result of parsing a glTF asset in a worker: GPU-ready attribute
 * streams, materials, decoded images and a flat list of draws with their
 * node transforms. Everything here is transferable.
 */

import type { BrepForm } from "../brep/form.ts";
import type { PropertyTextureData } from "../scene/meshes.ts";
import type { FeatureIdSetInfo } from "../scene/identity.ts";

export interface GltfMesh {
  positions: Float32Array;
  normals?: Float32Array;
  uvs?: Float32Array;
  /** Linear RGBA. */
  colors?: Float32Array;
  /** xyz tangent, w handedness (glTF TANGENT). */
  tangents?: Float32Array;
  indices: Uint32Array;
  /** Per-vertex local feature IDs (0xffffffff: no feature). */
  featureIds?: Uint32Array;
  /** Size of the local feature-ID space. */
  featureCount?: number;
  /**
   * `BENTLEY_brep`: this mesh's triangles are the fallback of `GltfAsset.breps[brep]`.
   * Set only when that b-rep read cleanly.
   */
  brep?: number;
  /** Index into `GltfAsset.featureTables` describing the features. */
  featureTable?: number;
  /**
   * Every `EXT_mesh_features` feature-ID set of its primitive, as read
   * (`featureIdSets`), and the one `featureIds` holds: the identity set.
   */
  featureSets?: FeatureIdSetInfo[];
  identitySet?: number;
  /** "line-list" for glTF LINES/LINE_STRIP/LINE_LOOP; default triangle-list. */
  topology?: "triangle-list" | "line-list";
  /** A globe tile's first skirt vertex (`MeshData.skirtStart`). */
  skirtStart?: number;
  /**
   * Attributes the engine doesn't read itself, by glTF semantic
   * (`_TEMPERATURE`, `TEXCOORD_1`), for custom shaders.
   */
  attributes?: Record<string, { data: Float32Array; components: number }>;
  /**
   * `EXT_structural_metadata` property attributes by property ID, offset
   * and scale applied, for custom shaders.
   */
  metadata?: Record<string, { data: Float32Array; components: number }>;
  /**
   * `EXT_structural_metadata` property textures' properties: as
   * `MeshData.propertyTextures`, with the glTF texture in place of a slot.
   */
  propertyTextures?: Array<
    Omit<PropertyTextureData, "slot"> & { texture: number }
  >;
}

/**
 * A property value of one feature (null: the property's noData).
 *
 * `INT64` and `UINT64` properties are always `bigint`, whatever their size,
 * so that IDs above 2^53 stay exact (a normalized 64-bit value is a number).
 * `JSON.stringify` throws on a `bigint`, so code that serializes values
 * converts them first.
 */
export type FeatureValue =
  | string
  | number
  | bigint
  | boolean
  | null
  | Array<string | number | bigint | boolean>;

/**
 * Per-feature properties, column-oriented: an `EXT_structural_metadata`
 * property table or a b3dm batch table.
 */
export interface FeatureTable {
  name?: string;
  className?: string;
  count: number;
  columns: Record<string, FeatureValue[]>;
  /**
   * Each property's `semantic` from its class (`EXT_structural_metadata`), by
   * property name: `ID` names the feature (`StableKey` kind `named`).
   */
  semantics?: Record<string, string>;
}

/** Block-compressed (or fallback RGBA8) texture data transcoded in a worker. */
export type CompressedFormat = "bc7" | "astc-4x4" | "etc2-rgba8" | "rgba8";

export interface CompressedImage {
  kind: "compressed";
  format: CompressedFormat;
  width: number;
  height: number;
  /** One buffer per mip level, tightly packed rows of blocks (or pixels). */
  levels: Uint8Array[];
}

/** A decoded image: an ImageBitmap (PNG/JPEG/WebP) or transcoded KTX2. */
export type GltfImage = ImageBitmap | CompressedImage;

export interface GltfSampler {
  magFilter: GPUFilterMode;
  minFilter: GPUFilterMode;
  mipmapFilter: GPUMipmapFilterMode;
  addressModeU: GPUAddressMode;
  addressModeV: GPUAddressMode;
  /** The glTF min filter uses mipmaps. */
  mipmaps: boolean;
}

export interface GltfTexture {
  image: number;
  sampler: GltfSampler;
}

export interface GltfMaterial {
  /** Linear RGBA factor. */
  baseColor: [number, number, number, number];
  metallic: number;
  roughness: number;
  emissive: [number, number, number];
  alphaMode: "OPAQUE" | "MASK" | "BLEND";
  alphaCutoff: number;
  doubleSided: boolean;
  unlit: boolean;
  normalScale: number;
  occlusionStrength: number;
  baseColorTexture?: number;
  metallicRoughnessTexture?: number;
  normalTexture?: number;
  occlusionTexture?: number;
  emissiveTexture?: number;
}

export interface GltfDraw {
  mesh: number;
  /** Index into `materials`, or -1 for the glTF default material. */
  material: number;
  /** Node world matrix in glTF space (column-major float64). */
  matrix: Float64Array;
  /**
   * `EXT_mesh_gpu_instancing`: column-major 4×4 per instance, in node space
   * (applied before `matrix`).
   */
  instances?: Float32Array;
  /** Local feature ID per instance (0xffffffff: none). */
  instanceFeatureIds?: Uint32Array;
  /** Which of `GltfAsset.parts` it belongs to (a composite's). */
  part?: number;
  /** Its glTF node and primitive (`n3/p0`), for its stable IDs. */
  path?: string;
  /** Its node's index in the file's `nodes` (`GltfAsset.nodes`). */
  node?: number;
}

/**
 * A node of the scene the file shows, as a placement's part reads it
 * (CS-1563): its name, its parent and its own matrix.
 */
export interface GltfNode {
  /** Its `name` in the file, if it has one: the file's text. */
  name?: string;
  /** Its parent's index in the file's `nodes`, or -1 for a scene root. */
  parent: number;
  /** Its matrix relative to its parent (column-major float64). */
  matrix: Float64Array;
  /**
   * Its translation, rotation (a quaternion, x y z w) and scale, when the
   * file gives them rather than a matrix: what animation channels target.
   */
  trs?: Float64Array;
}

/** What an animation channel moves: one of a node's TRS properties. */
export type GltfAnimationPath = "translation" | "rotation" | "scale";

/** One channel of a glTF animation: keyframes for one node property. */
export interface GltfAnimationChannel {
  /** The node it moves (an index into the file's `nodes`). */
  node: number;
  path: GltfAnimationPath;
  interpolation: "LINEAR" | "STEP" | "CUBICSPLINE";
  /** Key times in seconds, ascending. */
  times: Float32Array;
  /**
   * Key values: 3 numbers per key (4 for rotation), or three times that for
   * `CUBICSPLINE` (in-tangent, value, out-tangent).
   */
  values: Float32Array;
}

/** A glTF animation: its channels and how long it runs. */
export interface GltfAnimation {
  /** Its `name` in the file, if it has one: the file's text. */
  name?: string;
  channels: GltfAnimationChannel[];
  /** Its last key time, in seconds. */
  duration: number;
}

/** How a content load spent its time in the worker, and its image types. */
export interface ContentTiming {
  /**
   * Container: "glb", "gltf" (JSON with external resources), "b3dm", "i3dm"
   * or "cmpt".
   */
  format: string;
  /** Request start to the last byte of the main resource, ms. */
  networkMs: number;
  /** Bytes of the main resource as received (after content decoding). */
  bytes: number;
  /** Negotiated protocol ("http/1.1", "h2", "h3"), when the server shows it. */
  protocol?: string;
  /** Request sent to first response byte, ms, when the server shows it. */
  ttfbMs?: number;
  /** Served from the HTTP cache, when the server shows it. */
  cached?: boolean;
  /**
   * Everything after: unwrap, parse, Draco, image decode, KTX2 transcode,
   * and fetching external buffers and images, ms.
   */
  decodeMs: number;
  /** Texture images by source type. */
  images: Record<string, number>;
}

/** A `KHR_lights_punctual` point or spot light at a node. */
export interface GltfLight {
  type: "point" | "spot";
  /** Linear RGB. */
  color: [number, number, number];
  /** Candela. */
  intensity: number;
  range?: number;
  innerConeAngle?: number;
  outerConeAngle?: number;
  /** Its node's world matrix in glTF space (column-major float64). */
  matrix: Float64Array;
  /** Which of `GltfAsset.parts` it belongs to (a composite's). */
  part?: number;
  /** Its node's index in the file's `nodes` (`GltfAsset.nodes`). */
  node?: number;
}

/** What differs between a composite's inner tiles: see `GltfAsset.parts`. */
export interface GltfAssetPart {
  rtcCenter?: GltfAsset["rtcCenter"];
  instances?: GltfAsset["instances"];
}

export interface GltfAsset {
  meshes: GltfMesh[];
  materials: GltfMaterial[];
  textures: GltfTexture[];
  images: GltfImage[];
  draws: GltfDraw[];
  /** Its point and spot lights (`KHR_lights_punctual`). */
  lights?: GltfLight[];
  /** Property tables (or the b3dm batch table) that meshes' features index. */
  featureTables: FeatureTable[];
  /**
   * `BENTLEY_brep` b-reps, by their index in the root extension; present only
   * when the extension is. An entry is `undefined` when that b-rep did not
   * read cleanly (a warning says why).
   */
  breps?: (BrepForm | undefined)[];
  /** b3dm RTC_CENTER: translation of the whole model, in tile (z-up) space. */
  rtcCenter?: [number, number, number];
  /**
   * i3dm instances: column-major 4×4 per instance in tile space, relative
   * to `origin` (applied before the glTF axis correction), and their
   * feature IDs into `featureTables[0]` (the batch table).
   */
  instances?: {
    matrices: Float64Array;
    origin: [number, number, number];
    featureIds: Uint32Array;
  };
  /**
   * A composite (cmpt) tile of two or more inner tiles: each one's RTC center
   * and instances, which its draws and lights name (`part`), in place of the
   * asset's own `rtcCenter` and `instances`. Everything else is one asset's:
   * a tile's content is one model, one placement, one byte count.
   */
  parts?: GltfAssetPart[];
  /**
   * The file's nodes by their index in its `nodes`, for the scene it shows:
   * a node that scene doesn't reach is undefined. Absent for a composite,
   * whose inner tiles' nodes aren't one file's.
   */
  nodes?: (GltfNode | undefined)[];
  /** Its animations' node channels (translation, rotation and scale). */
  animations?: GltfAnimation[];
  /** glTF `asset.copyright`: data credit to show while the content is on screen. */
  copyright?: string;
  /** Features skipped while parsing (unsupported extensions, attributes, modes). */
  warnings: string[];
  /** Worker-side timing of the load. */
  timing?: ContentTiming;
}
