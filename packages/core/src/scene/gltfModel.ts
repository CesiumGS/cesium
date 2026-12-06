// Symbol.dispose and DisposableStack where the browser lacks them (Safari).
import "../core/disposeShim.ts";
import { MaterialFlags } from "../render/layout.ts";
import * as m4 from "../math/mat4.ts";
import * as v3 from "../math/vec3.ts";
import type { Mat4 } from "../math/mat4.ts";
import type { Vec3 } from "../math/vec3.ts";
import { Ellipsoid, fromDegrees } from "../math/ellipsoid.ts";
import { eastNorthUpToFixedFrame } from "../math/transforms.ts";
import type {
  FeatureTable,
  GltfAsset,
  GltfAssetPart,
  GltfDraw,
  GltfImage,
  GltfLight,
  GltfMaterial,
  GltfNode,
  GltfAnimation,
  GltfSampler,
} from "../io/gltfTypes.ts";
import type {
  ContentTexture,
  ContentTextures,
  DeviceSampler,
} from "./contentResources.ts";
import type {
  Clamp,
  HeightClamping,
  HeightReference,
} from "./HeightClamping.ts";
import type { LightHandle } from "./lights.ts";
import { contentAnchor } from "./earthAnchor.ts";
import type { World } from "./World.ts";
import { SlotKey } from "./containment.ts";
import type {
  AnchorHandle,
  DrawHandle,
  InstanceOptions,
  MaterialOptions,
  MeshHandle,
  TextureBinding,
  TextureSetOptions,
  TransformHandle,
} from "./world/types.ts";
import type { CustomShader } from "./CustomShader.ts";
import { ShaderSwap } from "./ShaderSwap.ts";
import type {
  DrawIdentity,
  FeatureIdSetInfo,
  IdentityDeclaration,
  ItemIdentity,
  Labels,
  TaxonomyDeclaration,
} from "./identity.ts";
import { checkItemIdentity, itemIdentity } from "./SceneItem.ts";
import type { ModelDrawSink } from "../source/models.ts";
import {
  ModelAnimation,
  ModelPart,
  PartTable,
  type ModelAnimationHost,
  type PartDraw,
  type PartsInput,
} from "./modelParts.ts";

/**
 * How a model is uploaded (`engine.loadModel`, `engine.uploadModel`): what
 * belongs to the data, the same for every placement of it.
 */
export interface ModelResourceOptions {
  /**
   * How color textures are decoded: "srgb" (default) uses -srgb texture
   * formats; "gamma2.2" matches CesiumJS 1.x (unorm storage, pow 2.2 in the
   * shader, filtering in gamma space).
   */
  colorTransfer?: "srgb" | "gamma2.2";
  /**
   * The data's axis convention: "gltf" (default) is y-up, z-forward like
   * 1.x `Model`; "3d-tiles" is tile content (b3dm/glb in a tileset), y-up,
   * x-forward, like 1.x `Cesium3DTileset`; "3d-tiles-x-up": tile content of
   * a tileset with `asset.gltfUpAxis` "X"; "none": already in the frame of
   * the placement's matrix (terrain, georeferenced data, `gltfUpAxis` "Z").
   */
  axes?: "gltf" | "3d-tiles" | "3d-tiles-x-up" | "none";
  /**
   * Close the asset's decoded images once they are on the GPU (default
   * true), freeing the CPU copy; the asset can't be uploaded again. False
   * keeps them until `releaseSourceData()`. Freeing source data is the
   * caller's explicit choice, as Filament's `releaseSourceData()` and
   * Unity's `UploadMeshData(markNoLongerReadable)`.
   */
  releaseSourceData?: boolean;
  /**
   * Keeps the triangles of every drawn mesh on the CPU (default false), for
   * the application's own geometry work (section caps, queries): read per
   * placement with `ModelPlacement.geometry()`, as `TilesetOptions.retainGeometry`
   * does for tiles. Held until the model is freed; lines, points and instanced
   * draws are not kept.
   */
  retainGeometry?: boolean;
  /** A name, for the inspector and warnings. */
  name?: string;
  /**
   * @internal Its canonical reference (`canonicalSource`), for its stable IDs:
   * `loadModel`'s URL. A model uploaded from memory has none, and its
   * placements' IDs take its name.
   */
  source?: string;
}

/**
 * One draw's triangles of a placed model (`ModelResource` with
 * `retainGeometry`; `ModelPlacement.geometry`): as `TileGeometry` is for a
 * tile.
 */
export interface ModelGeometry {
  readonly draw: DrawHandle;
  /** xyz per vertex, in the draw's model space. */
  readonly positions: Float32Array;
  /** Three per triangle. */
  readonly indices: Uint32Array;
  /** The draw's float64 matrix now (column-major), in its anchor's coordinates: Earth-fixed under the Earth's. */
  readonly matrix: Float64Array;
  /** The mesh's named attributes of 3 float components, as loaded. */
  readonly attributes?: Readonly<Record<string, Float32Array>>;
}

/** A mesh's triangles kept by a model, per draw (undefined: none kept for it). */
interface RetainedMesh {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
  readonly attributes?: Record<string, Float32Array>;
}

/**
 * The triangles of an asset's draws, in draw order: triangle lists that are
 * not instanced. Draws of one mesh share its arrays, and views into a larger
 * buffer are copied so they don't keep it alive.
 */
function retainMeshes(asset: GltfAsset): (RetainedMesh | undefined)[] {
  const kept = new Map<number, RetainedMesh>();
  const own = <T extends Float32Array | Uint32Array>(a: T): T =>
    a.byteLength === a.buffer.byteLength ? a : (a.slice() as T);
  return asset.draws.map((d) => {
    const mesh = asset.meshes[d.mesh];
    if (
      asset.instances !== undefined ||
      mesh === undefined ||
      d.instances !== undefined ||
      (d.part !== undefined && asset.parts?.[d.part]?.instances) ||
      (mesh.topology ?? "triangle-list") !== "triangle-list"
    ) {
      return undefined;
    }
    let arrays = kept.get(d.mesh);
    if (arrays === undefined) {
      const attributes: Record<string, Float32Array> = {};
      for (const [name, a] of Object.entries(mesh.attributes ?? {})) {
        if (a.components === 3 && a.data instanceof Float32Array) {
          attributes[name] = own(a.data);
        }
      }
      arrays = {
        positions: own(mesh.positions),
        indices: own(mesh.indices),
        ...(Object.keys(attributes).length > 0 ? { attributes } : {}),
      };
      kept.set(d.mesh, arrays);
    }
    return arrays;
  });
}

/** Where a placement stands: a matrix, or a place on the ellipsoid. */
type PlacementWhere =
  | {
      /**
       * Float64 transform (e.g. an east-north-up frame): in its anchor's
       * coordinates (Earth-fixed under the Earth's, the default), or
       * relative to `parent`.
       */
      modelMatrix: Mat4;
      at?: never;
    }
  | {
      /**
       * An east-north-up frame there on the anchor's body's ellipsoid:
       * degrees, and meters (default 0).
       */
      at: { longitude: number; latitude: number; height?: number };
      modelMatrix?: never;
    };

/** What a placement hangs from: a parent transform, or the ground. */
type PlacementAnchor =
  | {
      /** A transform the model hangs off (e.g. a tileset's root). */
      parent?: TransformHandle;
      heightReference?: never;
      heightOffset?: never;
    }
  | {
      /**
       * How the model's height relates to the ground (1.x
       * `heightReference`), anchored at its translation; kept current as
       * terrain and 3D Tiles load. Not with a `parent`.
       */
      heightReference: HeightReference;
      /**
       * Meters above the ground: added to "clamp" references, replacing the
       * anchor's own height for "relative" ones.
       */
      heightOffset?: number;
      parent?: never;
    };

interface PlacementCommon {
  /**
   * The anchor it hangs under (`World.addAnchor`, `World.bodyAnchor`):
   * default the Earth's, so `modelMatrix` and `at` are Earth-fixed. With a
   * `parent`, the parent's anchor; one given must be it. `at` is geodetic on
   * the ellipsoid of the anchor's body. A `heightReference` clamps to that
   * body's ground (its collision tilesets, and its globe on the Earth), so
   * only under an anchor that has a body.
   */
  anchor?: AnchorHandle;
  /** Unlit shading for every draw (1.x `LightingModel.UNLIT`). */
  unlit?: boolean;
  /** Custom shader stages for every draw (`setShader` changes them). */
  shader?: CustomShader;
  /** Ground for height captures (default true; `DrawOptions.ground`). */
  ground?: boolean;
  /** No clip cuts or ghosts any draw of it (default false; `DrawOptions.clipExempt`). */
  clipExempt?: boolean;
  /** A closed solid: section caps cut through it (default false; `DrawOptions.solid`). */
  solid?: boolean;
  name?: string;
  /**
   * The placement's key, part of every stable ID it draws (as
   * `SceneItemOptions.id`). Unique in its world. Default the model's URL; a
   * second placement of one model without one takes an ordinal (`#2`), which
   * depends on the order placements were made.
   */
  id?: string;
  /** Labels by taxonomy for everything it draws (`SceneItemOptions.labels`). */
  labels?: Labels;
  /** Where its features' labels come from (`SceneItemOptions.taxonomies`). */
  taxonomies?: readonly TaxonomyDeclaration[];
  /** How its features' IDs are made (`SceneItemOptions.identity`). */
  identity?: IdentityDeclaration;
  /** Initial view mask of every draw (default: all views). */
  viewMask?: number;
  /**
   * Draws the model once per instance (GPU instancing, culled per
   * instance): one draw per primitive however many instances. Matrices are
   * in the placement's frame (e.g. east-north-up offsets), applied before
   * the axis correction, like 1.x `ModelInstanceCollection` instances
   * relative to a shared frame.
   */
  instances?: ModelInstances;
}

/**
 * How a model is placed (`ModelResource.place`). A matrix or a place, and
 * a parent or a height reference: each pair one or the other, in the type.
 */
export type PlacementOptions = PlacementCommon &
  PlacementWhere &
  PlacementAnchor;

/** Placement options only engine content uses (tiles, terrain). */
export type InternalPlacementOptions = PlacementOptions & {
  /** Ray casts may hit it (tilesets with `enableCollision`). */
  collision?: boolean;
  /** Drawn behind all other content (the bare ellipsoid's tiles). */
  underlay?: boolean;
  /**
   * A tile's content, for its stable IDs: its tileset's canonical URL and
   * the content relative to it. Its item is the scene item that draws it.
   */
  contentIdentity?: { source: string; content: string };
};

/** GPU instances of a whole model (`PlacementOptions.instances`). */
export interface ModelInstances {
  /** Column-major 4×4 affine matrices, 16 numbers per instance. */
  matrices: ArrayLike<number>;
  /** Linear RGBA tint per instance, 4 numbers each. */
  tints?: ArrayLike<number>;
  /** Local feature ID per instance (picking and styling per instance). */
  featureIds?: ArrayLike<number>;
  /** Drawn only within / beyond a distance (`InstanceOptions`). */
  visibleWithin?: number;
  visibleBeyond?: number;
}

/** A primitive's node frame, to express model-space instances in it. */
interface InstanceFrame {
  local: Float64Array;
  inverse: Float64Array;
  /** The primitive's own `EXT_mesh_gpu_instancing` instances, if any. */
  gltf?: Float32Array;
}

/**
 * A glTF asset's GPU resources in one world: uploaded once, shared by all
 * of a `ModelResource`'s placements, freed with it.
 */
interface UploadedAsset {
  meshes: MeshHandle[];
  materials: number[];
  textureSets: number[];
  textures: ContentTexture[];
  /** Texture sets with property textures, by `${material}|${mesh}`. */
  propertySets: Map<string, number>;
  /** Per glTF material, and the default material last. */
  readonly drawMaterials: Array<{
    index: number;
    textureSet: number;
    doubleSided: boolean;
  }>;
  bytes: number;
}

/**
 * What placing needs from a parsed asset, kept by its `ModelResource`: the
 * node tree, lights and feature tables, not the geometry or images (on the
 * GPU already), so a held model doesn't keep its CPU data alive.
 */
interface PlacementTemplate {
  draws: GltfDraw[];
  lights: GltfLight[];
  /** At least one: a composite's inner tiles, or the asset itself. */
  parts: GltfAssetPart[];
  /** Per draw, the feature table of its mesh, if any. */
  drawTables: Array<FeatureTable | undefined>;
  /** The first table (i3dm's batch table, for its instances). */
  firstTable?: FeatureTable;
  /** Per draw, its mesh's feature-ID sets and identity set (`GltfMesh.featureSets`). */
  drawSets: Array<{ set: number; sets?: FeatureIdSetInfo[] }>;
  /** One file's nodes, for its placements' parts (none for a composite). */
  nodes?: readonly (GltfNode | undefined)[];
  /** Its animations' node channels. */
  animations?: readonly GltfAnimation[];
}

/** What a placement's engine provides: its ground clamping and its animations' clock. */
export interface ModelHost {
  readonly clamping: HeightClamping;
  /**
   * Steps animations on the scene clock. Without it (a source's content,
   * `contentModelPlacer`) nothing would advance them, so its placements
   * list none.
   */
  readonly animation?: ModelAnimationHost;
}

/** A model's state, shared with the inspector and the leak check. */
export interface ModelUsage {
  name: string;
  bytes: number;
  placements: number;
  released: boolean;
  freed: boolean;
  /** Garbage-collected without `release()`: its GPU memory stays. */
  leaked: boolean;
}

/** The leak check's view of a model: its state and (weakly) its world. */
interface Tracked {
  state: ModelUsage;
  world: WeakRef<World>;
}

/** A world's models, for the inspector (`modelUsage`), on the world (rule 5). */
const MODELS = new SlotKey<Set<ModelUsage>>("model usage");

/**
 * Models garbage-collected without `release()`: their GPU memory stays
 * until the world is destroyed, so say so (the handle is the caller's to
 * release, as a file handle is).
 */
const leakCheck =
  typeof FinalizationRegistry === "undefined"
    ? undefined
    : new FinalizationRegistry<Tracked>(({ state, world }) => {
        // A destroyed world took its models' GPU memory with it.
        const alive = world.deref();
        if (state.released || state.freed || !alive || alive.destroyed) {
          return;
        }
        state.leaked = true;
        console.warn(
          `ModelResource "${state.name}" was garbage-collected without release(): its ${(state.bytes / 1048576).toFixed(1)} MB of GPU memory stays until its world is destroyed.`,
        );
      });

/**
 * A world's models: name, GPU bytes, placements, and whether released or
 * leaked (the inspector's memory section).
 */
export function modelUsage(world: World): ModelUsage[] {
  return [...(world.slots.get(MODELS) ?? [])].map((m) => ({ ...m }));
}

/** Assets whose decoded images an upload closed (`releaseSourceData`). */
const sourceReleased = new WeakSet<GltfAsset>();

/**
 * A glTF asset uploaded into one world: its meshes, materials and textures
 * on the GPU, placed any number of times (`place`). The handle is the
 * caller's reference: the model is freed once it is released and no
 * placements remain, so removing placements never frees a model still
 * held, and a one-off model is released right after placing it (the
 * placement keeps it):
 *
 * ```ts
 * using model = await engine.loadModel(world, url);
 * model.place({ modelMatrix }); // freed when this placement is removed
 * ```
 *
 * As a handle in Bevy (`Handle<T>`) or Filament (`FilamentAsset`): uploads
 * are explicit and owned, never shared behind the caller's back.
 */
export class ModelResource implements Disposable {
  readonly world: World;
  readonly name: string | undefined;
  /** @internal Its canonical reference, for stable IDs (`ModelResourceOptions.source`). */
  readonly source: string | undefined;
  readonly colorTransfer: "srgb" | "gamma2.2";
  readonly axes: NonNullable<ModelResourceOptions["axes"]>;
  /** @internal The GPU resources. */
  readonly upload: UploadedAsset;
  /** @internal What placing needs. */
  readonly template: PlacementTemplate;
  /** @internal The engine's clamping. */
  readonly host: ModelHost;
  /** @internal The triangles kept per draw (`retainGeometry`), or undefined. */
  readonly retained: readonly (RetainedMesh | undefined)[] | undefined;
  /** The asset until its source data is released. */
  private asset: GltfAsset | undefined;
  private readonly state: ModelUsage;

  /** @internal The engine's own modules make one here: the constructor is private. */
  static make(
    host: ModelHost,
    world: World,
    asset: GltfAsset,
    upload: UploadedAsset,
    options: ModelResourceOptions,
  ): ModelResource {
    return new ModelResource(host, world, asset, upload, options);
  }

  /** Use `engine.loadModel` or `engine.uploadModel`. */
  private constructor(
    host: ModelHost,
    world: World,
    asset: GltfAsset,
    upload: UploadedAsset,
    options: ModelResourceOptions,
  ) {
    this.host = host;
    this.world = world;
    this.asset = asset;
    this.upload = upload;
    this.name = options.name;
    this.source = options.source;
    this.colorTransfer = options.colorTransfer ?? "srgb";
    this.axes = options.axes ?? "gltf";
    this.retained = options.retainGeometry ? retainMeshes(asset) : undefined;
    this.template = {
      draws: asset.draws,
      lights: asset.lights ?? [],
      parts: asset.parts ?? [
        {
          ...(asset.rtcCenter ? { rtcCenter: asset.rtcCenter } : {}),
          ...(asset.instances ? { instances: asset.instances } : {}),
        },
      ],
      drawTables: asset.draws.map((d) => {
        const table = asset.meshes[d.mesh]?.featureTable;
        return table !== undefined ? asset.featureTables[table] : undefined;
      }),
      ...(asset.featureTables[0] ? { firstTable: asset.featureTables[0] } : {}),
      drawSets: asset.draws.map((d) => {
        const mesh = asset.meshes[d.mesh];
        return {
          set: mesh?.featureIds ? (mesh.identitySet ?? 0) : -1,
          ...(mesh?.featureSets && { sets: mesh.featureSets }),
        };
      }),
      // A composite's inner tiles aren't one file: no parts.
      ...(asset.nodes && !asset.parts ? { nodes: asset.nodes } : {}),
      ...(asset.animations && !asset.parts
        ? { animations: asset.animations }
        : {}),
    };
    this.state = {
      name: options.name ?? "model",
      bytes: upload.bytes,
      placements: 0,
      released: false,
      freed: false,
      leaked: false,
    };
    world.slots.getOrMake(MODELS, () => new Set()).add(this.state);
    leakCheck?.register(
      this,
      { state: this.state, world: new WeakRef(world) },
      this.state,
    );
  }

  /** GPU bytes: arena geometry plus textures, shared by its placements. */
  get bytes(): number {
    return this.upload.bytes;
  }

  /** Placements not yet removed. */
  get placementCount(): number {
    return this.state.placements;
  }

  /** The handle was released (`release`); it can't place any more. */
  get released(): boolean {
    return this.state.released;
  }

  /** Its GPU resources are freed (released, and no placements left). */
  get freed(): boolean {
    return this.state.freed;
  }

  /** Places it in its world: one root transform and a draw per primitive. */
  place(options: PlacementOptions): ModelPlacement {
    return placeModel(this, options);
  }

  /**
   * Closes the asset's decoded images (when `releaseSourceData: false`
   * kept them): the CPU copy freed, the asset no longer uploadable.
   */
  releaseSourceData(): void {
    const asset = this.asset;
    if (!asset) {
      return;
    }
    this.asset = undefined;
    closeImages(asset.images);
    sourceReleased.add(asset);
  }

  /**
   * Gives up the handle: the model is freed now, or with its last
   * placement. Placing from a released handle throws.
   */
  release(): void {
    if (this.state.released) {
      return;
    }
    this.state.released = true;
    leakCheck?.unregister(this.state);
    this.freeIfUnused();
  }

  [Symbol.dispose](): void {
    this.release();
  }

  /** @internal A placement was added. */
  placed(): void {
    this.state.placements++;
  }

  /** @internal A placement was removed. */
  unplaced(): void {
    this.state.placements--;
    this.freeIfUnused();
  }

  private freeIfUnused(): void {
    if (!this.state.released || this.state.placements > 0 || this.state.freed) {
      return;
    }
    this.state.freed = true;
    this.world.slots.get(MODELS)?.delete(this.state);
    freeUpload(this.world, this.upload);
  }
}

/** Closes decoded images (their CPU memory freed now, not at GC). */
function closeImages(images: GltfImage[]): void {
  for (const image of images) {
    if (image instanceof ImageBitmap) {
      image.close();
    }
  }
}

/**
 * glTF is y-up and z-forward; CesiumJS 1.x maps it to z-up, x-forward with
 * `Y_UP_TO_Z_UP × Z_UP_TO_X_UP` (ModelUtility.getAxisCorrectionMatrix).
 * Column-major, matching 1.x `Axis`.
 */
const Y_UP_TO_Z_UP = Float64Array.from([
  1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1,
]);
const Z_UP_TO_X_UP = Float64Array.from([
  0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1,
]);
const AXIS_CORRECTION = m4.multiply(m4.mat4(), Y_UP_TO_Z_UP, Z_UP_TO_X_UP);
const X_UP_TO_Z_UP = Float64Array.from([
  0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1,
]);

/**
 * Uploads a parsed glTF asset into a world: textures (sRGB where glTF says
 * so, with mips), materials and texture sets, and meshes, as a
 * `ModelResource` the caller owns. Transactional (docs/design/gpu-limits-and-capacities.md): an upload that
 * runs out of room releases what it took and leaves the asset as it was,
 * so streaming can retry the tile once eviction frees room.
 */
export function uploadModel(
  host: ModelHost,
  world: World,
  asset: GltfAsset,
  options: ModelResourceOptions = {},
): ModelResource {
  if (sourceReleased.has(asset)) {
    throw new Error(
      "uploadModel: this asset's source data (its decoded images) was released by an earlier upload; place that ModelResource, or load the asset again.",
    );
  }
  const gamma22 = options.colorTransfer === "gamma2.2";
  const textures = new TextureUploader(world.mirror.textures, asset);
  const taken = {
    materials: [] as number[],
    textureSets: [] as number[],
    meshes: [] as MeshHandle[],
  };
  let upload: UploadedAsset;
  try {
    upload = uploadAssetInto(world, asset, gamma22, textures, taken);
  } catch (error) {
    for (const mesh of taken.meshes) {
      world.removeMesh(mesh);
    }
    for (const material of taken.materials) {
      world.removeMaterial(material);
    }
    for (const set of taken.textureSets) {
      world.removeTextureSet(set);
    }
    // The images stay open: a retry of the same asset uploads them again.
    for (const texture of textures.textures) {
      texture.destroy();
    }
    throw error;
  }
  const model = ModelResource.make(host, world, asset, upload, options);
  if (options.releaseSourceData !== false) {
    model.releaseSourceData();
  }
  return model;
}

function uploadAssetInto(
  world: World,
  asset: GltfAsset,
  gamma22: boolean,
  textures: TextureUploader,
  taken: { materials: number[]; textureSets: number[]; meshes: MeshHandle[] },
): UploadedAsset {
  const addMaterial = (options: MaterialOptions) => {
    const index = world.addMaterial(options);
    taken.materials.push(index);
    return index;
  };
  const createTextureSet = (options: TextureSetOptions) => {
    const index = world.createTextureSet(options);
    taken.textureSets.push(index);
    return index;
  };
  const setOptions = asset.materials.map((m): TextureSetOptions => ({
    baseColor: textures.binding(m.baseColorTexture, !gamma22),
    metallicRoughness: textures.binding(m.metallicRoughnessTexture, false),
    normal: textures.binding(m.normalTexture, false),
    occlusion: textures.binding(m.occlusionTexture, false),
    emissive: textures.binding(m.emissiveTexture, !gamma22),
  }));
  const materials = asset.materials.map((m, i) => ({
    // Its textures by reference (World.textureRefs, the bindless seam).
    index: addMaterial({
      ...materialData(m, gamma22),
      textures: world.textureRefs(setOptions[i]!),
    }),
    textureSet: createTextureSet(setOptions[i]!),
    doubleSided: m.doubleSided,
  }));
  // glTF default material: white, metallic 1, roughness 1. Shared by
  // content (World.addMaterial), so one slot serves every asset.
  const defaultMaterial = {
    index: addMaterial({ metallic: 1, roughness: 1 }),
    textureSet: 0,
    doubleSided: false,
  };
  const arenaBefore = world.arenaBytes;
  // Property textures: each mesh's (at most 2) bound in its texture sets.
  const propertyTextures = asset.meshes.map((mesh) =>
    [...new Set((mesh.propertyTextures ?? []).map((p) => p.texture))].slice(
      0,
      2,
    ),
  );
  const meshes: MeshHandle[] = asset.meshes.map((mesh, m) => {
    const slots = propertyTextures[m]!;
    // Its features' table (as the draws' `features`), for custom shaders.
    const table =
      mesh.featureTable !== undefined
        ? asset.featureTables[mesh.featureTable]
        : asset.instances
          ? asset.featureTables[0]
          : undefined;
    const handle = world.addMesh({
      ...mesh,
      featureTable: table,
      propertyTextures: (mesh.propertyTextures ?? [])
        .filter((p) => slots.includes(p.texture))
        .map(({ texture, ...p }) => ({ ...p, slot: slots.indexOf(texture) })),
    });
    taken.meshes.push(handle);
    return handle;
  });
  // A texture set per material and mesh with property textures: the
  // material's textures and the mesh's property textures.
  const propertySets = new Map<string, number>();
  for (const draw of asset.draws) {
    const slots = propertyTextures[draw.mesh]!;
    const key = `${draw.material}|${draw.mesh}`;
    if (slots.length === 0 || propertySets.has(key)) {
      continue;
    }
    propertySets.set(
      key,
      createTextureSet({
        ...(draw.material >= 0 ? setOptions[draw.material] : {}),
        properties: slots.map((t) => textures.binding(t, false)),
      }),
    );
  }
  const arenaBytes = world.arenaBytes - arenaBefore;
  return {
    meshes,
    materials: [...materials.map((m) => m.index), defaultMaterial.index],
    textureSets: [
      ...materials.map((m) => m.textureSet),
      ...propertySets.values(),
    ],
    propertySets,
    textures: textures.textures,
    drawMaterials: [...materials, defaultMaterial],
    bytes: arenaBytes + textures.bytes,
  };
}

/**
 * Places a model in its world: a root transform (`modelMatrix` or `at`), a
 * transform per node below it and one draw per node primitive. Transforms
 * compose in float64, so large Earth-fixed coordinates never reach
 * float32. `EXT_mesh_gpu_instancing` nodes draw their mesh once per
 * instance, culled per instance on the GPU. Transactional, as the upload
 * (docs/design/gpu-limits-and-capacities.md): a placement that runs out of draws or transforms removes what
 * it placed.
 */
export function placeModel(
  model: ModelResource,
  options: InternalPlacementOptions,
): ModelPlacement {
  if (model.released) {
    throw new Error(
      `ModelResource "${model.name ?? "model"}" was released: it can't be placed. Keep the handle while placing, and release it after.`,
    );
  }
  // The type allows one or the other; JavaScript callers can pass both.
  const both = options as { parent?: unknown; heightReference?: string };
  if (both.parent && both.heightReference && both.heightReference !== "none") {
    throw new Error("place: a heightReference needs a model without parent");
  }
  const world = model.world;
  if (options.anchor !== undefined) {
    const anchor = contentAnchor(world, options.anchor, "place");
    if (options.parent) {
      const under = world.anchorOf(options.parent);
      if (under !== anchor) {
        throw new Error(
          `place: the parent hangs under ${under?.name ?? "no anchor"}, not ${anchor.name}; leave out the anchor, or give the parent's.`,
        );
      }
    } else if (
      both.heightReference &&
      both.heightReference !== "none" &&
      anchor.body === undefined
    ) {
      throw new Error(
        `place: a heightReference clamps to its body's ground; ${anchor.name} is an anchor with no body.`,
      );
    }
  }
  const placed: { draws: DrawHandle[]; lights: LightHandle[] } = {
    draws: [],
    lights: [],
  };
  let root: TransformHandle | undefined;
  // A model's own placement is its item; a tile's item is its scene item.
  checkItemIdentity(options, "place");
  const item =
    options.contentIdentity === undefined
      ? itemIdentity(world, options, modelSource(model))
      : undefined;
  try {
    const placement = placeGltf(model, options, placed, item, (handle) => {
      root = handle;
    });
    model.placed();
    return placement;
  } catch (error) {
    if (item) {
      world.identities.releaseItemKey(item.key);
    }
    for (const light of placed.lights) {
      world.removeLight(light);
    }
    for (const draw of placed.draws) {
      world.removeDraw(draw);
    }
    if (root) {
      world.removeTransform(root);
    }
    throw error;
  }
}

/** A model placed through a content's draw sink (`placeModelThrough`). */
export interface SinkPlacement {
  /** Its draws, in the asset's draw order. */
  readonly draws: readonly DrawHandle[];
  /** Removes its draws and transforms; the model is freed once released and unplaced. */
  remove(): void;
}

/**
 * @internal Places `model` through a content's draw sink (CS-556): a root
 * transform with `matrix` under `anchor`, a transform per node below it and
 * a draw per node primitive. Each draw is named `<key>/<node and primitive>`
 * (`DrawOptions.id`) and carries no identity of its own: its content gives
 * it its feature and instance IDs, keyed by its primitive's identity set
 * and carrying every feature-ID set it has (`drawSets`, as `placeModel`'s
 * `drawIdentity` keys them), and places it once per item. For one
 * glTF file: a composite's parts and i3dm's instances are tile content's,
 * and are refused; `EXT_mesh_gpu_instancing` draws its instances. Its
 * lights aren't placed yet. Counts as one placement of `model` until
 * removed; transactional, as `placeModel`.
 */
export function placeModelThrough(
  model: ModelResource,
  target: ModelDrawSink,
  options: {
    readonly key: string;
    readonly matrix: ArrayLike<number>;
    readonly anchor?: TransformHandle;
  },
): SinkPlacement {
  if (model.released) {
    throw new Error(
      "placeModelThrough: the model was released: it can't be placed.",
    );
  }
  const { upload, template: asset } = model;
  const sink = target.sink;
  if (asset.parts.length > 1 || asset.parts[0]?.instances) {
    throw new Error(
      "placeModelThrough: a composite's parts and i3dm's instances are tile content's, not a glTF file's.",
    );
  }
  const draws: DrawHandle[] = [];
  const transforms: TransformHandle[] = [];
  let placed = false;
  const remove = () => {
    for (const draw of draws) {
      sink.removeDraw(draw);
    }
    // Nodes first, then the root they hang under.
    for (let i = transforms.length - 1; i >= 0; i--) {
      sink.removeTransform(transforms[i]!);
    }
    draws.length = 0;
    transforms.length = 0;
    if (placed) {
      placed = false;
      model.unplaced();
    }
  };
  try {
    const root = sink.addTransform(options.matrix, options.anchor);
    transforms.push(root);
    model.placed();
    placed = true;
    const part = asset.parts[0];
    const correction = m4.mat4();
    if (part?.rtcCenter) {
      correction[12] = part.rtcCenter[0];
      correction[13] = part.rtcCenter[1];
      correction[14] = part.rtcCenter[2];
    }
    if (model.axes !== "none") {
      m4.multiply(
        correction,
        correction,
        model.axes === "3d-tiles"
          ? Y_UP_TO_Z_UP
          : model.axes === "3d-tiles-x-up"
            ? X_UP_TO_Z_UP
            : AXIS_CORRECTION,
      );
    }
    const rootMatrix = m4.mat4();
    rootMatrix.set(Array.from(options.matrix).slice(0, 16));
    const nodes = new Map<Float64Array, TransformHandle>();
    for (let d = 0; d < asset.draws.length; d++) {
      const draw = asset.draws[d]!;
      const local = m4.multiply(m4.mat4(), correction, draw.matrix);
      let node = nodes.get(draw.matrix);
      if (!node) {
        node = sink.addTransform(local, root);
        transforms.push(node);
        nodes.set(draw.matrix, node);
      }
      const material =
        upload.drawMaterials[
          draw.material >= 0 ? draw.material : upload.drawMaterials.length - 1
        ]!;
      // A mirroring transform flips the winding; draw those without
      // culling. An anchor is rigid, so the root and node decide it.
      const mirrored =
        determinant3(m4.multiply(m4.mat4(), rootMatrix, local)) < 0;
      const sets = asset.drawSets[d] ?? { set: -1 };
      draws.push(
        target.addDraw(
          {
            id: `${options.key}/${draw.path ?? `d${d}`}`,
            mesh: upload.meshes[draw.mesh]!,
            transform: node,
            material: material.index,
            textureSet:
              upload.propertySets.get(`${draw.material}|${draw.mesh}`) ??
              material.textureSet,
            doubleSided: material.doubleSided || mirrored,
            ...(model.name !== undefined ? { name: model.name } : {}),
            ...(asset.drawTables[d] ? { features: asset.drawTables[d] } : {}),
            ...(draw.instances
              ? {
                  instances: {
                    matrices: draw.instances,
                    ...(draw.instanceFeatureIds
                      ? { featureIds: draw.instanceFeatureIds }
                      : {}),
                  },
                }
              : {}),
          },
          {
            set: sets.set,
            ...(sets.sets ? { sets: sets.sets } : {}),
          },
        ),
      );
    }
  } catch (error) {
    remove();
    throw error;
  }
  return { draws, remove };
}

/**
 * The placement's matrix: `modelMatrix`, or east-north-up at `at` on the
 * ellipsoid of the anchor's body (the Earth's WGS 84 for an anchor with none).
 */
function placementMatrix(world: World, options: PlacementOptions): Mat4 {
  if (options.modelMatrix) {
    return options.modelMatrix;
  }
  const { longitude, latitude, height = 0 } = options.at!;
  const anchor = options.parent
    ? world.anchorOf(options.parent)
    : contentAnchor(world, options.anchor, "place");
  const ellipsoid = anchor?.body?.ellipsoid ?? Ellipsoid.WGS84;
  return eastNorthUpToFixedFrame(
    ellipsoid.cartographicToCartesian(
      fromDegrees(longitude, latitude, height),
      v3.vec3(),
    ),
    ellipsoid,
    m4.mat4(),
  );
}

/** A model's source for its IDs: its URL, else its name. */
function modelSource(model: ModelResource): string {
  return model.source ?? `model:${model.name ?? ""}`;
}

function placeGltf(
  model: ModelResource,
  options: InternalPlacementOptions,
  placed: { draws: DrawHandle[]; lights: LightHandle[] },
  item: ItemIdentity | undefined,
  onRoot: (root: TransformHandle) => void,
): ModelPlacement {
  const { world, upload, template: asset } = model;
  const modelMatrix = placementMatrix(world, options);
  const composite = asset.parts.length > 1;
  // i3dm content: its instances, relative to their origin in tile space.
  const contentInstances = (part: GltfAssetPart) =>
    options.instances === undefined ? part.instances : undefined;
  const originOf = (instances: NonNullable<GltfAssetPart["instances"]>) => {
    const translation = m4.mat4();
    translation[12] = instances.origin[0];
    translation[13] = instances.origin[1];
    translation[14] = instances.origin[2];
    return translation;
  };
  // One part's origin is the placement's root; a composite's are below it.
  const only = composite ? undefined : contentInstances(asset.parts[0]!);
  const root = world.addTransform(
    only ? m4.multiply(m4.mat4(), modelMatrix, originOf(only)) : modelMatrix,
    options.parent ?? contentAnchor(world, options.anchor, "place"),
  );
  onRoot(root);
  const rootWorld = world.worldMatrix(root);
  const parts = asset.parts.map((part) => {
    const instances = contentInstances(part);
    const frame =
      composite && instances
        ? world.addTransform(originOf(instances), root)
        : root;
    // Below the root: RTC_CENTER × axis correction × node, as 1.x
    // ModelSceneGraph composes modelMatrix × RTC_CENTER × axis × node.
    const correction = m4.mat4();
    if (part.rtcCenter) {
      correction[12] = part.rtcCenter[0];
      correction[13] = part.rtcCenter[1];
      correction[14] = part.rtcCenter[2];
    }
    if (model.axes !== "none") {
      m4.multiply(
        correction,
        correction,
        model.axes === "3d-tiles"
          ? Y_UP_TO_Z_UP
          : model.axes === "3d-tiles-x-up"
            ? X_UP_TO_Z_UP
            : AXIS_CORRECTION,
      );
    }
    const user: ModelInstances | undefined =
      options.instances ??
      (instances
        ? { matrices: instances.matrices, featureIds: instances.featureIds }
        : undefined);
    return {
      frame,
      frameWorld: frame === root ? rootWorld : world.worldMatrix(frame),
      correction,
      user,
      spheres: [] as Array<{ center: Vec3; radius: number }>,
    };
  });
  const nodes = new Map<Float64Array, TransformHandle>();
  // Each glTF node's transform and draws, for its parts (one file's).
  const named = asset.nodes !== undefined;
  const nodeTransforms = new Map<number, TransformHandle>();
  const nodeDraws = new Map<number, PartDraw[]>();
  const draws = placed.draws;
  // `setInstance` moves one set of instances: an application's, or a lone
  // i3dm's. A composite's parts each have their own, so none.
  const instanced =
    options.instances ?? (composite ? undefined : parts[0]!.user);
  const userCount = instanced ? instanced.matrices.length / 16 : 0;
  const frames: InstanceFrame[] | undefined = instanced ? [] : undefined;
  for (let d = 0; d < asset.draws.length; d++) {
    const draw = asset.draws[d]!;
    const part = parts[draw.part ?? 0]!;
    const { user, spheres } = part;
    // One transform per node: its primitives share the node's matrix.
    const local = m4.multiply(m4.mat4(), part.correction, draw.matrix);
    let node = nodes.get(draw.matrix);
    if (!node) {
      node = world.addTransform(local, part.frame);
      nodes.set(draw.matrix, node);
    }
    const worldMatrix = m4.multiply(m4.mat4(), part.frameWorld, local);
    const material =
      upload.drawMaterials[
        draw.material >= 0 ? draw.material : upload.drawMaterials.length - 1
      ]!;
    const mesh = upload.meshes[draw.mesh]!;
    // A mirroring transform flips the winding; draw those without culling.
    const mirrored = determinant3(worldMatrix) < 0;
    const handle = world.addDraw({
      mesh,
      transform: node,
      material: material.index,
      textureSet:
        upload.propertySets.get(`${draw.material}|${draw.mesh}`) ??
        material.textureSet,
      doubleSided: material.doubleSided || mirrored,
      unlit: options.unlit,
      ...(options.shader ? { shader: options.shader } : {}),
      collision: options.collision,
      underlay: options.underlay,
      ...(options.ground === false ? { ground: false } : {}),
      ...(options.solid ? { solid: true } : {}),
      ...(options.clipExempt ? { clipExempt: true } : {}),
      name: options.name,
      viewMask: options.viewMask,
      features:
        asset.drawTables[d] ??
        (!composite && only ? asset.firstTable : undefined),
      identity: drawIdentity(model, options, item, d, draw),
      ...(user
        ? {
            instances: modelInstances(
              user,
              local,
              draw.instances,
              frames ?? [],
            ),
          }
        : draw.instances
          ? {
              instances: {
                matrices: draw.instances,
                ...(draw.instanceFeatureIds
                  ? { featureIds: draw.instanceFeatureIds }
                  : {}),
              },
            }
          : {}),
    });
    draws.push(handle);
    if (named && draw.node !== undefined) {
      nodeTransforms.set(draw.node, node);
      let list = nodeDraws.get(draw.node);
      if (!list) {
        list = [];
        nodeDraws.set(draw.node, list);
      }
      list.push({ draw: handle, material: material.index });
    }
    const meshCenter = v3.vec3(...mesh.center);
    const placements: Mat4[] = [];
    if (draw.instances) {
      for (let k = 0; k < draw.instances.length; k += 16) {
        const instance = m4.mat4();
        instance.set(draw.instances.subarray(k, k + 16));
        placements.push(m4.multiply(instance, worldMatrix, instance));
      }
    } else {
      placements.push(worldMatrix);
    }
    for (const m of placements) {
      spheres.push({
        center: m4.transformPoint(v3.vec3(), m, meshCenter),
        radius: mesh.radius * (Math.cbrt(Math.abs(determinant3(m))) || 1),
      });
    }
  }
  // Its lights, at their nodes (one placement: not for instanced models).
  const lights = placed.lights;
  for (const light of asset.lights) {
    const part = parts[light.part ?? 0]!;
    if (part.user) {
      continue;
    }
    let node = nodes.get(light.matrix);
    if (!node) {
      node = world.addTransform(
        m4.multiply(m4.mat4(), part.correction, light.matrix),
        part.frame,
      );
      nodes.set(light.matrix, node);
    }
    if (named && light.node !== undefined) {
      nodeTransforms.set(light.node, node);
    }
    lights.push(
      world.addLight({
        type: light.type,
        color: light.color,
        intensity: light.intensity,
        range: light.range,
        innerConeAngle: light.innerConeAngle,
        outerConeAngle: light.outerConeAngle,
        transform: node,
      }),
    );
  }
  const partBounds = parts.map(({ spheres, user, frameWorld }) => {
    const sphere = unionSphere(spheres);
    return user ? instanceBounds(sphere, frameWorld, user.matrices) : sphere;
  });
  const bounds = composite ? unionSphere(partBounds) : partBounds[0]!;
  const placement = ModelPlacement.make(
    model,
    draws,
    lights,
    item?.key,
    root,
    // The bounds in the root's frame: they follow it (moves, clamping).
    m4.transformPoint(
      v3.vec3(),
      m4.invertAffine(m4.mat4(), rootWorld),
      bounds.center,
    ),
    bounds.radius,
    userCount,
    frames,
    asset.nodes
      ? {
          world,
          nodes: asset.nodes,
          animations: asset.animations ?? [],
          correction: parts[0]!.correction,
          transforms: nodeTransforms,
          draws: nodeDraws,
          instanced: instanced !== undefined,
          host: model.host.animation,
        }
      : undefined,
  );
  const reference = options.heightReference ?? "none";
  if (reference !== "none") {
    placement.anchor(reference, options.heightOffset);
  }
  return placement;
}

/**
 * What draw `d` of a placement is, for its stable IDs: the source, the
 * content (a tile's, then a composite's part, then the glTF node and
 * primitive) and its feature-ID sets.
 */
function drawIdentity(
  model: ModelResource,
  options: InternalPlacementOptions,
  item: ItemIdentity | undefined,
  d: number,
  draw: GltfDraw,
): DrawIdentity {
  const tile = options.contentIdentity;
  const path = `${draw.part !== undefined ? `c${draw.part}/` : ""}${draw.path ?? `d${d}`}`;
  const sets = model.template.drawSets[d];
  return {
    source: tile?.source ?? modelSource(model),
    content: tile ? `${tile.content}#${path}` : path,
    set: sets?.set ?? -1,
    ...(sets?.sets && { sets: sets.sets }),
    scope: tile ? "tile" : "global",
    ...(item && { item }),
  };
}

/**
 * A primitive's instances for model-space instance matrices P: its draw
 * sits at root × L (L: axis correction × node), so each instance is
 * L⁻¹ × P × L in the draw's frame (× the primitive's own glTF instance G,
 * instance-major, when it has `EXT_mesh_gpu_instancing`).
 */
function modelInstances(
  user: ModelInstances,
  local: Float64Array,
  gltf: Float32Array | undefined,
  frames: InstanceFrame[],
): InstanceOptions {
  const inverse = m4.invertAffine(m4.mat4(), local);
  frames.push({ local, inverse, ...(gltf ? { gltf } : {}) });
  const count = user.matrices.length / 16;
  const perUser = gltf ? gltf.length / 16 : 1;
  const out = new Float32Array(count * perUser * 16);
  const p = new Float64Array(16);
  const m = new Float64Array(16);
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 16; k++) {
      p[k] = user.matrices[i * 16 + k]!;
    }
    conjugate(m, inverse, p, local);
    for (let j = 0; j < perUser; j++) {
      const o = (i * perUser + j) * 16;
      if (gltf) {
        multiplyAffineInto(out, o, m, gltf, j * 16);
      } else {
        out.set(m, o);
      }
    }
  }
  const repeat = (values: ArrayLike<number> | undefined, width: number) => {
    if (!values || perUser === 1) {
      return values;
    }
    const r = new Float32Array(count * perUser * width);
    for (let i = 0; i < count * perUser; i++) {
      for (let k = 0; k < width; k++) {
        r[i * width + k] = values[Math.floor(i / perUser) * width + k]!;
      }
    }
    return r;
  };
  const tints = repeat(user.tints, 4);
  const featureIds = repeat(user.featureIds, 1);
  return {
    matrices: out,
    ...(tints ? { tints } : {}),
    ...(featureIds ? { featureIds } : {}),
    ...(user.visibleWithin !== undefined
      ? { visibleWithin: user.visibleWithin }
      : {}),
    ...(user.visibleBeyond !== undefined
      ? { visibleBeyond: user.visibleBeyond }
      : {}),
  };
}

/**
 * A model placed in its world (`ModelResource.place`): a root transform,
 * its draws and lights. Remove it with `remove()` (or `using`); calling
 * anything else on a removed placement throws, rather than touching
 * handles the world has given to something else.
 */
export class ModelPlacement implements Disposable {
  readonly model: ModelResource;
  /** One per node primitive. */
  readonly draws: readonly DrawHandle[];
  /** Its `KHR_lights_punctual` lights (`World.setLight` changes them). */
  readonly lights: readonly LightHandle[];
  /** The root transform; node transforms hang off it. */
  readonly transform: TransformHandle;
  /** GPU instances placed with `instances` (0: none). */
  readonly instanceCount: number;
  /** @internal Per draw, for `setInstance`. */
  readonly instanceFrames: readonly InstanceFrame[] | undefined;
  /** What its parts are made from, until they are (`partTable`). */
  private partsInput: PartsInput | undefined;
  private parts_: PartTable | undefined;
  private clamp_: Clamp | undefined;
  private removed_ = false;
  /** A `setShader` swap waiting for its pipelines. */
  private readonly swap: ShaderSwap;

  /** @internal The engine's own modules make one here: the constructor is private. */
  static make(
    model: ModelResource,
    draws: DrawHandle[],
    lights: LightHandle[],
    itemKey: string | undefined,
    transform: TransformHandle,
    localCenter: Vec3,
    radius: number,
    instanceCount: number,
    instanceFrames: InstanceFrame[] | undefined,
    parts?: PartsInput,
  ): ModelPlacement {
    const placement = new ModelPlacement(
      model,
      draws,
      lights,
      itemKey,
      transform,
      localCenter,
      radius,
      instanceCount,
      instanceFrames,
    );
    placement.partsInput = parts;
    return placement;
  }

  /** Use `ModelResource.place`. */
  private constructor(
    model: ModelResource,
    draws: DrawHandle[],
    lights: LightHandle[],
    /** The item key it claimed (a model's own placement), released when removed. */
    private readonly itemKey: string | undefined,
    transform: TransformHandle,
    private readonly localCenter: Vec3,
    private readonly radius: number,
    instanceCount: number,
    instanceFrames: InstanceFrame[] | undefined,
  ) {
    this.model = model;
    this.draws = draws;
    this.lights = lights;
    this.transform = transform;
    this.instanceCount = instanceCount;
    this.instanceFrames = instanceFrames;
    this.swap = new ShaderSwap({
      world: model.world,
      draws: () => this.draws,
      apply: (shader) => {
        if (!this.removed_) {
          this.applyShader(shader);
        }
      },
    });
  }

  /**
   * The triangles of its draws as placed now (each draw's matrix moves with
   * the placement), when its model was loaded with `retainGeometry`;
   * undefined otherwise. Draws that are not triangle lists, and instanced
   * placements, have none.
   */
  geometry(): ModelGeometry[] | undefined {
    this.alive("geometry");
    const retained = this.model.retained;
    if (!retained) {
      return undefined;
    }
    const out: ModelGeometry[] = [];
    if (this.instanceCount > 0) {
      return out;
    }
    this.draws.forEach((draw, i) => {
      const mesh = retained[i];
      const matrix = mesh && this.model.world.drawMatrix(draw);
      if (mesh && matrix) {
        out.push({ draw, ...mesh, matrix });
      }
    });
    return out;
  }

  /** Its ground clamping, with a `heightReference`. */
  get clamp(): Clamp | undefined {
    return this.clamp_;
  }

  get removed(): boolean {
    return this.removed_;
  }

  /**
   * Where it stands now (moves and clamping included), in its anchor's
   * coordinates: Earth-fixed under the Earth's.
   */
  bounds(): { center: Vec3; radius: number } {
    this.alive("bounds");
    const m = this.model.world.worldMatrix(this.transform);
    return {
      center: m4.transformPoint(v3.vec3(), m, this.localCenter),
      radius: this.radius,
    };
  }

  /**
   * Moves it: in its anchor's coordinates (Earth-fixed under the Earth's),
   * or relative to its parent. A clamped placement
   * is anchored again where it now stands.
   */
  setTransform(matrix: Mat4): void {
    this.alive("setTransform");
    this.model.world.setTransform(this.transform, matrix);
    const clamp = this.clamp_;
    if (clamp) {
      clamp.remove();
      this.clamp_ = undefined;
      this.anchor(clamp.options.heightReference, clamp.options.offset);
    }
  }

  /** Shows or hides all of it. */
  setVisible(visible: boolean): void {
    this.alive("setVisible");
    this.model.world.setTransformVisible(this.transform, visible);
  }

  /**
   * The paths of its parts, its glTF nodes, parents first: node names
   * joined by '/' from the scene's root (`/body/Wheel_FL`). Where a name is
   * missing, repeats among its siblings, holds a '/' or reads as
   * `node[<n>]`, the segment is `node[<n>]`, with `n` the node's index in
   * the file's `nodes`. Empty for a model that wasn't one glTF file (a
   * composite tile) or was made without nodes.
   * @experimental Paths' syntax and escaping wait on the API review (CS-102).
   */
  parts(): string[] {
    this.alive("parts");
    return this.partTable()?.list() ?? [];
  }

  /**
   * One of its parts, by its path (`parts()`); a `node[<n>]` segment also
   * names a named node. Its overrides (`matrix`, `show`, `tint`, `opacity`)
   * are this placement's, and the same path gives the same part. Throws
   * for a path that names no part.
   * @experimental Its shape waits on the API review (CS-102).
   */
  part(path: string): ModelPart {
    this.alive("part");
    const table = this.partTable();
    if (!table) {
      throw new RangeError(
        "ModelPlacement.part: this model has no parts: it wasn't one glTF file.",
      );
    }
    return table.part(path);
  }

  /**
   * Its glTF animations, in the file's order, each with this placement's
   * own controller on its world's scene clock: stopped until played. Empty
   * for a model with none, for a placement with `instances` (its node
   * matrices are in its instances), and for a source's content, which
   * nothing steps.
   * @experimental Its shape waits on the API review (CS-102).
   */
  get animations(): readonly ModelAnimation[] {
    this.alive("animations");
    return this.partTable()?.animations ?? [];
  }

  private partTable(): PartTable | undefined {
    if (!this.parts_ && this.partsInput) {
      this.parts_ = new PartTable(this.partsInput);
      this.partsInput = undefined;
    }
    return this.parts_;
  }

  /**
   * Changes the custom shader of every draw (undefined: the default), in
   * place: the draws move between batches, nothing is placed again. They
   * draw the engine's default material until the new shader's pipelines are
   * made. With `swap: "whenReady"` they keep drawing the current shader
   * until the new one's pipelines for the passes drawn are made and its
   * textures are loaded, then change in one step. A newer `setShader`
   * (either kind) replaces a swap still waiting, so only the latest wins. A
   * shader that fails to compile is never swapped to: the model keeps the
   * current one and `Engine.errors` has the failure. A swap still waiting
   * when the world is destroyed ends the same way: the model keeps the
   * current shader, and nothing it waited with outlives the world.
   */
  setShader(
    shader: CustomShader | undefined,
    options?: { swap?: "whenReady" },
  ): void {
    this.alive("setShader");
    if (options?.swap === "whenReady") {
      this.swap.request(shader, this.currentShader());
      return;
    }
    this.swap.cancel();
    this.applyShader(shader);
  }

  /** What its draws draw with: the first one's (they are changed together). */
  private currentShader(): CustomShader | undefined {
    const first = this.draws[0];
    return first
      ? this.model.world.draws.drawBatches[first.index]?.shader
      : undefined;
  }

  private applyShader(shader: CustomShader | undefined): void {
    for (const draw of this.draws) {
      this.model.world.setDrawShader(draw, shader);
    }
  }

  /**
   * Moves, hides or tints GPU instance `index` (placed with `instances`);
   * `matrix` is in the placement's frame, as when placed.
   */
  setInstance(
    index: number,
    change: {
      matrix?: ArrayLike<number>;
      visible?: boolean;
      tint?: ArrayLike<number>;
    },
  ): void {
    this.alive("setInstance");
    const frames = this.instanceFrames;
    if (!frames || index < 0 || index >= this.instanceCount) {
      throw new RangeError(`instance ${index} of ${this.instanceCount}`);
    }
    // Scratch only: moving every instance of a large fleet each frame must
    // not allocate per call.
    const matrix = change.matrix;
    if (matrix) {
      for (let k = 0; k < 16; k++) {
        scratchP[k] = matrix[k]!;
      }
    }
    scratchChange.matrix = matrix ? scratchOut : undefined;
    scratchChange.visible = change.visible;
    scratchChange.tint = change.tint;
    const world = this.model.world;
    const draws = this.draws;
    for (let d = 0; d < draws.length; d++) {
      const frame = frames[d]!;
      if (matrix) {
        conjugate(scratchM, frame.inverse, scratchP, frame.local);
      }
      const perUser = frame.gltf ? frame.gltf.length / 16 : 1;
      for (let j = 0; j < perUser; j++) {
        if (matrix) {
          if (frame.gltf) {
            multiplyAffineInto(scratchOut, 0, scratchM, frame.gltf, j * 16);
          } else {
            scratchOut.set(scratchM);
          }
        }
        world.setInstance(draws[d]!, index * perUser + j, scratchChange);
      }
    }
  }

  /**
   * Removes it from its world (again: nothing); its model is freed with
   * its last placement once the model's handle is released.
   */
  remove(): void {
    if (this.removed_) {
      return;
    }
    this.removed_ = true;
    this.swap.cancel();
    this.clamp_?.remove();
    this.clamp_ = undefined;
    const world = this.model.world;
    for (const light of this.lights) {
      world.removeLight(light);
    }
    for (const draw of this.draws) {
      world.removeDraw(draw);
    }
    // After its draws: the blended materials its parts made go with them.
    this.parts_?.dispose();
    this.partsInput = undefined;
    world.removeTransform(this.transform);
    if (this.itemKey !== undefined) {
      world.identities.releaseItemKey(this.itemKey);
    }
    this.model.unplaced();
  }

  [Symbol.dispose](): void {
    this.remove();
  }

  /** @internal Clamps it to the ground at its translation. */
  anchor(reference: HeightReference, offset: number | undefined): void {
    const world = this.model.world;
    const m = world.localMatrix(this.transform);
    // On the ellipsoid of the body its anchor belongs to.
    const under = world.anchorOf(this.transform);
    const ellipsoid = under?.body?.ellipsoid ?? Ellipsoid.WGS84;
    const at = ellipsoid.cartesianToCartographic(
      v3.vec3(m[12]!, m[13]!, m[14]!),
      { longitude: 0, latitude: 0, height: 0 },
    );
    if (at) {
      this.clamp_ = this.model.host.clamping.add(world, this.transform, {
        heightReference: reference,
        ...at,
        ...(under !== undefined ? { anchor: under } : {}),
        ...(offset !== undefined ? { offset } : {}),
      });
    }
  }

  private alive(what: string): void {
    if (this.removed_) {
      throw new Error(`ModelPlacement.${what}: the placement was removed.`);
    }
  }
}

const scratchP = new Float64Array(16);
const scratchM = new Float64Array(16);
const scratchT = new Float64Array(16);
const scratchOut = new Float32Array(16);
const scratchChange: {
  matrix?: ArrayLike<number>;
  visible?: boolean;
  tint?: ArrayLike<number>;
} = {};

/** out = a × p × b (column-major 4×4). */
function conjugate(
  out: Float64Array,
  a: Float64Array,
  p: Float64Array,
  b: Float64Array,
): void {
  m4.multiply(scratchT, p, b);
  m4.multiply(out, a, scratchT);
}

/** out[o..] = a × b[bo..] (b float32), column-major. */
function multiplyAffineInto(
  out: Float32Array,
  o: number,
  a: Float64Array,
  b: Float32Array,
  bo: number,
): void {
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[o + c * 4 + r] =
        a[r]! * b[bo + c * 4]! +
        a[4 + r]! * b[bo + c * 4 + 1]! +
        a[8 + r]! * b[bo + c * 4 + 2]! +
        a[12 + r]! * b[bo + c * 4 + 3]!;
    }
  }
}

/**
 * The bounds of a model's instances: its bounding sphere (Earth-fixed)
 * moved into the model frame, placed by each instance matrix.
 */
function instanceBounds(
  sphere: { center: Vec3; radius: number },
  root: Float64Array,
  matrices: ArrayLike<number>,
): { center: Vec3; radius: number } {
  const inverse = m4.invertAffine(m4.mat4(), root);
  const c = m4.transformPoint(v3.vec3(), inverse, sphere.center);
  const spheres: Array<{ center: Vec3; radius: number }> = [];
  for (let k = 0; k < matrices.length; k += 16) {
    const x =
      matrices[k]! * c[0]! +
      matrices[k + 4]! * c[1]! +
      matrices[k + 8]! * c[2]! +
      matrices[k + 12]!;
    const y =
      matrices[k + 1]! * c[0]! +
      matrices[k + 5]! * c[1]! +
      matrices[k + 9]! * c[2]! +
      matrices[k + 13]!;
    const z =
      matrices[k + 2]! * c[0]! +
      matrices[k + 6]! * c[1]! +
      matrices[k + 10]! * c[2]! +
      matrices[k + 14]!;
    const scale = Math.max(
      Math.hypot(matrices[k]!, matrices[k + 1]!, matrices[k + 2]!),
      Math.hypot(matrices[k + 4]!, matrices[k + 5]!, matrices[k + 6]!),
      Math.hypot(matrices[k + 8]!, matrices[k + 9]!, matrices[k + 10]!),
    );
    spheres.push({
      center: m4.transformPoint(v3.vec3(), root, v3.vec3(x, y, z)),
      radius: sphere.radius * scale,
    });
  }
  return unionSphere(spheres);
}

/** Frees a model's GPU resources. */
function freeUpload(world: World, upload: UploadedAsset): void {
  for (const mesh of upload.meshes) {
    world.removeMesh(mesh);
  }
  for (const material of upload.materials) {
    world.removeMaterial(material);
  }
  for (const set of upload.textureSets) {
    world.removeTextureSet(set);
  }
  for (const texture of upload.textures) {
    texture.destroy();
  }
  upload.meshes.length = 0;
  upload.materials.length = 0;
  upload.textureSets.length = 0;
  upload.textures.length = 0;
}

function materialData(m: GltfMaterial, gamma22: boolean) {
  let flags = gamma22 ? MaterialFlags.gamma22Textures : 0;
  if (m.unlit) {
    flags |= MaterialFlags.unlit;
  }
  if (m.doubleSided) {
    flags |= MaterialFlags.doubleSided;
  }
  if (m.alphaMode === "MASK") {
    flags |= MaterialFlags.alphaMask;
  }
  if (m.alphaMode === "BLEND") {
    flags |= MaterialFlags.alphaBlend;
  }
  if (m.baseColorTexture !== undefined) {
    flags |= MaterialFlags.baseColorTexture;
  }
  if (m.metallicRoughnessTexture !== undefined) {
    flags |= MaterialFlags.metallicRoughnessTexture;
  }
  if (m.normalTexture !== undefined) {
    flags |= MaterialFlags.normalTexture;
  }
  if (m.occlusionTexture !== undefined) {
    flags |= MaterialFlags.occlusionTexture;
  }
  if (m.emissiveTexture !== undefined) {
    flags |= MaterialFlags.emissiveTexture;
  }
  return {
    baseColor: m.baseColor,
    emissive: m.emissive,
    metallic: m.metallic,
    roughness: m.roughness,
    alphaCutoff: m.alphaCutoff,
    normalScale: m.normalScale,
    occlusionStrength: m.occlusionStrength,
    flags,
  };
}

/**
 * Makes the asset's textures and samplers on the world's device on demand,
 * one texture per (image, color space, mips): content describes them
 * (`TextureImage`, glTF's samplers) and the device uploads them.
 */
class TextureUploader {
  /** Every texture created, freed with the model. */
  readonly textures: ContentTexture[] = [];
  /** Approximate device bytes of those textures (mips included). */
  bytes = 0;
  private readonly images = new Map<string, ContentTexture>();
  private readonly samplers = new Map<string, DeviceSampler>();

  constructor(
    private readonly device: ContentTextures,
    private readonly asset: GltfAsset,
  ) {}

  binding(
    textureIndex: number | undefined,
    srgb: boolean,
  ): TextureBinding | undefined {
    if (textureIndex === undefined) {
      return undefined;
    }
    const texture = this.asset.textures[textureIndex];
    if (!texture || this.asset.images[texture.image] === undefined) {
      return undefined;
    }
    return this.device.binding(
      this.texture(texture.image, srgb, texture.sampler.mipmaps),
      this.sampler(texture.sampler),
    );
  }

  private texture(
    imageIndex: number,
    srgb: boolean,
    mipmaps: boolean,
  ): ContentTexture {
    const key = `${imageIndex}|${srgb}|${mipmaps}`;
    let texture = this.images.get(key);
    if (!texture) {
      texture = this.device.createTexture({
        label: `image${imageIndex}`,
        image: this.asset.images[imageIndex]!,
        srgb,
        mipmaps,
      });
      this.textures.push(texture);
      this.bytes += texture.bytes;
      this.images.set(key, texture);
    }
    return texture;
  }

  private sampler(s: GltfSampler): DeviceSampler {
    const key = JSON.stringify(s);
    let sampler = this.samplers.get(key);
    if (!sampler) {
      sampler = this.device.createSampler(s);
      this.samplers.set(key, sampler);
    }
    return sampler;
  }
}

function determinant3(m: Mat4): number {
  return (
    m[0]! * (m[5]! * m[10]! - m[9]! * m[6]!) -
    m[4]! * (m[1]! * m[10]! - m[9]! * m[2]!) +
    m[8]! * (m[1]! * m[6]! - m[5]! * m[2]!)
  );
}

function unionSphere(spheres: Array<{ center: Vec3; radius: number }>): {
  center: Vec3;
  radius: number;
} {
  const center = v3.vec3();
  if (spheres.length === 0) {
    return { center, radius: 0 };
  }
  for (const s of spheres) {
    v3.add(center, center, s.center);
  }
  v3.scale(center, center, 1 / spheres.length);
  let radius = 0;
  for (const s of spheres) {
    radius = Math.max(radius, v3.distance(center, s.center) + s.radius);
  }
  return { center, radius };
}
