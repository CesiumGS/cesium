import { PlacementRows } from "./placementTable.ts";
import { RangeAllocator } from "../gpu/RangeAllocator.ts";
import { NO_GPU, Slabs } from "./Slabs.ts";
import { isHeadless, noContent } from "./headlessContext.ts";
import { CpuTable, INITIAL_ROWS } from "./CpuTable.ts";
import { DrawConstants } from "../render/drawConstants.ts";
import type { Placement, PlacementParameter } from "./placement.ts";
import {
  checkItemIdentity,
  itemIdentity as makeItemIdentity,
  type SceneItem,
  type SceneItemOptions,
} from "./SceneItem.ts";
import {
  MAX_DRAW_SLOTS,
  IdentityTable,
  type Identity,
  type ItemIdentity,
} from "./identity.ts";
import {
  SourceContent,
  type ContentItem,
  type ContentItemOptions,
} from "../source/content.ts";
import type { Tileset3D } from "../streaming/Tileset3D.ts";
import type { TileCurvilinearMap } from "../streaming/tileCurvilinearMap.ts";
import type { Occluder } from "../streaming/occluders.ts";

const NO_OCCLUDERS: readonly Occluder[] = [];
import {
  INSTANCE_WORDS,
  INSTANCE_COUNT_WORD,
  INSTANCE_FIRST_WORD,
  MATERIAL_SIZE,
  DRAW_ITEM_SIZE,
  RECORD_WORDS,
  TRANSFORM_WORDS,
  FEATURE_ID_WORD,
  FLAGS_WORD,
  CASTER_MASK_WORD,
  IMAGERY_SLICE_WORD,
  IMAGERY_FROM_WORD,
  IMAGERY_FADE_WORD,
  TERRAIN_CLIP_WORD,
  VIEW_MASK_WORD,
  PLACEMENT_WORD,
  NO_PLACEMENT,
  ALL_VIEWS,
  DRAW_OVERHEAD_BYTES,
  MAX_TERRAIN_CLIPS,
  MAX_TERRAIN_CLIP_BLOCKS,
  RecordFlags,
} from "../render/layout.ts";
import type { Body } from "./Body.ts";
import type { FrameKey } from "../camera/frameResolver.ts";
import type { MeshData } from "./meshes.ts";
import type { BrepForm } from "../brep/form.ts";
import type { GpuPatchData } from "../brep/gpuPatches.ts";
import type { RenderContext, SurfaceKey } from "./RenderContext.ts";
import type { CustomShader } from "./CustomShader.ts";
import type { PointCuller } from "./PointCuller.ts";
import { stringIds } from "./stringIds.ts";
import { Container, NodeSlots, type Disposable } from "./containment.ts";
import type { UniformDeclaration } from "./uniforms.ts";
import type { LightHandle, LightOptions } from "./lights.ts";
import {
  NO_ACCELERATION,
  type AccelerationStructures,
} from "../streaming/acceleration.ts";
import type {
  SubmissionMode,
  AnchorHandle,
  TransformFrameKey,
  WorldOptions,
  WorldMemory,
  MeshHandle,
  PatchMesh,
  PointMesh,
  MaterialOptions,
  TextureSetOptions,
  DrawOptions,
  DrawHandle,
  TransformHandle,
  ClipBox,
  ClipHandle,
  CastRay,
  CastOptions,
  HitIdentity,
} from "./world/types.ts";
import type { SlotFeature } from "./world/firstIds.ts";
import type { IdRead } from "./world/slotHold.ts";
import {
  resolveTransforms,
  addTransform,
  setTransform,
  setTransformVisible,
  localMatrix,
  worldMatrix,
  drawMatrix,
  removeTransform,
  transformAlive,
  addAnchor,
  bodyAnchor,
  findBodyAnchor,
  anchorOf,
  drawAnchor,
  placeAnchor,
  anchorMatrix,
  removeAnchor,
  frameOf,
} from "./world/transforms.ts";
import {
  addMesh,
  addPointMesh,
  setPointProperties,
  removeMesh,
} from "./world/meshes.ts";
import {
  addPatchMesh,
  readPatchStats,
  setPatchErrorPixels,
  withPatchDisplay,
  type PatchDisplay,
  type PatchDrawStats,
  type PatchMeshOptions,
} from "./world/patches.ts";
import { drawsReady } from "./world/ready.ts";
import type { BrepHandle, BrepOptions } from "./world/brep.ts";
import { requireBrepDrawPath } from "./world/brepSeam.ts";
import {
  addMaterial,
  removeMaterial,
  removeTextureSet,
  textureRefs,
  createTextureSet,
  materialWithFlags,
} from "./world/materials.ts";
import {
  allocateClip,
  freeClip,
  setPlaceholder,
  addTerrainClipRegion,
  removeTerrainClipRegion,
  setTerrainClipOpacity,
  setTerrainClipGround,
  setTerrainClip,
} from "./world/terrainClips.ts";
import { castRays } from "./world/rays.ts";
import {
  WorldCurvilinearMaps,
  type HeightNormalInfo,
  type CurvilinearStats,
} from "./world/worldCurvilinearMaps.ts";
import type { CurvilinearAt } from "./curvilinearAnchor.ts";
import type { Route } from "../camera/route.ts";
import {
  releasePlacementParameter,
  createPlacementParameter,
  setPlacement,
  drawPlacement,
} from "./world/placements.ts";
import {
  setPointCuller,
  createPointCuller,
  drawSplatPicks,
  drawSplats,
} from "./world/points.ts";
import {
  addDraw,
  dropDrawShaders,
  setDrawShader,
  setDrawMaterial,
  twinDraw,
  removeDraw,
  setInstance,
  setInstanceStreams,
} from "./world/draws.ts";
import type { BundleKind } from "../render/world/bundles.ts";
import { WorldClips, type ClipSet, type WorldClip } from "./world/clips.ts";
import { WorldScene } from "./world/worldScene.ts";
import type { PatchPickSource } from "./world/domains.ts";
import { WorldRaster } from "../render/world/worldRaster.ts";
import { WorldDraws } from "./world/worldDraws.ts";
import type { WebGpuWorldMirror } from "../render/world/worldMirror.ts";

/**
 * Scene content shared by any number of views: a geometry arena (separate
 * attribute streams pulled by vertex shaders), a material table, texture
 * sets, and a table of draw records mirrored to the GPU.
 *
 * Records that share a mesh, material, texture set and cull mode form a
 * batch. Per view, the cull kernels cull records and compacts the visible
 * ones into their batch's slice of an instance list; the bundle then issues
 * one indirect draw per batch. The bundle is rebuilt only when draws are added.
 */
/** A view mask of every view: it names none in particular. */
const EVERY_VIEW = 0xffffffff;

export class World {
  /** @internal Rasterizer data: records, batches, bundles, culling, GPU tables. */
  readonly raster: WorldRaster = new WorldRaster();
  /** @internal Scene data: transforms, anchors, material keys, placements, feature tables. */
  readonly scene: WorldScene = new WorldScene();
  /** @internal Draw data on the CPU, renderer-neutral: records, batches, transform, instance and material tables. */
  readonly draws: WorldDraws = new WorldDraws();
  /** @internal The device's copy of this world (`WorldMirror`): the WebGPU tables, bundles and cull. */
  readonly mirror: WebGpuWorldMirror;
  /**
   * @internal Draws under an anchor whose route to the render root crosses a
   * curvilinear map, drawn curvilinear by fits of it (scene/world/worldCurvilinearMaps.ts). The engine steps
   * it once a frame.
   */
  readonly curvilinearMaps: WorldCurvilinearMaps = new WorldCurvilinearMaps(
    this,
  );
  /** @internal The world's clip sets (`addClip`, scene/world/clips.ts). */
  readonly clipSets: WorldClips = new WorldClips(this);
  /** @internal The stable IDs of its draws' features (scene/identity.ts). */
  readonly identities: IdentityTable = new IdentityTable({
    scene: this.scene,
    itemIdentity: (draw) =>
      this.itemIdentity({ ...draw, name: this.scene.names[draw.index] }),
    wordAt: (word) => this.scene.firstIds.lookup(word),
    report: (message) => this.ctx.errors.report("resource", message),
  });

  /**
   * Stable identity and labels (CS-815): what a `StableId` from a pick, a
   * ray hit or an ID image names, and the host's labels by ID. IDs never
   * depend on the order content loaded in.
   */
  get identity(): Identity {
    return this.identities;
  }
  /** @internal What one draw costs the tables (`DrawSink.drawOverheadBytes`). */
  readonly drawOverheadBytes = DRAW_OVERHEAD_BYTES;
  /** @internal A custom shader's pipeline is ready: draw with it from now on. */
  readonly shaderReady = () => {
    this.raster.bundle = undefined;
    this.version++;
    this.changedViews = ALL_VIEWS;
  };

  private static nextId = 1;
  /** Stable identity (indexes in lists shift as worlds come and go). */
  readonly id = World.nextId++;
  readonly maxDraws: number;
  readonly maxTransforms: number;
  readonly maxInstances: number;
  readonly maxMaterials: number;
  /**
   * @internal The limit notices in force for this world's imagery, as
   * `SlicePool.limits` bits, so the engine reports each as it starts.
   */
  limitNotices = 0;
  /** Geometry, in slabs of one storage binding each (scene/Slabs.ts). */
  readonly slabs: Slabs;
  /**
   * The transform table's own top level, where transforms under no anchor
   * sit (render space, as every draw was before anchors).
   */
  readonly root: FrameKey = Object.freeze({ name: "transform table" });
  /**
   * Counts changes that move a transform node or an anchor in the table
   * root: `setTransform`, `placeAnchor` and removals. The core's frame
   * resolver (`tableResolver`) reports it as the revision of any route
   * through a node (`frameOf`).
   */
  get transformRevision(): number {
    return this.scene.transformRevision_;
  }
  /**
   * Counts changes to the anchors' places in the table root: `placeAnchor`
   * and `removeAnchor` only. A route between anchors and the root changes
   * only with it, so animating a node re-places no anchor.
   */
  get anchorPlaceRevision(): number {
    return this.scene.anchorPlaceRevision_;
  }
  /**
   * Counts changes to what a ray may meet: draws added and removed
   * (`addDraw`, `removeDraw`), a draw's views changed (`setViewMask`, as
   * selections show and hide cached tiles), and terrain clip regions added
   * or removed. The query interface reports it as the revision of what a
   * ray may meet (`Engine.queries`).
   */
  get contentRevision(): number {
    return this.scene.contentRevision_;
  }
  /**
   * The acceleration-structure lifetime hook (spec section 7.10): told of
   * each draw added and removed here, and of each tile placed and unloaded
   * by the world's tilesets. A no-op by default; a ray-query engine sets
   * its own.
   */
  acceleration: AccelerationStructures = NO_ACCELERATION;
  /** Point and spot lights by slot (`addLight`), free slots undefined. */
  private readonly lights: Array<LightOptions | undefined> = [];
  private readonly lightGenerations: number[] = [];
  private readonly freeLights: number[] = [];
  /**
   * Bumped by every change that can alter a rendered frame (records,
   * materials).
   */
  version = 0;
  /** Rays cast since the world was made (`castRays`), for the frame stats. */
  raysCast = 0;
  /**
   * View bits (`Engine.viewBit`) of every record changed since the engine
   * last rendered: the views that can see a change, so on-demand rendering
   * redraws only those. A changed view mask contributes its old and new
   * bits; a material change, every view. A change wakes the engine's
   * frame loop (`RenderContext.wake`).
   */
  get changedViews(): number {
    return this.changedViews_;
  }
  set changedViews(views: number) {
    this.changedViews_ = views;
    // Every change, not only the first since a frame: a frame that failed
    // leaves the bits set, and the loop must still wake (`wake` is cheap
    // once a frame is asked for).
    if (views !== 0) {
      this.ctx.wake();
    }
  }
  private changedViews_ = 0;

  /** Replaced as the tables grow (`tableGeneration`). */
  recordBuffer!: GPUBuffer;
  transformBuffer!: GPUBuffer;
  /** Replaced when the instance table grows (`instanceGeneration`). */
  instanceBuffer!: GPUBuffer;
  /** Per draw item and view: its camera-relative matrix and record (cull). */
  itemBuffer!: GPUBuffer;
  materialBuffer!: GPUBuffer;
  /** Mixed-LOD clip boxes, `CLIP_BOXES` per block. */
  clipBuffer!: GPUBuffer;
  /**
   * Counts table growths: whatever binds a world table's buffer (the
   * instance table, records, transforms, materials) rebinds when it
   * changes. Bindless: with resource tables the buffers would stay bound by
   * index and only this counter's users change.
   */
  instanceGeneration = 0;
  /** `instanceGeneration` by its general name. */
  get tableGeneration(): number {
    return this.instanceGeneration;
  }
  readonly maxPointSets: number;

  constructor(
    /** @internal */ readonly ctx: RenderContext,
    options: WorldOptions = {},
    /** @internal Its engine's signal: the world's is a child of it. */
    parent?: AbortSignal,
  ) {
    this.container = new Container("world", parent);
    const headless = isHeadless(ctx);
    const device = headless ? NO_GPU : ctx.device;
    // Ceilings: the option, and what one storage binding holds (the
    // device's capacity limits; the tables start small and grow to them).
    const binding = ctx.capacities.storageBindingBytes;
    const fits = (rowBytes: number) => Math.floor(binding / rowBytes);
    // Rows the item buffer (80 bytes each, draws first) can address.
    const itemLimit = fits(DRAW_ITEM_SIZE);
    this.maxDraws = Math.min(
      options.maxDraws ?? 1 << 18,
      fits(RECORD_WORDS * 4),
      Math.floor(itemLimit / 2),
      // The identity index names a row by slot × 2³² + local feature,
      // exact in a double for slots below 2²¹ (scene/identity.ts).
      MAX_DRAW_SLOTS,
    );
    this.maxTransforms = Math.min(
      options.maxTransforms ?? this.maxDraws,
      fits(TRANSFORM_WORDS * 4),
    );
    this.maxMaterials = Math.min(
      options.maxMaterials ?? 1 << 16,
      fits(MATERIAL_SIZE),
    );
    this.maxPointSets = options.maxPointSets ?? 4096;
    this.raster.drawRows = Math.min(this.maxDraws, INITIAL_ROWS);
    this.raster.materialRows = Math.min(this.maxMaterials, INITIAL_ROWS);
    this.maxInstances = Math.min(
      options.maxInstances ?? 16384,
      itemLimit - this.maxDraws,
    );
    // A slab is one storage binding at most, and 256 MiB (growing to it).
    this.slabs = new Slabs(
      device,
      {
        // A headless world holds no geometry (`headlessContext`).
        vertexBudget: headless ? 0 : (options.vertexBytes ?? 1 << 30),
        indexBudget: headless ? 0 : (options.indexBytes ?? 1 << 29),
        slabCap: headless
          ? 0
          : Math.min(binding, options.slabBytes ?? 256 << 20),
        ...(headless && { unavailable: () => noContent("geometry") }),
        bindingBytes: binding,
      },
      () => this.flushUploads(),
      (slab) => this.mirror.slabReplaced(slab),
    );

    this.draws.drawConstants = new DrawConstants(this.maxDraws);
    this.draws.drawGeneration = new Uint32Array(this.draws.drawConstants.rows);
    this.draws.drawOwnedTransform = new Int32Array(
      this.draws.drawConstants.rows,
    ).fill(-1);
    this.draws.transforms = new CpuTable(TRANSFORM_WORDS, this.maxTransforms);
    const t = this.draws.transforms.rows;
    this.scene.transformLocal = new Float64Array(t * 16);
    this.scene.transformWorld = new Float64Array(t * 16);
    this.scene.transformParent = new Int32Array(t).fill(-1);
    this.scene.transformGeneration = new Uint32Array(t);
    this.scene.transformLive = new Uint8Array(t);
    this.scene.transformHidden = new Uint8Array(t);
    this.scene.transformHiddenWorld = new Uint8Array(t);
    this.scene.transformAnchor = new Uint8Array(t);
    this.scene.transformPendingFlag = new Uint8Array(t);
    this.scene.transformStamp = new Uint32Array(t);
    this.draws.instances = new CpuTable(
      INSTANCE_WORDS,
      Math.max(1, this.maxInstances),
    );
    this.draws.instanceAllocator = new RangeAllocator(this.maxInstances, 1);
    this.draws.placements = new PlacementRows();
    const materials = new ArrayBuffer(
      Math.min(this.maxMaterials, INITIAL_ROWS) * MATERIAL_SIZE,
    );
    this.draws.materialsF32 = new Float32Array(materials);
    this.draws.materialsU32 = new Uint32Array(materials);

    this.scene.maxClipBlocks = Math.max(
      2,
      Math.min(
        options.maxClipBlocks ?? 1 << 14,
        fits(this.raster.clipScratch.byteLength),
      ),
    );
    this.scene.terrainClipBudget = Math.min(
      MAX_TERRAIN_CLIPS * MAX_TERRAIN_CLIP_BLOCKS,
      Math.floor((this.scene.maxClipBlocks - 1) / 4),
    );
    this.scene.placeholderCapacity =
      this.scene.maxClipBlocks - 1 - this.scene.terrainClipBudget;
    this.raster.clipRows = Math.min(this.scene.maxClipBlocks, 256);
    this.mirror = ctx.createMirror!(this);

    this.addMaterial({}); // material 0: white, lit, untextured
    if (!headless) {
      this.createTextureSet({}); // texture set 0: defaults
    }
  }

  /**
   * Binds everything again from the world's current state (groups and
   * bundles): after a frame the GPU rejected, in case a group named
   * something since replaced.
   */
  rebind(): void {
    this.mirror.rebind();
  }

  /** Number of record slots in use, including hidden and freed-but-trailing slots. */
  get recordCount(): number {
    return this.draws.drawCount;
  }

  /** Number of batches, i.e. indirect draw calls per view. */
  /** Arena, table and fixed-buffer usage, for diagnostics. */
  get memory(): WorldMemory {
    return {
      vertexBytes: {
        used: this.slabs.vertexUsed,
        capacity: this.slabs.options.vertexBudget,
      },
      indexBytes: {
        used: this.slabs.indexUsed,
        capacity: this.slabs.options.indexBudget,
      },
      draws: {
        used: this.draws.drawCount - this.draws.freeSlots.length,
        capacity: this.maxDraws,
      },
      transforms: {
        used: this.scene.transformCount - this.scene.freeTransforms.length,
        capacity: this.maxTransforms,
      },
      instances: {
        used: this.draws.instanceAllocator.used,
        capacity: this.maxInstances,
      },
      materials: {
        used: this.scene.materialByKey.size,
        capacity: this.maxMaterials,
      },
      clipBlocks: {
        used: this.scene.placeholderBlocks,
        capacity: this.scene.placeholderCapacity,
      },
      terrainClipBlocks: {
        used: this.scene.terrainClipBlocks,
        capacity: this.scene.terrainClipBudget,
      },
      pointSets: {
        used: this.raster.pointDraws.size,
        capacity: this.maxPointSets,
      },
      batches: this.draws.batches.size,
      slabs: this.slabs.slabs
        .filter((x) => x !== undefined)
        .map((x) => ({
          id: x.id,
          vertexBytes: x.vertexBuffer.size,
          vertexUsed: x.vertex.used,
          indexBytes: x.indexBuffer.size,
          indexUsed: x.index.used,
        })),
      slabBytes: this.slabs.options.slabCap,
      tableBytes:
        this.recordBuffer.size +
        this.transformBuffer.size +
        this.instanceBuffer.size +
        this.itemBuffer.size +
        this.materialBuffer.size +
        this.clipBuffer.size +
        this.raster.drawArguments.itemList.size +
        this.raster.drawArguments.buffer.size,
    };
  }

  /**
   * How full the fullest pool is (0 to 1) and which it is: tables against
   * their ceilings, the arenas by bytes. Streaming evicts as it does over its
   * byte budget once this passes a threshold, so uploads rarely meet a full
   * pool (docs/design/gpu-limits-and-capacities.md, "Capacity in the residency
   * budget").
   */
  pressure(): { fraction: number; pool: string } {
    const pools: Array<[string, number, number]> = [
      [
        "draw table",
        this.draws.drawCount - this.draws.freeSlots.length,
        this.maxDraws,
      ],
      [
        "transform table",
        this.scene.transformCount - this.scene.freeTransforms.length,
        this.maxTransforms,
      ],
      ["instance table", this.draws.instanceAllocator.used, this.maxInstances],
      ["material table", this.scene.materialByKey.size, this.maxMaterials],
      ["vertex arena", this.slabs.vertexUsed, this.slabs.options.vertexBudget],
      ["index arena", this.slabs.indexUsed, this.slabs.options.indexBudget],
      // Placeholders' only: terrain regions' blocks are set aside, and
      // evicting tiles wouldn't free them.
      [
        "clip blocks",
        this.scene.placeholderBlocks,
        this.scene.placeholderCapacity,
      ],
      ["point sets", this.raster.pointDraws.size, this.maxPointSets],
    ];
    let fraction = 0;
    let pool = "none";
    for (const [name, used, capacity] of pools) {
      const f = capacity > 0 ? used / capacity : 0;
      if (f > fraction) {
        fraction = f;
        pool = name;
      }
    }
    return { fraction, pool };
  }

  /** Live batches: indirect draws per view. */
  get batchCount(): number {
    return this.draws.batches.size;
  }

  /**
   * Copies the queued geometry into place: the mapped staging buffers
   * filled on this thread, and a buffer-to-buffer copy per write, submitted
   * before anything that reads the arenas (the frame, ray casts) and before
   * any other write to them or a release of their ranges.
   */
  flushUploads(): void {
    this.mirror.sync();
  }

  /** Uploads geometry into the arena as separate attribute streams. */
  addMesh(mesh: MeshData): MeshHandle {
    this.container.live("World.addMesh");
    return addMesh(this, mesh);
  }

  /**
   * A point set's mesh: `capacity` anchors (four floats each: x, y, z
   * relative to the draw's transform, and a fourth value such as a
   * heading) for the GPU or `setPointProperties`' caller to write, and the
   * points' properties, `stride` words each, read by custom shaders as
   * instance values (`streams.layout`, as `InstanceOptions.streams`). A
   * draw of it (`billboard` required) draws six vertices per point and
   * expands each on screen; points whose anchor's x is past 1e37 (or NaN)
   * aren't drawn.
   * Each point is a feature (picking). Nothing is uploaded: anchors start
   * as whatever the arena held, so write them before the first frame.
   */
  addPointMesh(
    capacity: number,
    streams?: {
      stride: number;
      layout?: Record<string, { offset: number; components: number }>;
    },
  ): PointMesh {
    this.container.live("World.addPointMesh");
    return addPointMesh(this, capacity, streams);
  }

  /**
   * @internal Provisional (docs/design/breps-and-geometry-queries.md, step 5, part 1).
   * A b-rep's patches as a mesh: the span records and control points
   * `packGpuPatches` makes, in the arena. A draw of it (`addDraw`) is
   * diced per view on the GPU into chunks of 4 × 4 cells (dice.slang) and
   * drawn with the face as the feature; its materials are opaque.
   * `faces` is the form's face count (the local feature IDs).
   */
  addPatchMesh(
    data: GpuPatchData,
    faces: number,
    options?: PatchMeshOptions,
  ): PatchMesh {
    this.container.live("World.addPatchMesh");
    return addPatchMesh(this, data, faces, options);
  }

  /**
   * @internal Provisional. What the last view's dice made of each patch draw:
   * spans, cells, chunks, triangles and vertex invocations, read back
   * asynchronously (it copies after the frames submitted so far, so call it
   * after a frame has rendered). Measurements, not frames.
   */
  readPatchStats(): Promise<PatchDrawStats[]> {
    return readPatchStats(this);
  }

  /**
   * @internal Provisional (`Engine.whenReady`). Whether, as of the last
   * frame, `draws` (default: all) drew with the pipelines and textures of
   * their shaders and their patch draws were diced.
   */
  ready(draws?: readonly DrawHandle[]): boolean {
    return drawsReady(this, draws);
  }

  /** @internal Provisional. A patch draw's target error, pixels. */
  setPatchErrorPixels(handle: DrawHandle, errorPixels: number): void {
    if (!this.hasDraw(handle)) {
      throw new Error("setPatchErrorPixels: the draw was removed");
    }
    setPatchErrorPixels(this, handle.index, errorPixels);
    this.version++;
    this.changedViews = 0xffffffff;
  }

  /**
   * @internal Provisional. How a patch draw shows its tessellation, live and
   * per view: the dice grid's wireframe, iso lines, flat shading, or only
   * the lines (`PatchDisplay`); an omitted field is off. They are drawn by
   * the fragment stage, so they follow every view's dice, and a trimmed
   * face's trim still cuts them. Picks are not affected.
   */
  setPatchDisplay(handle: DrawHandle, display: PatchDisplay): void {
    if (!this.hasDraw(handle) || !this.raster.patchDraws.has(handle.index)) {
      throw new Error("setPatchDisplay: not a live patch draw");
    }
    const flags =
      this.draws.recordsU32[handle.index * RECORD_WORDS + FLAGS_WORD]!;
    if (
      this.draws.drawConstants.setFlags(
        handle.index,
        withPatchDisplay(flags, display),
      )
    ) {
      this.draws.uploadsPending = true;
      this.version++;
      this.changedViews = 0xffffffff;
    }
  }

  /**
   * @internal Provisional (docs/design/breps-and-geometry-queries.md, step 5, part 2).
   * A b-rep solid in this world: every face the GPU can evaluate as a patch
   * draw diced per view in pixels of error (`errorPixels`), faces that are
   * complete as their (u, v) rect (a box's, a cylinder's side) in one draw and
   * faces with a trim, tested per pixel in the fragment stage, in another;
   * only a face with nothing to draw (no loop of a finite extent) is left
   * out; every patch of degree 1 to 7 is on the GPU. `cpuFaces: "trimmed"`
   * sends every trimmed face to a CPU mesh of the chordal error
   * `cpuTolerance` instead, to compare. The form's coordinates are placed as
   * `addDraw` places a mesh (`parent`, `origin`, `model`), or by a shared
   * `transform`. Faces are features, as the form's face indices.
   * `removeBrep` takes it away. The draw path loads with whatever made the
   * form (the b-rep entry or the caps), through a seam (`world/brepSeam.ts`,
   * CS-1709); this throws while it isn't loaded. The glTF reader runs in
   * workers and doesn't load it.
   */
  addBrep(form: BrepForm, options?: BrepOptions): BrepHandle {
    this.container.live("World.addBrep");
    return requireBrepDrawPath("World.addBrep").addBrep(this, form, options);
  }

  /** @internal Provisional. Removes what `addBrep` made. */
  removeBrep(handle: BrepHandle): void {
    requireBrepDrawPath("World.removeBrep").removeBrep(this, handle);
  }

  /** Writes points' properties (`addPointMesh` streams) from `first` on. */
  setPointProperties(
    mesh: PointMesh,
    first: number,
    data: Float32Array | Uint32Array,
  ): void {
    setPointProperties(this, mesh, first, data);
  }

  /**
   * Frees a mesh's arena ranges. Draws that use it must be removed first.
   * Returns the bytes released.
   */
  removeMesh(mesh: MeshHandle): number {
    return removeMesh(this, mesh);
  }

  /** Bytes in use in the vertex and index arenas. */
  get arenaBytes(): number {
    return this.slabs.vertexUsed + this.slabs.indexUsed;
  }

  /**
   * Adds a material to the table and returns its index. Materials are
   * immutable and shared by content (docs/design/gpu-limits-and-capacities.md, "Shared materials"): a record
   * equal to one in the table returns that index with one more reference,
   * so every terrain tile shares one or two slots instead of taking two
   * each. Each `addMaterial` is balanced by one `removeMaterial`.
   *
   * Bindless: the record will also carry texture references (an array
   * layer today, a resource-table index later), and they join the key the
   * same way; sharing doesn't change when bindless arrives.
   */
  addMaterial(options: MaterialOptions): number {
    this.container.live("World.addMaterial");
    return addMaterial(this, options);
  }

  /**
   * Drops one reference to a material (one per `addMaterial`); the slot is
   * freed with the last. Draws that use it must be removed first.
   */
  removeMaterial(index: number): void {
    removeMaterial(this, index);
  }

  /** Materials in use: distinct records, after sharing. */
  get materialsInUse(): number {
    return this.scene.materialByKey.size;
  }

  /** Frees a texture set (not its textures). Draws must be removed first. */
  removeTextureSet(index: number): void {
    removeTextureSet(this, index);
  }

  /**
   * A material's texture references for `options` (its texture set's
   * textures), by slot (`MaterialTextureSlot`), for `addMaterial`'s
   * `textures`. The bindless seam (docs/design/risks.md, "Bindless textures: not in the PoC, designed for in 2.0", docs/design/gpu-limits-and-capacities.md):
   * with texture sets a reference is the slot itself (the batch binds the
   * set), `NO_TEXTURE` where the slot is empty; a resource-table backend
   * returns each texture's index in the world's table instead, and
   * `createTextureSet` the one group that binds the table. Nothing that
   * calls these, and no shader but opaque.wgsl `materialTexture`, changes.
   */
  textureRefs(options: TextureSetOptions): number[] {
    return textureRefs(this, options);
  }

  /** Binds up to five material textures; missing ones get 1×1 defaults. */
  createTextureSet(options: TextureSetOptions): number {
    this.container.live("World.createTextureSet");
    return createTextureSet(this, options);
  }

  addDraw(options: DrawOptions): DrawHandle {
    this.container.live("World.addDraw");
    return addDraw(this, options);
  }

  /**
   * A point draw's cull in each view, by a compiled kernel (a vector
   * style's layer, vector/PointCuller.ts) instead of the generic one:
   * `encode` runs in the view's cull pass with groups 0–2 set (the view,
   * the world's cull tables, the draw's `PointCull`) and dispatches the
   * point cull, the splats and the draw's arguments. Symbols up to `tiny`
   * pixels it splats (0: none). Undefined restores the generic cull.
   */
  setPointCuller(
    handle: DrawHandle,
    culler: PointCuller | undefined,
    tiny = 0,
  ): void {
    setPointCuller(this, handle, culler, tiny);
  }

  /**
   * A point draw's cull with a style's functions (WGSL defining
   * `styleShow`, `styleSize`, `styleColor`, `styleShapeAt` and
   * `styleOffset`, reading
   * `uniforms.<name>`), for `setPointCuller`.
   */
  createPointCuller(options: {
    code: string;
    uniforms: Record<string, UniformDeclaration>;
    label?: string;
  }): PointCuller {
    this.container.live("World.createPointCuller");
    return createPointCuller(this, options);
  }

  /**
   * The view's point splats over its opaque draws (splat.slang), in its
   * opaque pass after them; nothing when no draw splats.
   */
  drawSplats(pass: GPURenderPassEncoder): boolean {
    return drawSplats(this, pass);
  }

  /**
   * @internal The splats under the pick window, in its pass
   * (render/view/pickDomain.ts), with the pick window's switch on
   * (scene/pickWindow.ts).
   */
  drawSplatPicks(pass: GPURenderPassEncoder): boolean {
    return drawSplatPicks(this, pass);
  }

  /**
   * Changes a draw's custom shader (undefined: the engine's) in place: the
   * draw moves to the batch for its new shader, keeping its record,
   * instances, features and handle. Until the new shader's pipelines
   * compile it draws with the engine's, as a new draw would.
   */
  setDrawShader(handle: DrawHandle, shader: CustomShader | undefined): void {
    setDrawShader(this, handle, shader);
  }

  /**
   * @internal A draw's first global feature ID, as picks read it (0 for a
   * removed draw).
   */
  featureIdOf(handle: DrawHandle): number {
    return this.hasDraw(handle)
      ? this.draws.recordsU32[handle.index * RECORD_WORDS + FEATURE_ID_WORD]!
      : 0;
  }

  /**
   * @internal A draw's material index (`addMaterial`), as its record has
   * it; undefined for a removed draw.
   */
  drawMaterial(handle: DrawHandle): number | undefined {
    return this.hasDraw(handle)
      ? this.draws.drawBatches[handle.index]!.material
      : undefined;
  }

  /**
   * @internal Changes a draw's material in place (an index from
   * `addMaterial`, or `materialWithFlags`), as `setDrawShader` its
   * shader: the draw moves to the batch for its new material, keeping its
   * record, instances, features and handle. The caller holds the
   * material's reference while the draw uses it.
   */
  setDrawMaterial(handle: DrawHandle, material: number): void {
    setDrawMaterial(this, handle, material);
  }

  /**
   * @internal A material like `material` with `flags` (`MaterialFlags`)
   * set too, shared by content as `addMaterial`'s: one more reference,
   * balanced by one `removeMaterial`.
   */
  materialWithFlags(material: number, flags: number): number {
    return materialWithFlags(this, material, flags);
  }

  /**
   * @internal A second draw of `source`'s mesh, on `source`'s transform and
   * with its features, to draw a tileset's tile again (`SceneItem`): the geometry and the transform are shared, so it
   * costs a record, a draw item and its feature IDs. Hidden until given a
   * view mask. Not ground or collision (`SceneItem` sets those for the item
   * that stands for the tileset). Ray queries test each mesh and transform once, whichever draws show it. Undefined for a draw that
   * can't be drawn twice this way: instanced, points or a billboard, whose
   * records are tied to their instance or point tables. Remove it before
   * `source`'s transform goes.
   */
  twinDraw(source: DrawHandle): DrawHandle | undefined {
    const twin = twinDraw(this, source);
    if (twin) {
      this.curvilinearMaps.inherit(source, twin);
    }
    return twin;
  }

  /**
   * @internal Whether the draw can take a dual position: its mesh has the
   * named attribute, with at least 3 components, and it isn't instanced, a
   * point set or a billboard.
   */
  drawHasPosition(handle: DrawHandle, semantic: string): boolean {
    return this.positionRefusal(handle, semantic) === undefined;
  }

  /**
   * @internal Why the draw can't take a dual position, as words that follow
   * "the draw's mesh" or "the draw": undefined when it can.
   */
  positionRefusal(handle: DrawHandle, semantic: string): string | undefined {
    if (!this.hasDraw(handle)) {
      return "was removed";
    }
    const { mesh, points, billboard } = this.draws.drawBatches[handle.index]!;
    if (points || billboard) {
      return "is a point set or a billboard";
    }
    if (
      this.draws.recordsU32[
        handle.index * RECORD_WORDS + INSTANCE_COUNT_WORD
      ]! > 0
    ) {
      return "is instanced";
    }
    const components = this.scene.meshRanges.get(mesh.id)?.named?.get(semantic);
    return components !== undefined && components >= 3
      ? undefined
      : `has no ${semantic} attribute of 3 components`;
  }

  /**
   * @internal `parameter` is no longer used by anything: its float is free.
   * Its draws must have left it.
   */
  releasePlacementParameter(parameter: PlacementParameter): void {
    releasePlacementParameter(this, parameter);
  }

  /**
   * Draws `tileset` in this world, once more if it is drawn already: the same
   * loaded tiles, one selection and one cache, with this item's own placement,
   * tint, opacity and view mask. Its draws share the tiles' geometry and
   * transforms; after the first item each adds a draw record and a draw item
   * (about 550 bytes a draw). Every tile that loads gets them too. Stop drawing
   * it with `SceneItem.remove`.
   *
   * A tileset belongs to one world: the first it is added to, or the one it
   * was loaded for (`Engine.addTileset`). Throws for a tileset of another
   * world, a destroyed one, a globe's (its surface isn't an item), and what
   * the options refuse: an opacity outside 0 to 1, a tint that isn't three
   * finite numbers, a placement that isn't finite or, on a tileset with no
   * second position (a `CESIUM_dual_position` declaration), isn't 0. Throws a
   * `CapacityError` where a loaded tile's draws don't fit the world's tables,
   * leaving nothing behind.
   */
  add(tileset: Tileset3D, options?: SceneItemOptions): SceneItem;
  /**
   * Places content an open source gave (`Engine.open`) in this world: its
   * source then updates each tick with this world's views, and draws here.
   * Content belongs to the first world it is added to, and may have several
   * items there (`ContentItem`), each with every draw its source writes and
   * its own instance IDs (CS-957 A); feature IDs and edits are the
   * content's, the same in every item. An item's key (`ContentItem.key`) is
   * `options.id`, else the content ID while no item holds it, else the
   * content ID with an ordinal (`#2`), reported. Throws for a destroyed world, content
   * of another world, destroyed content, an `id` an item holds or another
   * open content's ID, and identity options `SceneItemOptions` refuses.
   * @experimental
   */
  add(content: SourceContent, options?: ContentItemOptions): ContentItem;
  add(
    content: Tileset3D | SourceContent,
    options: SceneItemOptions | ContentItemOptions = {},
  ): SceneItem | ContentItem {
    this.container.live("World.add");
    if (content instanceof SourceContent) {
      checkItemIdentity(options, "World.add");
      if (
        options.id !== undefined &&
        options.id !== content.id &&
        this.identities.holdsItemKey(options.id)
      ) {
        throw new Error(
          `World.add: an item or another open content has the key "${options.id}": each item's key is its own.`,
        );
      }
      // Without an id, the content ID by the ordinal rule: its own while no
      // item holds it (its reservation doesn't count), else an ordinal after.
      const identity = makeItemIdentity(this, options, content.id, content.id);
      // A failed add releases before the item is held.
      const held: { item?: ContentItem } = {};
      const placed = content.addItem(this, identity, options, () => {
        this.identities.releaseItemKey(identity.key);
        if (held.item !== undefined) {
          this.contentItems.delete(held.item);
        }
      });
      held.item = placed;
      this.contentItems.add(placed);
      return placed;
    }
    const item = content.addItem(this, options as SceneItemOptions);
    this.sceneItems.push(item);
    return item;
  }

  /**
   * Everything this world draws as an item (`add`), in the order added: a flat
   * list. Nothing here walks it per tick. `Tileset3D.items` lists one tileset's.
   */
  get items(): readonly SceneItem[] {
    return this.sceneItems;
  }
  private readonly sceneItems: SceneItem[] = [];

  /** @internal The item left its tileset. */
  itemRemoved(item: SceneItem): void {
    const at = this.sceneItems.indexOf(item);
    if (at >= 0) {
      this.sceneItems.splice(at, 1);
    }
  }

  /** @internal What gives `draw`'s IDs their item: its scene item's, if an item drew it. */
  itemIdentity(draw: DrawHandle): ItemIdentity | undefined {
    return this.itemOfDraw(draw)?.identity;
  }

  /** @internal The item that drew `draw`, if an item did. */
  itemOfDraw(draw: DrawHandle): SceneItem | undefined {
    for (const item of this.sceneItems) {
      const hit = item.tileset.itemOfDraw(draw);
      if (hit !== undefined) {
        return hit;
      }
    }
    return undefined;
  }

  /** Whether `handle` still names a live draw. */
  hasDraw(handle: DrawHandle): boolean {
    return (
      this.draws.drawBatches[handle.index] !== undefined &&
      this.draws.drawGeneration[handle.index] === handle.generation
    );
  }

  removeDraw(handle: DrawHandle): void {
    removeDraw(this, handle);
  }

  /**
   * @internal A tile's geometric error (m), the budget its draw's curvilinear map fit
   * shares when its anchor's route crosses a curvilinear map: `max(1 mm, error / 64)`.
   */
  setDrawGeometricError(handle: DrawHandle, error: number): void {
    this.curvilinearMaps.setGeometricError(handle, error);
  }

  /**
   * Where the route that places the draw's anchor is evaluated, when it
   * crosses a curvilinear map (docs/design/geometry-through-placement-review.md, `curvilinearAt`):
   *
   * - `"vertex"`, the default: at every vertex, so content stretches with
   *   the curvilinear map (a reprojection, an exaggeration). Fitted per draw to
   *   `max(1 mm, geometricError / 64)`, held hidden until the first fit;
   *   a terrain tile under a height-scale curvilinear map is exact instead.
   * - `"anchor"`: once, at the origin of `origin` (a transform the draw hangs
   *   under; by default the draw's own), in float64. The draw moves
   *   rigidly by the route there: its translation, and the rotation of the
   *   route's Jacobian (so a vehicle stays upright on a curved Earth), with
   *   no scale or shear, so it keeps its shape. Give a model's draws one
   *   `origin` (its root) and the whole model moves as one.
   *
   * Billboards and instanced draws are always anchored (an instanced draw's
   * origin is each instance's). The points of a `PointSource`, and the
   * instances of a `ModelPool` it feeds, are carried through the route by
   * the source's frame kernel, where it writes each position (a hidden
   * carrier draw of the source is fitted); a point set no source owns is
   * drawn at its anchor's place, affine. Costs nothing for a draw not
   * under a curvilinear anchor, which only remembers it. Changing it refits the
   * draw.
   */
  setCurvilinearAt(
    handle: DrawHandle,
    at: CurvilinearAt,
    origin?: TransformHandle,
  ): void {
    this.curvilinearMaps.setCurvilinearAt(handle, at, origin);
  }

  /** What the draw asked of `setCurvilinearAt`, and what it is drawn as (a billboard or an instanced draw is anchored). */
  drawCurvilinearAt(
    handle: DrawHandle,
  ): { choice: CurvilinearAt; effective: CurvilinearAt } | undefined {
    return this.curvilinearMaps.curvilinearAt(handle);
  }

  /**
   * Provisional. What the world's curvilinear maps have done, and how its curvilinear draws
   * stand: fits made and asked again, anchored draws placed, fits waiting,
   * and the draws under a curvilinear anchor by state (fitted, stale, pending,
   * exact). Counts are since the world was made; a read changes nothing.
   */
  curvilinearStats(): CurvilinearStats {
    return this.curvilinearMaps.stats();
  }

  /**
   * @internal A terrain tile's draw carries `h·n̂` per vertex made on the
   * ellipsoid `info.radii` (`HEIGHT_NORMAL_ATTRIBUTE`): under a height-scale
   * curvilinear map on that ellipsoid its route term is exact, with no fit.
   */
  setDrawHeightNormal(handle: DrawHandle, info: HeightNormalInfo): void {
    this.curvilinearMaps.setHeightNormal(handle, info);
  }

  /**
   * @internal The draw's instances are written by the GPU (a `ModelPool`'s),
   * so a curvilinear map can't move them on the CPU: their source's frame kernel
   * carries the points they stand at through the route instead, and the
   * draw itself is not placed.
   */
  markGpuInstances(handle: DrawHandle): void {
    this.curvilinearMaps.markGpuInstances(handle);
  }

  /**
   * @internal The map from an anchor's coordinates to where its content is
   * drawn, when the anchor's route to the view's root crosses a curvilinear map:
   * selection runs on drawn volumes (streaming/tileCurvilinearMap.ts). Undefined for
   * an anchor placed rigidly. With a `viewId`, the map of that view's own
   * route (views of one anchor may reach it by routes of different shape).
   */
  tileCurvilinearMap(
    anchor: AnchorHandle,
    viewId?: number,
  ): TileCurvilinearMap | undefined {
    return this.curvilinearMaps.tileCurvilinearMap(anchor.slot, viewId);
  }

  readonly #occluders = new Map<number, Set<Occluder>>();

  /** @internal Registers what can prove content under `anchor` hidden (`Occluder`); returns the way to take it away. */
  addOccluder(anchor: AnchorHandle, occluder: Occluder): () => void {
    this.container.live("World.addOccluder");
    let set = this.#occluders.get(anchor.slot);
    if (!set) {
      set = new Set();
      this.#occluders.set(anchor.slot, set);
    }
    set.add(occluder);
    return () => {
      set.delete(occluder);
    };
  }

  /** @internal The occluders registered under `anchor`, none when there are none. */
  occluders(anchor: AnchorHandle): readonly Occluder[] {
    const set = this.#occluders.get(anchor.slot);
    return set && set.size > 0 ? [...set] : NO_OCCLUDERS;
  }

  /**
   * @internal The draw that shows `draw`'s content in the views whose route
   * to its anchor is `route` (a view's `anchorRoute`): the draw itself, or its
   * twin when views reach the anchor by routes of different shape.
   */
  drawForRoute(draw: DrawHandle, route: Route | undefined): DrawHandle {
    return this.curvilinearMaps.variants.drawFor(draw, route);
  }

  /**
   * Changes one instance of an instanced draw: its matrix (relative to the
   * draw's transform), visibility or tint.
   */
  setInstance(
    handle: DrawHandle,
    instance: number,
    change: {
      matrix?: ArrayLike<number>;
      visible?: boolean;
      tint?: ArrayLike<number>;
    },
  ): void {
    setInstance(this, handle, instance, change);
    if (change.matrix) {
      this.curvilinearMaps.instanceChanged(handle, instance);
    }
  }

  /**
   * Overwrites instances' streams from `firstInstance` on: `data` is
   * whole instances (`stride` words each), uploaded in one copy (a feed
   * update of many tracks). The data is copied; the array may be reused.
   */
  setInstanceStreams(
    handle: DrawHandle,
    firstInstance: number,
    data: Float32Array | Uint32Array,
  ): void {
    setInstanceStreams(this, handle, firstInstance, data);
  }

  // ------------------------------------------------------------ transforms

  /**
   * Adds a placement: `matrix` (column-major float64) relative to `parent`,
   * or in the table's root (render space) without one. Under an anchor
   * (`addAnchor`, `bodyAnchor`) it is in the anchor's coordinates: under
   * the Earth's, Earth-fixed. Draws, other transforms and instanced draws'
   * instances hang off it; moving it moves them all.
   */
  addTransform(
    matrix: ArrayLike<number>,
    parent?: TransformHandle,
  ): TransformHandle {
    this.container.live("World.addTransform");
    return addTransform(this, matrix, parent);
  }

  /** Replaces a transform's matrix (relative to its parent). */
  setTransform(handle: TransformHandle, matrix: ArrayLike<number>): void {
    setTransform(this, handle, matrix);
  }

  /** Hides or shows a transform and everything below it. */
  setTransformVisible(handle: TransformHandle, visible: boolean): void {
    setTransformVisible(this, handle, visible);
  }

  /** A transform's matrix relative to its parent. */
  localMatrix(
    handle: TransformHandle,
    out = new Float64Array(16),
  ): Float64Array {
    return localMatrix(this, handle, out);
  }

  /**
   * A transform's matrix (float64) composed with its parents, relative to
   * its anchor (`anchorOf`), or to the table root under no anchor: under
   * the Earth's anchor, Earth-fixed. With every anchor placed at the
   * identity, render space too.
   */
  worldMatrix(
    handle: TransformHandle,
    out = new Float64Array(16),
  ): Float64Array {
    return worldMatrix(this, handle, out);
  }

  /**
   * A draw's matrix (float64) relative to its anchor, or to the table root
   * under no anchor: its transform's `worldMatrix`, shared or its own.
   * Undefined once the draw is removed.
   */
  drawMatrix<T extends Float64Array = Float64Array<ArrayBuffer>>(
    handle: DrawHandle,
    out: T = new Float64Array(16) as T,
  ): T | undefined {
    return drawMatrix(this, handle, out);
  }

  /**
   * @internal Provisional. Where a patch draw's faces are exact, for picks:
   * the b-rep they draw (`PatchPickSource`), which gives a pick's (face, u,
   * v) its own point. `addBrep` sets it for the patch draws it makes; it goes
   * with the draw. Undefined clears it.
   */
  setPickSource(handle: DrawHandle, source: PatchPickSource | undefined): void {
    if (!this.hasDraw(handle)) {
      return;
    }
    if (source) {
      this.scene.pickSources.set(handle.index, source);
    } else {
      this.scene.pickSources.delete(handle.index);
    }
  }

  /** @internal `setPickSource`'s. */
  pickSource(handle: DrawHandle): PatchPickSource | undefined {
    return this.hasDraw(handle)
      ? this.scene.pickSources.get(handle.index)
      : undefined;
  }

  /**
   * Removes a transform and its descendants. Draws placed by them must be
   * removed first. An anchor goes through `removeAnchor`.
   */
  removeTransform(handle: TransformHandle): void {
    removeTransform(this, handle);
  }

  /** Whether `handle` still names a live transform. */
  transformAlive(handle: TransformHandle): boolean {
    return transformAlive(this, handle);
  }

  // --------------------------------------------------------------- anchors

  /**
   * Adds an anchor: a top-level transform whose matrix is the identity,
   * forever, and whose placement in render space each view sets
   * (`View.setAnchorPlacement`). Content hangs under it (`addTransform`'s
   * parent, `DrawOptions.parent`). With `body`, it is that body's anchor
   * (`bodyAnchor`). `name` is a label for messages and tools, and it need
   * not be unique: two anchors may share one, nothing looks an anchor up by
   * name, and each call makes its own anchor. Keep the returned handle, which
   * is what names the anchor to everything else (`removeAnchor`,
   * `TilesetOptions.anchor`, `View.setAnchorPlacement`). With `body`, a second
   * anchor for the same body throws; `bodyAnchor` returns the one it has. A
   * world holds `MAX_ANCHORS` - 1 (31); one more throws
   * `CapacityError("anchor table")`.
   */
  addAnchor(name: string, options: { body?: Body } = {}): AnchorHandle {
    this.container.live("World.addAnchor");
    return addAnchor(this, name, options);
  }

  /**
   * The body's anchor, made on first ask and named after the body: one per
   * body, by its name and NAIF id (plan 5a's call 19).
   */
  bodyAnchor(body: Body): AnchorHandle {
    return bodyAnchor(this, body);
  }

  /**
   * @internal The anchor of the body with this key (`bodyKey`) if the
   * world has made it (`View.bodyAnchor`).
   */
  findBodyAnchor(key: string): AnchorHandle | undefined {
    return findBodyAnchor(this, key);
  }

  /**
   * @internal Counts `removeAnchor` calls that removed one, so a view can
   * forget the placements it held for removed anchors.
   */
  get anchorRemovals(): number {
    return this.scene.anchorRemovals_;
  }

  /** The world's anchors, by slot. */
  get anchors(): readonly AnchorHandle[] {
    return (this.scene.anchorList ??= Object.freeze(
      this.scene.anchorSlots.filter((a): a is AnchorHandle => a !== undefined),
    ));
  }

  /** The anchor a transform hangs under (itself for an anchor), or undefined under none. */
  anchorOf(handle: TransformHandle): AnchorHandle | undefined {
    return anchorOf(this, handle);
  }

  /** The anchor a draw hangs under, or undefined under none (or once removed). */
  drawAnchor(handle: DrawHandle): AnchorHandle | undefined {
    return drawAnchor(this, handle);
  }

  /**
   * Sets an anchor's place in the table root (column-major float64, rigid):
   * where the core's own frame resolver (`tableResolver`) finds it. Views
   * place anchors in render space themselves (`View.setAnchorPlacement`,
   * or the camera layer for a view with a rig); this moves no content by
   * itself. Default: the identity.
   */
  placeAnchor(anchor: AnchorHandle, matrix: ArrayLike<number>): void {
    placeAnchor(this, anchor, matrix);
  }

  /** An anchor's place in the table root (`placeAnchor`), float64. */
  anchorMatrix(anchor: AnchorHandle, out = new Float64Array(16)): Float64Array {
    return anchorMatrix(this, anchor, out);
  }

  /**
   * Removes an anchor, freeing its slot. Throws, naming it, while any
   * transform hangs under it; draws hang under transforms (a draw can't sit
   * on an anchor itself), so none can be left on it. Views forget their
   * placements of it (`View.anchorRevision` counts that).
   */
  removeAnchor(anchor: AnchorHandle): void {
    removeAnchor(this, anchor);
  }

  /**
   * A transform node as a reference frame a rig can name, carrying its
   * world and handle: the same key for the same node, under the name it
   * was first given. A reference frame is rigid: a node whose matrix
   * (or a parent's) scales or shears can't be a rig's reference frame;
   * the camera layer refuses its place, reporting it, and keeps the
   * view's last good placement and pose.
   */
  frameOf(handle: TransformHandle, name: string): TransformFrameKey {
    return frameOf(this, handle, name);
  }

  // ---------------------------------------------------------------- lights

  /**
   * Adds a point or spot light (`LightOptions`) at a transform: moving or
   * hiding the transform moves or hides it; removing it removes the light.
   */
  addLight(options: LightOptions): LightHandle {
    this.container.live("World.addLight");
    if (!this.transformAlive(options.transform)) {
      throw new Error("addLight: the transform was removed.");
    }
    const index = this.freeLights.pop() ?? this.lights.length;
    const generation = this.lightGenerations[index] ?? 0;
    this.lightGenerations[index] = generation;
    this.lights[index] = { ...options };
    this.lightsChanged();
    return { index, generation };
  }

  /** Changes a light; its transform stays (move that instead). */
  setLight(
    handle: LightHandle,
    changes: Partial<Omit<LightOptions, "transform">>,
  ): void {
    if (this.lightAlive(handle)) {
      Object.assign(this.lights[handle.index]!, changes);
      this.lightsChanged();
    }
  }

  removeLight(handle: LightHandle): void {
    if (!this.lightAlive(handle)) {
      return;
    }
    this.lights[handle.index] = undefined;
    this.lightGenerations[handle.index] = handle.generation + 1;
    this.freeLights.push(handle.index);
    this.lightsChanged();
  }

  /** Whether `handle` still names a light. */
  lightAlive(handle: LightHandle): boolean {
    return (
      this.lights[handle.index] !== undefined &&
      this.lightGenerations[handle.index] === handle.generation
    );
  }

  /** How many lights the world holds. */
  get lightCount(): number {
    return this.lights.length - this.freeLights.length;
  }

  /**
   * @internal Each shown light with its transform's matrix relative to its
   * anchor and the anchor's slot (0: none; lights.ts `packViewLights`);
   * lights whose transform was removed go.
   */
  forEachLight(
    visit: (light: LightOptions, matrix: Float64Array, anchor: number) => void,
  ): void {
    if (this.lightCount === 0) {
      return;
    }
    resolveTransforms(this);
    for (let i = 0; i < this.lights.length; i++) {
      const light = this.lights[i];
      if (!light) {
        continue;
      }
      const t = light.transform;
      if (!this.transformAlive(t)) {
        this.removeLight({ index: i, generation: this.lightGenerations[i]! });
        continue;
      }
      if (this.scene.transformHiddenWorld[t.index] === 0) {
        visit(
          light,
          this.scene.transformWorld.subarray(t.index * 16, t.index * 16 + 16),
          this.scene.transformAnchor[t.index]!,
        );
      }
    }
  }

  private lightsChanged(): void {
    this.version++;
    this.changedViews = ALL_VIEWS;
  }

  /** @internal Largest axis scale of a composed transform. */
  transformsF32Scale(index: number): number {
    return this.draws.transforms.f32[index * TRANSFORM_WORDS + 3]!;
  }

  /**
   * Sets which views draw a record (bit per view, see `Engine.viewBit`):
   * per-view tile selection over one shared draw table.
   */
  /** Binds the globe imagery array (`GlobeImagery`) for this world's draws. */
  /**
   * The imagery array the globe's tiles sample (`SlicePool`), or none: the
   * placeholder again, before the array is destroyed. A bind group that
   * still names a destroyed texture fails every submit it's in (the whole
   * frame draws nothing).
   */
  setImageryArray(view: GPUTextureView | undefined): void {
    this.mirror.setImageryArray(view);
  }

  /**
   * Points a globe tile's record at its night lights (`packImagery`, 0:
   * none): light the surface emits (cities), in cd/m², added to what it
   * reflects.
   */
  setLights(handle: DrawHandle, packed: number): void {
    if (!this.hasDraw(handle)) {
      return;
    }
    if (this.draws.drawConstants.setLights(handle.index, packed)) {
      this.markDirty(handle.index);
    }
  }

  /**
   * Points a globe tile's record at its imagery (`packImagery`, 0: none).
   * Imagery replaces the material's color, lit like any surface, or with
   * `unlit` shown as is (display-referred, as 1.x's globe without scene
   * lighting).
   */
  setImagery(handle: DrawHandle, packed: number, unlit = false): void {
    if (!this.hasDraw(handle)) {
      return;
    }
    if (this.draws.drawConstants.setImagery(handle.index, packed, unlit)) {
      this.markDirty(handle.index);
    }
  }

  /**
   * Cross-fades a globe tile draw's imagery from `from` (`packImagery`) to
   * what `setImagery` set, from `seconds` on the views' clock (`View.time`);
   * 0 ends it.
   */
  setImageryFade(handle: DrawHandle, from: number, seconds: number): void {
    if (
      this.hasDraw(handle) &&
      this.draws.drawConstants.setImageryFade(handle.index, from, seconds)
    ) {
      this.markDirty(handle.index);
    }
  }

  setViewMask(handle: DrawHandle, mask: number): void {
    if (!this.hasDraw(handle)) {
      return;
    }
    // Under an anchor whose views reach it by routes of different shape the
    // draw shows in its own group's views only (scene/world/variants.ts).
    mask = this.curvilinearMaps.variants.viewMask(handle, mask);
    const old =
      this.draws.recordsU32[handle.index * RECORD_WORDS + VIEW_MASK_WORD]!;
    if (old !== mask >>> 0) {
      this.scene.contentRevision_++;
      this.changedViews |= old; // the views it left
      this.draws.drawConstants.setViewMask(handle.index, mask);
      this.markDirty(handle.index);
      if ((old === 0) !== (mask === 0)) {
        // Its batch joins or leaves the bundles: they're recorded again
        // (the batch table and item list stay as they are).
        const batch = this.draws.drawBatches[handle.index]!;
        batch.shown += mask === 0 ? -1 : 1;
        if (batch.shown === (mask === 0 ? 0 : 1)) {
          this.draws.batchesShownChanged = true;
        }
      }
    }
  }

  /**
   * @internal Clears view bit `bit` from every mask the world holds: its
   * items' (`SceneItem.viewMask`, `ContentItem.viewMask`) and its draws'
   * view and caster masks. The engine calls it before it gives a removed
   * view's number to another view (CS-1049, rule 2), so nothing the old
   * view was shown shows in the new one.
   *
   * A mask names views one by one only when all its bits are numbers
   * handed out so far (`handedOut`, every number up to the highest ever
   * given). A mask with a bit past them was built as a complement ("every
   * view", the default, or "all but the inset's") and stays whole: the new
   * view is one of the "every" it meant. Limits: a mask naming a live view
   * and a not-yet-handed-out one is never cleared, and once 32 views have
   * been handed out a complement mask loses its "every view" meaning.
   *
   * The draws of an anchor with per-view variants keep the masks the
   * application set in `WorldVariants` (their records hold them narrowed to
   * a group's views): it clears them there, and their twins follow.
   */
  clearViewBit(bit: number, handedOut: number): void {
    const keep = ~bit >>> 0;
    const beyond = ~handedOut >>> 0;
    const named = (mask: number) =>
      (mask & bit) !== 0 && (mask & beyond) === 0 && mask >>> 0 !== EVERY_VIEW;
    const variants = this.curvilinearMaps.variants;
    variants.clearViewBit(bit, named);
    for (const item of this.sceneItems) {
      if (named(item.viewMask)) {
        item.viewMask = item.viewMask & keep;
      }
    }
    for (const item of this.contentItems) {
      if (named(item.viewMask)) {
        item.viewMask = item.viewMask & keep;
      }
    }
    const words = this.draws.recordsU32;
    for (let index = 0; index < this.draws.drawCount; index++) {
      // Unused, or a variant's source or twin (cleared above).
      if (
        this.draws.drawBatches[index] === undefined ||
        variants.holds(index)
      ) {
        continue;
      }
      const at = index * RECORD_WORDS;
      const view = words[at + VIEW_MASK_WORD]!;
      const caster = words[at + CASTER_MASK_WORD]!;
      if (!named(view) && !named(caster)) {
        continue;
      }
      const handle = {
        index,
        generation: this.draws.drawGeneration[index]!,
      } as DrawHandle;
      if (named(view)) {
        this.setViewMask(handle, view & keep);
      }
      if (named(caster)) {
        this.setCasterMask(handle, caster & keep);
      }
    }
  }

  /** @internal The content items placed in this world (`add`), for `clearViewBit`. */
  readonly contentItems = new Set<{ viewMask: number }>();

  /**
   * The views whose shadow cascades draw this record though the view itself
   * doesn't (a tile off screen whose shadow may be in view). Only their
   * cascades see it: not the view's own passes, picks, ray casts or depth
   * ranges, which read the view mask.
   */
  setCasterMask(handle: DrawHandle, mask: number): void {
    if (!this.hasDraw(handle)) {
      return;
    }
    mask = this.curvilinearMaps.variants.casterMask(handle, mask);
    const old =
      this.draws.recordsU32[handle.index * RECORD_WORDS + CASTER_MASK_WORD]!;
    if (this.draws.drawConstants.setCasterMask(handle.index, mask)) {
      this.changedViews |= old | (mask >>> 0);
      this.markDirty(handle.index);
      if ((old === 0) !== (mask === 0)) {
        const batch = this.draws.drawBatches[handle.index]!;
        batch.casters += mask === 0 ? -1 : 1;
        // Its first caster, or its last, with no view drawing it: it joins
        // the shadow bundle alone, or leaves it, and that is recorded again.
        if (batch.shown === 0 && batch.casters === (mask === 0 ? 0 : 1)) {
          this.raster.casters = undefined;
          this.raster.clippedBundles.delete("shadow");
        }
      }
    }
  }

  /**
   * Uploads up to `CLIP_BOXES` clip boxes for a mixed-LOD placeholder, or
   * returns undefined when there are too many or no block is free.
   */
  allocateClip(boxes: readonly ClipBox[]): ClipHandle | undefined {
    return allocateClip(this, boxes);
  }

  freeClip(clip: ClipHandle): void {
    freeClip(this, clip);
  }

  /**
   * Makes a record a mixed-LOD placeholder in the views of `mask`: there it
   * draws only inside `clip` (the volumes of its missing finer descendants),
   * at its true depth. No clip restores normal drawing.
   */
  setPlaceholder(handle: DrawHandle, mask: number, clip?: ClipHandle): void {
    setPlaceholder(this, handle, mask, clip);
  }

  /**
   * @internal Uploads a terrain region (globe/terrainClip.ts
   * `packClipShape`: vec4 rows) into a run of whole clip blocks and points
   * its directory row (block 0) at it; returns its slot, the record mask's
   * bit (`setTerrainClip`). `opacity` 0 (the default): no terrain drawn
   * inside; between 0 and 1 the terrain inside is drawn at that opacity
   * (`Globe.terrain.addRegion`); 1 changes nothing. No rows: the slot
   * holds everywhere a record's mask names it (`addRegion("everywhere")`),
   * and takes no blocks. `ground` (default: unless `opacity` is 0) is what
   * height captures draw. Throws a `TerrainRegionError` when all
   * `MAX_TERRAIN_CLIPS` slots are taken, or the region doesn't fit the
   * blocks set aside for regions (`WorldOptions.maxClipBlocks`).
   */
  addTerrainClipRegion(
    rows: Float32Array,
    opacity = 0,
    ground = opacity > 0,
  ): number {
    this.container.live("World.addTerrainClipRegion");
    return addTerrainClipRegion(this, rows, opacity, ground);
  }

  /** @internal Frees a terrain clip region's slot and blocks. */
  removeTerrainClipRegion(slot: number): void {
    removeTerrainClipRegion(this, slot);
  }

  /**
   * @internal Changes a terrain region's opacity (`addTerrainClipRegion`),
   * 0 to 1, in place: one directory row, nothing re-uploaded.
   */
  setTerrainClipOpacity(slot: number, opacity: number): void {
    setTerrainClipOpacity(this, slot, opacity);
  }

  /**
   * @internal Changes whether a terrain region's terrain is ground
   * (`addTerrainClipRegion`): height captures leave out what isn't. One
   * directory row; the captures are redone, and the views redrawn.
   */
  setTerrainClipGround(slot: number, ground: boolean): void {
    setTerrainClipGround(this, slot, ground);
  }

  /**
   * @internal Which terrain clip regions (a bit per slot) a globe tile's
   * record tests per fragment: inside any of them it draws nothing.
   */
  setTerrainClip(handle: DrawHandle, mask: number): void {
    setTerrainClip(this, handle, mask);
  }

  /**
   * @internal Whether the draw is ground: what the height pass samples and
   * clamping stands on (`RecordFlags.notGround` when it isn't).
   */
  setGround(handle: DrawHandle, ground: boolean): void {
    if (!this.hasDraw(handle)) {
      return;
    }
    const flags =
      this.draws.recordsU32[handle.index * RECORD_WORDS + FLAGS_WORD]!;
    const next = ground
      ? flags & ~RecordFlags.notGround
      : flags | RecordFlags.notGround;
    if (this.draws.drawConstants.setFlags(handle.index, next)) {
      this.draws.uploadsPending = true;
    }
  }

  /**
   * Whether no clip touches the draw (`DrawOptions.clipExempt`): cut, ghosted
   * or reported.
   */
  setClipExempt(handle: DrawHandle, exempt: boolean): void {
    if (!this.hasDraw(handle)) {
      return;
    }
    const flags =
      this.draws.recordsU32[handle.index * RECORD_WORDS + FLAGS_WORD]!;
    const next = exempt
      ? flags | RecordFlags.clipExempt
      : flags & ~RecordFlags.clipExempt;
    if (this.draws.drawConstants.setFlags(handle.index, next)) {
      this.draws.uploadsPending = true;
    }
  }

  /**
   * @internal Whether the draw takes the vertex stage's exact path for
   * watertight terrain seams (`RecordFlags.seamExact`, CS-1734): its
   * transform must be a translation by whole meters and its vertices on
   * their seam grid (globe/terrainSeams.ts).
   */
  setDrawSeamExact(handle: DrawHandle, exact: boolean): void {
    if (!this.hasDraw(handle)) {
      return;
    }
    const flags =
      this.draws.recordsU32[handle.index * RECORD_WORDS + FLAGS_WORD]!;
    const next = exact
      ? flags | RecordFlags.seamExact
      : flags & ~RecordFlags.seamExact;
    if (this.draws.drawConstants.setFlags(handle.index, next)) {
      this.markDirty(handle.index);
    }
  }

  /**
   * Whether the draw is a closed solid that the section caps of a view
   * (`View.clipCaps`) count (`DrawOptions.solid`).
   */
  setSolid(handle: DrawHandle, solid: boolean): void {
    if (!this.hasDraw(handle)) {
      return;
    }
    const flags =
      this.draws.recordsU32[handle.index * RECORD_WORDS + FLAGS_WORD]!;
    const next = solid ? flags | RecordFlags.solid : flags & ~RecordFlags.solid;
    if (this.draws.drawConstants.setFlags(handle.index, next)) {
      this.draws.uploadsPending = true;
    }
  }

  /** Whether ray casts with `collisionOnly` may hit the draw. */
  setCollision(handle: DrawHandle, collision: boolean): void {
    if (!this.hasDraw(handle)) {
      return;
    }
    const flags =
      this.draws.recordsU32[handle.index * RECORD_WORDS + FLAGS_WORD]!;
    const next = collision
      ? flags | RecordFlags.collision
      : flags & ~RecordFlags.collision;
    if (this.draws.drawConstants.setFlags(handle.index, next)) {
      this.draws.uploadsPending = true;
    }
  }

  /**
   * Casts rays (float64 origins, unit directions, in the coordinates of
   * `options.anchor`, by default the table's root) against the triangles of
   * the draws under that anchor they may hit, and resolves each ray's
   * nearest hit distance in meters, or undefined. Brute force on the GPU
   * over the draws whose bounds a ray crosses (`raycast.slang`); one
   * readback. With `options.clips`, a hit the clips remove is passed over:
   * the ray is cast again from behind it, so the nearest kept hit comes back.
   *
   * A draw's per-vertex placement (`setPlacement`) isn't applied: its
   * triangles are tested where its vertex buffers have them, unplaced
   * (only its bounds grow), and so is terrain line of sight through the
   * query interface. Picks read the drawn depth and agree with it.
   *
   * Its kernels compile after `Engine.create` (CS-1720): a cast before they
   * are made waits for them (they start compiling then). If the world is
   * destroyed meanwhile, it rejects with an `AbortError`
   * (`DOMException`), as every wait a destroy ends does; it rejects
   * otherwise if the kernels' compile fails or is lost with the world. A
   * cast after one of them failed, or after the device was lost, rejects,
   * naming the failure, which the engine's errors have (kind "pipeline"),
   * or the loss.
   */
  async castRays(
    rays: readonly CastRay[],
    options: CastOptions = {},
  ): Promise<Array<number | undefined>> {
    this.raysCast += rays.length;
    return castRays(this, rays, options);
  }

  /**
   * A parameter (plan 5a's call 42): one float in this world's placements
   * buffer, which every placement naming it reads, so a morph writes 4 bytes
   * a tick however many draws it moves. Setting its `value` to a non-finite
   * number throws a `RangeError` (as `value` here does) and keeps the old
   * value.
   *
   * `options.range` `[min, max]` declares the values it will take (`value`
   * must be in it, and `min` not above `max`). The bounds of every draw
   * whose placement reads it are then made once, for the whole range (a
   * weight is at most two affine factors of parameters: its extreme over
   * their ranges), so a change within it writes the one float and walks no
   * draw. A value outside the range throws a `RangeError` and keeps the old
   * one: declare the range you drag over. Without a range a change
   * recomputes its draws' bounds at the value it has (the sphere's center
   * moves by the displacement there, and its radius grows by the residual:
   * `drawnSphere`), as it always did.
   */
  createPlacementParameter(
    value: number,
    options?: { readonly range?: readonly [number, number] },
  ): PlacementParameter {
    this.container.live("World.createPlacementParameter");
    return createPlacementParameter(this, value, options);
  }

  /**
   * Sets the draw's placement (spec section 7.6): a dual position, a
   * fitted operation or a blend, evaluated per vertex before its custom
   * vertex stage (shaders/placement.slang); `undefined` or `{ kind:
   * "affine" }` leaves the transform alone. The draw's bounding radius
   * grows by the placement's largest displacement (`maxDisplacement`).
   * The placement is copied into the placements buffer: set it again after
   * changing its numbers (its parameters are read live). Vertex buffers
   * are never written.
   *
   * Rays don't see it: `castRays`, and terrain line of sight through the
   * query interface, test the draw's triangles unplaced. Picks read the
   * drawn depth, so they agree with it.
   *
   * Refuses (nothing changed) a non-finite number, or one past float32's
   * range where the GPU reads it, naming its field (plan 5a's Review Focus
   * 4); a parameter of another world; a dual position
   * whose semantic isn't one of the draw's mesh's attributes of 3
   * components; a billboard or point draw, whose positions are
   * offsets on screen; and an instanced draw, whose instances' matrices come
   * after the mesh's vertices.
   */
  setPlacement(handle: DrawHandle, placement: Placement | undefined): void {
    if (this.curvilinearMaps.setUser(handle, placement)) {
      return; // drawn curvilinear by its route: kept, with the route's term
    }
    setPlacement(this, handle, placement);
  }

  /** The draw's per-vertex placement (`setPlacement`), if any. */
  drawPlacement(handle: DrawHandle): Placement | undefined {
    return this.curvilinearMaps.has(handle)
      ? this.curvilinearMaps.userPlacement(handle)
      : drawPlacement(this, handle);
  }

  /** Changes a draw's tint (linear RGBA, multiplied with its material). */
  setColor(handle: DrawHandle, color: ArrayLike<number>): void {
    if (!this.hasDraw(handle)) {
      return;
    }
    this.draws.drawConstants.setColor(handle.index, color);
    this.markDirty(handle.index);
  }

  /**
   * A draw's debug-view data (`packTileDebug`), read by the shader when a
   * view's `debug` is on; a draw changed from what it has marks the world
   * dirty.
   */
  setDrawDebug(handle: DrawHandle, word: number): void {
    if (
      this.hasDraw(handle) &&
      this.draws.drawConstants.setDebug(handle.index, word)
    ) {
      this.markDirty(handle.index);
    }
  }

  /**
   * A draw's LOD transition start, in seconds on the views' clock
   * (`View.time`), signed: positive, coming in; negative, going out; 0:
   * none. A draw changed from what it has marks the world dirty.
   */
  setDrawTransition(handle: DrawHandle, seconds: number): void {
    if (
      this.hasDraw(handle) &&
      this.draws.drawConstants.setTransition(handle.index, seconds)
    ) {
      this.markDirty(handle.index);
    }
  }

  /**
   * The views' clock moved forward by `seconds` (`TransitionClock.rebase`):
   * every record's transition and imagery fade start moves back by the same,
   * so the shaders keep working with small times.
   */
  rebaseClock(seconds: number): void {
    for (const row of this.draws.drawConstants.rebaseClock(seconds)) {
      this.markDirty(row);
    }
  }

  /**
   * @internal A watertight globe tile draw's skirts taken away by edge
   * (`off`, a bit per edge: west, south, east, north from the low bit), and
   * the depth they hang, meters (`RecordFlags.skirtsOff`,
   * streaming/tileSeams.ts). A draw changed from what it has marks the
   * world dirty.
   */
  setDrawSkirts(handle: DrawHandle, off: number, depth: number): void {
    if (
      this.hasDraw(handle) &&
      this.draws.drawConstants.setSkirts(handle.index, off, depth)
    ) {
      this.markDirty(handle.index);
    }
  }

  /**
   * @internal A draw that follows another's imagery (and its cross-fade),
   * views, cascades, terrain regions (`setTerrainClip`) and material (a
   * region's blended twin, `materialWithFlags`): copies what changed from
   * `leader`'s record to `follower`'s. With `masks` (the watertight seams'
   * stitches, streaming/tileSeams.ts), the follower takes those views and
   * cascades instead of the leader's.
   */
  followDraw(
    follower: DrawHandle,
    leader: DrawHandle,
    masks?: { view: number; caster: number },
  ): void {
    if (!this.hasDraw(follower) || !this.hasDraw(leader)) {
      return;
    }
    const u32 = this.draws.recordsU32;
    const from = leader.index * RECORD_WORDS;
    const to = follower.index * RECORD_WORDS;
    const view = masks ? masks.view >>> 0 : u32[from + VIEW_MASK_WORD]!;
    const caster = masks ? masks.caster >>> 0 : u32[from + CASTER_MASK_WORD]!;
    if (u32[to + VIEW_MASK_WORD] !== view) {
      this.setViewMask(follower, view);
    }
    if (u32[to + CASTER_MASK_WORD] !== caster) {
      this.setCasterMask(follower, caster);
    }
    const unlit = (u32[from + FLAGS_WORD]! & RecordFlags.unlit) !== 0;
    if (
      u32[to + IMAGERY_SLICE_WORD] !== u32[from + IMAGERY_SLICE_WORD] ||
      ((u32[to + FLAGS_WORD]! & RecordFlags.unlit) !== 0) !== unlit
    ) {
      this.setImagery(follower, u32[from + IMAGERY_SLICE_WORD]!, unlit);
    }
    const f32 = this.draws.recordsF32;
    this.setImageryFade(
      follower,
      u32[from + IMAGERY_FROM_WORD]!,
      f32[from + IMAGERY_FADE_WORD]!,
    );
    this.setTerrainClip(follower, u32[from + TERRAIN_CLIP_WORD]!);
    const material = this.draws.drawBatches[leader.index]!.material;
    if (this.draws.drawBatches[follower.index]!.material !== material) {
      this.setDrawMaterial(follower, material);
    }
  }

  setVisible(handle: DrawHandle, visible: boolean): void {
    if (!this.hasDraw(handle)) {
      return;
    }
    if (this.curvilinearMaps.setVisible(handle, visible)) {
      return; // held hidden until its route's fit lands: remembered
    }
    const flags =
      this.draws.recordsU32[handle.index * RECORD_WORDS + FLAGS_WORD]!;
    this.draws.drawConstants.setFlags(
      handle.index,
      visible ? flags & ~RecordFlags.hidden : flags | RecordFlags.hidden,
    );
    this.markDirty(handle.index);
  }

  /**
   * @internal What a 32-bit word the pick pass or a ray cast wrote names:
   * (draw slot, local feature), from the first-ID ranges, the word's only
   * reader (`scene/world/firstIds.ts`). Undefined for 0 or a word no range
   * holds.
   */
  slotOfWord(word: number): SlotFeature | undefined {
    return this.scene.firstIds.lookup(word);
  }

  /**
   * @internal The identity of one hit, draw slot `slot`'s local feature
   * `feature` (and `instance`), computed for that row alone and cached by
   * draw and row: its stable ID, key, labels, name, properties and item. A
   * draw removed while a read held its slot (`holdIds`) answers as it was,
   * with `live` false. Undefined for an empty slot.
   */
  identityAt(
    slot: number,
    feature: number,
    instance = 0,
  ): HitIdentity | undefined {
    const row = this.identities.row(slot, feature);
    if (!row) {
      return undefined;
    }
    const { name, properties } = this.identities.propertiesAt(slot, feature);
    const draw: DrawHandle = {
      index: slot,
      generation: row.draw.generation,
      name: row.live
        ? this.scene.names[slot]
        : (this.identities.heldName(slot) ?? undefined),
    };
    const item = row.live
      ? this.itemOfDraw(draw)
      : (this.identities.heldOwner(slot) as SceneItem | undefined);
    return {
      ...row,
      draw,
      instance,
      labels: this.identities.labelsAt(slot, feature),
      name,
      ...(properties && { properties }),
      ...(item && { item }),
    };
  }

  /**
   * @internal Begins a GPU read that carries draw IDs (a pick, a ray cast
   * that fills hit slots), as it is encoded: a draw removed before it ends
   * keeps its slot, first-ID range and identity for it. End it once its
   * slots are turned into identity, or it fails, in a `finally`.
   */
  holdIds(): IdRead {
    return this.scene.slotHold.begin();
  }

  /**
   * Composes changed transforms, uploads materials and returns the current
   * bundle; table changes upload in the first view's cull pass.
   */
  prepareFrame(): GPURenderBundle {
    return this.mirror.prepareFrame();
  }

  /**
   * The bundle drawing this world's shadow casters (depth only, after a
   * cull for the shadow map's cascade), current with `prepareFrame`'s.
   */
  shadowBundle(): GPURenderBundle {
    return this.mirror.shadowBundle();
  }

  /**
   * The bundle drawing this world's ground into a height capture (the
   * casters, without depth bias; Engine `addHeightCapture`).
   */
  heightBundle(): GPURenderBundle {
    return this.mirror.heightBundle();
  }

  /**
   * The bundle drawing this world into the depth and normal prepass (after
   * the view's cull), current with `prepareFrame`'s.
   */
  prepassBundle(): GPURenderBundle {
    return this.mirror.prepassBundle();
  }

  /**
   * The bundle drawing this world's depth into the opaque pass before it
   * shades (after the view's cull; no lines), current with
   * `prepareFrame`'s.
   */
  depthBundle(): GPURenderBundle {
    return this.mirror.depthBundle();
  }

  /**
   * @internal The bundle a pick variant draws (render/view/pickDomain.ts):
   * meshes non-indexed and patch draws, after the view's cull; undefined
   * before the world's first frame.
   */
  pickBundle(): GPURenderBundle | undefined {
    return this.mirror.pickBundle();
  }

  /**
   * @internal The bundle of `kind` with the clip test on, for a view that
   * has clips (`clippedBundle`); undefined before the world's first frame.
   */
  clippedBundle(kind: BundleKind): GPURenderBundle | undefined {
    return this.mirror.clippedBundle(kind);
  }

  /**
   * @internal The second phase's bundle of `kind` for a view with two-phase
   * occlusion culling (`retestBundle`); undefined before the world's first frame.
   */
  retestBundle(
    kind: "opaque" | "depth" | "prepass",
  ): GPURenderBundle | undefined {
    return this.mirror.retestBundle(kind);
  }

  /**
   * Adds a clip: shapes in a reference frame, combined, keeping their
   * inside or outside (`ClipSet`). It cuts nothing until a view uses it
   * (`View.clipMask`, the clip's `bit`). Each clip is tested where its
   * frame is, and moves with it. At most 32 per world.
   */
  addClip(set: ClipSet): WorldClip {
    this.container.live("World.addClip");
    const clip = this.clipSets.add(set);
    this.clipsChanged();
    return clip;
  }

  /** Replaces a clip's shapes, frame and rules; the views that use it redraw. */
  setClip(clip: WorldClip, set: ClipSet): void {
    this.clipSets.set(clip, set);
    this.clipsChanged();
  }

  /** Removes a clip; views that used it no longer cut with it. A removed clip's bit goes to the next clip added: clear it in the views' masks first if they should not take it. */
  removeClip(clip: WorldClip): void {
    this.clipSets.remove(clip);
    this.clipsChanged();
  }

  /** The clip's set as it was added (frozen), or undefined once removed. */
  clipOf(clip: WorldClip): ClipSet | undefined {
    return this.clipSets.get(clip);
  }

  /** Counts changes to the world's clips: added, set and removed. */
  get clipsRevision(): number {
    return this.clipSets.revision;
  }

  private clipsChanged(): void {
    this.version++;
    this.changedViews = ALL_VIEWS;
  }

  /** Encodes this world's per-view culling: clear batch counts, cull, write args. */
  /**
   * One view's cull. `points`: also its point draws' (pointCull.slang),
   * for views that draw them (not shadow cascades or height captures),
   * `pixels` the view's (their splats' buffers). `viewGroup`: the view group
   * to cull against, the current view's unless given (the pick window's).
   */
  encodeCull(
    encoder: GPUCommandEncoder,
    timestampWrites?: GPUComputePassTimestampWrites,
    points = true,
    pixels = 0,
    diceWrites?: () => GPUComputePassTimestampWrites | undefined,
    occlusion?: GPUBindGroup,
    viewGroup?: GPUBindGroup,
  ): void {
    this.mirror.encodeCull(
      encoder,
      timestampWrites,
      points,
      pixels,
      diceWrites,
      occlusion,
      viewGroup,
    );
  }

  /**
   * @internal Where two-phase occlusion culling's second set of arguments,
   * slices, retest list and counters are (`DrawArguments.occlusionLayout`).
   */
  get occlusionLayout(): {
    argumentRows: number;
    itemRows: number;
    counterWord: number;
  } {
    return this.raster.drawArguments.occlusionLayout;
  }

  /** @internal Copies the occlusion cull's counters (`DrawArguments.copyCounters`). */
  copyOcclusionCounters(encoder: GPUCommandEncoder, target: GPUBuffer): void {
    this.raster.drawArguments.copyCounters(encoder, target);
  }

  /**
   * @internal The second phase of two-phase occlusion culling, after the
   * first phase's depth and pyramid (`encodeRetest`); `occlusion` is the
   * group the view's `encodeCull` took.
   */
  encodeRetest(
    encoder: GPUCommandEncoder,
    occlusion: GPUBindGroup,
    timestampWrites?: GPUComputePassTimestampWrites,
  ): void {
    this.mirror.encodeRetest(encoder, occlusion, timestampWrites);
  }

  /**
   * Runs `encode` once per frame in this world's first cull pass, after
   * table uploads and before culling: for kernels that write the tables
   * on the GPU (e.g. tracks' instance rows; their rows must not also be
   * changed on the CPU). It sets its own pipeline and bind groups. Returns
   * the remover.
   */
  addFrameCompute(encode: (pass: GPUComputePassEncoder) => void): () => void {
    this.container.live("World.addFrameCompute");
    this.raster.frameComputes.push(encode);
    return () => {
      const i = this.raster.frameComputes.indexOf(encode);
      if (i >= 0) {
        this.raster.frameComputes.splice(i, 1);
      }
    };
  }

  /** A draw's first row in the instance table (`instanceBuffer`). */
  instanceFirst(handle: DrawHandle): number {
    return this.draws.recordsU32[
      handle.index * RECORD_WORDS + INSTANCE_FIRST_WORD
    ]!;
  }

  /**
   * How the bundle issues draws. "indirect" (default) takes per-view culling
   * from the cull kernels; "direct" bakes CPU-side draw arguments into the
   * bundle and draws everything — a baseline for measuring indirect overhead.
   */
  get submission(): SubmissionMode {
    return this.raster._submission;
  }

  set submission(mode: SubmissionMode) {
    if (mode !== this.raster._submission) {
      this.raster._submission = mode;
      this.raster.bundle = undefined;
    }
  }

  /**
   * The nearest and farthest a blended surface may be from `eye` (the
   * bounding spheres of the draws the view of `viewBit` draws: shown and
   * in its view mask, as the cull's `drawable`), m; undefined without any,
   * and the view then runs no translucent passes. Unlike the cull it
   * doesn't test the frustum, empty draws (no indices) or a height
   * capture's ground-only rule: those can only run the passes for
   * nothing, never leave a drawn surface out.
   */
  translucentRange(
    eye: ArrayLike<number>,
    viewBit: number = ALL_VIEWS,
  ): { near: number; far: number } | undefined {
    return this.mirror.translucentRange(eye, viewBit);
  }

  /**
   * Encodes this world's blended surfaces into a translucent pass (after
   * the view's cull): the pass's pipeline (`keyOf`, one- or double-sided,
   * mesh or patch draw) from each batch's shader, and its group 3. Encoded directly, not
   * bundled: group 3 is per view.
   */
  encodeTranslucent(
    pass: GPURenderPassEncoder,
    keyOf: (doubleSided: boolean, patches: boolean) => SurfaceKey,
    group: GPUBindGroup,
    clipped = false,
    ghosts = false,
  ): void {
    this.mirror.encodeTranslucent(pass, keyOf, group, clipped, ghosts);
  }

  /** The vertex arena buffer holding `mesh` (its slab's, scene/Slabs.ts). */
  vertexBufferOf(mesh: MeshHandle): GPUBuffer {
    return this.slabs.get(mesh.slab).vertexBuffer;
  }

  /**
   * @internal The world's placements buffer (scene/placementTable.ts), for
   * kernels that evaluate a placement (vector/points.slang); replaced as it
   * grows (`tableGeneration`).
   */
  get placementBuffer(): GPUBuffer {
    return this.raster.placementTable.buffer;
  }

  /**
   * @internal A kernel's view of the draw's placement: its block's row in
   * the placements buffer (`NO_PLACEMENT`, 0xffffffff, for none), and
   * whether the draw is under a curvilinear anchor whose first fit hasn't
   * landed (`held`: whatever the kernel writes should be hidden until it
   * does). The draw's placement is the route's when its anchor is curvilinear
   * (scene/world/worldCurvilinearMaps.ts).
   */
  placementOf(handle: DrawHandle): { row: number; held: boolean } {
    return {
      row: this.hasDraw(handle)
        ? this.draws.recordsU32[handle.index * RECORD_WORDS + PLACEMENT_WORD]!
        : NO_PLACEMENT,
      held: this.curvilinearMaps.status(handle)?.state === "pending",
    };
  }

  /** @internal */
  markDirty(index: number): void {
    this.draws.drawConstants.mark(index);
    this.draws.uploadsPending = true;
    this.version++;
    // The views that draw it, and those whose cascades do.
    this.changedViews |=
      this.draws.recordsU32[index * RECORD_WORDS + VIEW_MASK_WORD]! |
      this.draws.recordsU32[index * RECORD_WORDS + CASTER_MASK_WORD]!;
  }

  /** The world was disposed (`dispose`): its GPU resources are gone. */
  get destroyed(): boolean {
    return this.container.dead;
  }

  /**
   * @internal The world's containment (CS-1049, rule 1): what it holds (its
   * tilesets, its placed content's items, its render features, the waits
   * on it) ends when it ends, newest first, after it is marked dead and
   * before its own state goes. Its signal is a child of its engine's.
   */
  readonly container: Container;

  /** @internal State other modules keep on the world (rule 5), cleared when it ends. */
  readonly slots = new NodeSlots();

  /**
   * @internal Takes `child` into this world: the world ends it when it
   * ends. Throws on a disposed world. The child's own end takes it out
   * (the returned function).
   */
  contain(child: Disposable): () => void {
    return this.container.contain(child, "World.contain");
  }

  /**
   * @internal The render features over this world (render/features/
   * registry.ts): their slot, which the world contains, made at the first
   * registration.
   */
  featureSlot: { dispose(): void } | undefined;

  /** @internal The engine that made it (`Engine.createWorld`): a view shows only its own engine's worlds. */
  owner: object | undefined;

  /**
   * @internal Takes the world out of its engine: set by the engine that
   * made it (`Engine.createWorld`), so `dispose` takes it out first.
   */
  takeOut: (() => void) | undefined;

  /**
   * Ends the world: it is marked dead, then what it contains ends, newest
   * first (its tilesets, the items of content placed in it, its render
   * features, the waits on it), then its own GPU state. A view that shows
   * it stays, and draws only its background until it is given a world
   * (CS-1405). It leaves its engine after its children end.
   * Creating anything in it afterward throws. Does nothing a second time.
   */
  dispose(): void {
    if (this.container.dead) {
      return;
    }
    // What it contains ends first, newest first, while its state still works.
    // One that throws is reported and the rest still end: the world's own
    // state goes either way.
    this.container.end(
      new DOMException("the world was disposed", "AbortError"),
      (error) =>
        this.ctx.errors.report(
          "resource",
          `World.dispose: something the world contains threw as it ended: ${error instanceof Error ? error.message : String(error)}`,
        ),
    );
    this.featureSlot = undefined;
    // Then it leaves its engine, which ends or detaches what depends on it.
    const takeOut = this.takeOut;
    this.takeOut = undefined;
    takeOut?.();
    // Its draws stop counting as their custom shaders' users.
    dropDrawShaders(this);
    this.curvilinearMaps.clear();
    // Its tables' string ids go back to the shared table.
    for (const uploaded of this.scene.tableColumns.values()) {
      for (const value of uploaded.strings) {
        stringIds.release(value);
      }
    }
    this.scene.tableColumns.clear();
    // Each of its buffers goes through the realm's list (`destroyGpu`):
    // after the tick's submit when a tick is being recorded.
    this.mirror.destroy();
    this.slabs.destroy();
    this.slots.clear();
  }

  /** `dispose` by its old name, until CS-978 renames the engine. */
  destroy(): void {
    this.dispose();
  }
}
