// What content asks of the place it draws in, and of the engine that hosts it:
// adding, updating and removing draws, with no GPU types. `World` and `Engine`
// satisfy these as they are; content names these instead of them.
import type { GltfAsset } from "../io/gltfTypes.ts";
import type { ResourceRef } from "../io/requestPath.ts";
import type { MeshData } from "../scene/meshes.ts";
import type { EngineScene } from "../scene/engineScene.ts";
import type {
  ModelResource,
  ModelResourceOptions,
} from "../scene/gltfModel.ts";
import type {
  AnchorHandle,
  ClipBox,
  ClipHandle,
  DrawHandle,
  DrawOptions,
  MeshHandle,
  TransformHandle,
} from "../scene/world/types.ts";
import type { RequestScheduler } from "./RequestScheduler.ts";
import type { Tileset3D } from "./Tileset3D.ts";
import type { TileTable } from "./tileTable.ts";
import type { TileCurvilinearMap } from "./tileCurvilinearMap.ts";
import type { Occluder } from "./occluders.ts";
import type { AccelerationStructures } from "./acceleration.ts";

/** Draws, their meshes, transforms and clips, as content changes them. */
export interface DrawSink {
  readonly acceleration: AccelerationStructures;
  /** Bumped when draws change what a view shows. */
  readonly version: number;
  readonly contentRevision: number;
  /** What one draw costs the world's tables, in bytes (`RECORD_SIZE` and the like). */
  readonly drawOverheadBytes: number;
  addMesh(mesh: MeshData): MeshHandle;
  removeMesh(mesh: MeshHandle): number;
  addTransform(
    matrix: ArrayLike<number>,
    parent?: TransformHandle,
  ): TransformHandle;
  removeTransform(handle: TransformHandle): void;
  addDraw(options: DrawOptions): DrawHandle;
  removeDraw(handle: DrawHandle): void;
  /**
   * A tile's geometric error (m): the budget its draw's curvilinear map fit shares
   * (`max(1 mm, error / 64)`). Optional: a sink with no curvilinear maps ignores it.
   */
  setDrawGeometricError?(handle: DrawHandle, error: number): void;
  /**
   * A terrain tile's draw carries `h·n̂` per vertex made on the ellipsoid
   * `info.radii` (`HEIGHT_NORMAL_ATTRIBUTE`), none longer than
   * `info.maxDistance`: under a height-scale curvilinear map it is exaggerated exactly.
   * Optional: a sink with no curvilinear maps ignores it.
   */
  setDrawHeightNormal?(
    handle: DrawHandle,
    info: {
      readonly radii: readonly [number, number, number];
      readonly maxDistance: number;
      /** `(n̂, h)` instead (`HEIGHT_PROFILE_ATTRIBUTE`), for a height profile. */
      readonly profile?: true;
    },
  ): void;
  /**
   * Where a draw's route is evaluated under a curvilinear map (`World.setCurvilinearAt`).
   * Optional: a sink with no curvilinear maps ignores it.
   */
  setCurvilinearAt?(
    handle: DrawHandle,
    at: "vertex" | "anchor",
    origin?: TransformHandle,
  ): void;
  /**
   * The map from an anchor's coordinates to where its content is drawn,
   * when its route to the view's root crosses a curvilinear map: selection then runs on
   * drawn volumes (`TileCurvilinearMap`). `viewId` names the view whose selection
   * asks: views of one anchor may reach it by different routes. Optional: a
   * sink with no curvilinear maps has none.
   */
  tileCurvilinearMap?(
    anchor: AnchorHandle,
    viewId?: number,
  ): TileCurvilinearMap | undefined;
  /**
   * What can prove content hidden under `anchor`, in its coordinates
   * (`Occluder`): the body's own terrain's, for what hangs under the globe's
   * anchor. Optional: a sink with none hides nothing.
   */
  occluders?(anchor: AnchorHandle): readonly Occluder[];
  drawMatrix<T extends Float64Array = Float64Array<ArrayBuffer>>(
    handle: DrawHandle,
    out?: T,
  ): T | undefined;
  drawMaterial(handle: DrawHandle): number | undefined;
  setDrawMaterial(handle: DrawHandle, material: number): void;
  materialWithFlags(material: number, flags: number): number;
  setColor(handle: DrawHandle, color: ArrayLike<number>): void;
  /**
   * A tile draw's debug-view data (`packTileDebug`). Optional: a sink that
   * draws no debug views ignores it.
   */
  setDrawDebug?(handle: DrawHandle, word: number): void;
  /**
   * A tile draw's LOD transition start, seconds on the views' clock
   * (`View.time`), signed: positive, coming in; negative, going out; 0: none.
   * Optional: a sink that doesn't transition ignores it.
   */
  setDrawTransition?(handle: DrawHandle, seconds: number): void;
  /**
   * A watertight globe tile draw's skirts taken away by edge (`off`, a bit
   * per edge: west, south, east, north), and the depth they hang
   * (streaming/tileSeams.ts). Optional: a sink without it keeps its skirts.
   */
  setDrawSkirts?(handle: DrawHandle, off: number, depth: number): void;
  /**
   * A draw that follows another's imagery, terrain regions and material,
   * and with `masks` takes those views and cascades (the watertight seams'
   * stitches). Optional: a sink without it draws no stitches.
   */
  followDraw?(
    follower: DrawHandle,
    leader: DrawHandle,
    masks?: { view: number; caster: number },
  ): void;
  /**
   * A draw on the vertex stage's exact path for watertight terrain seams
   * (CS-1734). Optional: a sink without it draws no stitches.
   */
  setDrawSeamExact?(handle: DrawHandle, exact: boolean): void;
  setCollision(handle: DrawHandle, collision: boolean): void;
  setGround(handle: DrawHandle, ground: boolean): void;
  setTerrainClip(handle: DrawHandle, mask: number): void;
  allocateClip(boxes: readonly ClipBox[]): ClipHandle | undefined;
  freeClip(clip: ClipHandle): void;
  /** How full the fullest of the world's pools is, and which. */
  pressure(): { fraction: number; pool: string };
}

/**
 * A tile's content decode on the content workers (CS-87): a job (`Jobs`)
 * at the priority its tile was requested at, canceled with its tile's load.
 */
export interface ContentDecode<A> {
  /**
   * The tile's load. It is aborted when the tile is deselected, a caster
   * yields its slot or the tileset is destroyed, and that cancels the job
   * wherever it is: queued, on a worker, or arrived and waiting for the
   * apply phase.
   */
  signal: AbortSignal;
  /**
   * The tile's request priority (`Tile.requestPriority`: band plus
   * distance, lower first). It is written while the tile is requested, so
   * a loading tile keeps the priority it was requested at. The job is an
   * I/O job, posted at once, so the priority orders the apply phase.
   */
  priority: () => number;
  /** Called as the decoded content reaches the page (`JobSpec.arrived`). */
  arrived: () => void;
  /**
   * Puts the decoded content in the tileset's upload queue. It runs in the
   * engine's apply phase (`Jobs.apply`), most urgent first, and its value
   * resolves the decode.
   */
  apply: (asset: GltfAsset) => A;
}

/** How a tileset JSON's decode runs (`TilesetHost.decodeTileset`). */
export interface TilesetDecode {
  /** Aborting it cancels the job wherever it is. */
  readonly signal?: AbortSignal | undefined;
  /** Lower runs sooner: the external tileset's tile's request priority. */
  readonly priority?: number | (() => number) | undefined;
}

/** What streaming reads of the engine that runs it. */
export interface TilesetHost {
  readonly requests: RequestScheduler;
  readonly tilesets: readonly Tileset3D[];
  readonly uploadBytesPerFrame: number;
  readonly scene: Pick<
    EngineScene,
    "uploadBudget" | "clock" | "transitionSeconds"
  >;
  loadGltf(
    url: string | URL,
    options?: { headers?: Record<string, string>; signal?: AbortSignal },
  ): Promise<GltfAsset>;
  /** Decodes a tile's content (glTF, GLB or a 3D Tiles format) as a job. */
  decodeContent<A>(content: ResourceRef, options: ContentDecode<A>): Promise<A>;
  /**
   * Flattens tileset JSON's bytes (transferred) into a tile table in a job,
   * read in the apply phase (CS-1437).
   */
  decodeTileset(json: ArrayBuffer, options?: TilesetDecode): Promise<TileTable>;
  uploadModel(
    world: DrawSink,
    asset: GltfAsset,
    options?: ModelResourceOptions,
  ): ModelResource;
  wake(): void;
}
