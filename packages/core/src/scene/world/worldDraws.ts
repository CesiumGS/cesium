// A world's draw data on the CPU, renderer-neutral: what a device draws from.
// The records, the batches' keys, the transform and instance tables and the
// materials, with their change logs. The scene's other half is `WorldScene`;
// each device's copy is its `WorldMirror` (WebGPU's: `WorldRaster`).
import type { Batch } from "./types.ts";
import type { DrawConstants } from "../../render/drawConstants.ts";
import type { CpuTable } from "../CpuTable.ts";
import type { RangeAllocator } from "../../gpu/RangeAllocator.ts";
import type { PlacementRows } from "../placementTable.ts";

/** One per world, made once with it, and filled by its constructor. */
export class WorldDraws {
  // Per-slot CPU tables (records, transforms, instances, materials) start
  // small and grow as slots are used; the GPU tables are full size (a
  // 65536-draw world's CPU tables held 37 MB on NYC, r39).
  /**
   * The draw records (the per-draw constants seam): every
   * record write goes through it.
   */
  drawConstants!: DrawConstants;
  /** The records' words, to read (written through `drawConstants`). */
  get recordsU32(): ArrayLike<number> {
    return this.drawConstants.u32;
  }
  get recordsF32(): ArrayLike<number> {
    return this.drawConstants.f32;
  }
  /** Generation per draw slot (`DrawHandle.generation`). */
  drawGeneration!: Uint32Array;
  /** Transform a draw owns (placed by origin and model), or -1. */
  drawOwnedTransform!: Int32Array;

  // The transform table: float64 local and world matrices on the CPU
  // (`WorldScene`), composed parents first; these rows hold the world
  // matrices as a device reads them.
  transforms!: CpuTable;

  // The instance table: ranges owned by instanced draws.
  instances!: CpuTable;
  instanceAllocator!: RangeAllocator;
  /** Instance slots in use or freed below the highest (cull dispatch size). */
  instanceHighWater = 0;
  /**
   * Records, transforms, instances or placements changed since the device
   * last copied them: its next tick uploads.
   */
  uploadsPending = false;
  /**
   * The placements' rows: parameters' floats and placed draws' blocks
   * (`PlacementRows`), which a device copies as they are written.
   */
  placements!: PlacementRows;
  materialsF32!: Float32Array;
  materialsU32!: Uint32Array;
  /** The materials changed since the device last copied them. */
  materialsDirty = false;
  readonly batches = new Map<string, Batch>();
  readonly batchList: Batch[] = [];
  /** Emptied batches, reused (index kept) so live records stay valid. */
  readonly freeBatches: Batch[] = [];
  readonly drawBatches: Array<Batch | undefined> = [];
  readonly freeSlots: number[] = [];
  drawCount = 0;
  /**
   * The farthest, in pixels, a billboard draw reaches on screen from its
   * anchor, over the billboards drawn: its mesh's extent in x and y, padded
   * by its custom shader's displacement, times its size, its transform's
   * scale (its largest axis's) and its largest instance's scale. The cull
   * tests a billboard by its mesh's bounds at the anchor, so the pick
   * window, a few pixels across, widens its cull by this
   * (render/view/pickDomain.ts).
   *
   * It only grows, and it grows wherever a billboard can grow on screen:
   * when one is added (scene/world/draws.ts `addDraw`), when an instance's
   * matrix is set (`setInstance`), when its custom shader changes
   * (`setDrawShader`), and when its transform or any ancestor of that
   * transform is composed again (scene/world/transforms.ts
   * `composeTransform`, through `transformBillboardBase`). Instance streams
   * (`setInstanceStreams`) move a billboard's corners only through its
   * custom vertex stage, which its declared displacement already bounds.
   * One reach it misses: a transform that shears (a parent's uneven scale
   * over a child's turn) can stretch a corner a little past its largest
   * axis's scale, and a pick on that sliver answers what is behind it.
   */
  billboardReach = 0;
  /**
   * Per draw slot, a billboard's size in pixels per model unit
   * (`BillboardOptions.size`); 0 for every other draw. `addDraw` writes it
   * for each draw it makes.
   */
  readonly billboardSizes: number[] = [];
  /**
   * Per draw slot, the largest length of a billboard's instances' x axis,
   * as the vertex stage scales its corners by (1 with no instances). It
   * only grows.
   */
  readonly billboardInstanceScales: number[] = [];
  /**
   * Per transform slot, the farthest, in pixels, a billboard on it reaches
   * before the transform's own scale: what `composeTransform` multiplies by
   * the composed scale to grow `billboardReach`. It only grows while the
   * transform lives; `addTransform` clears it for a reused slot.
   */
  readonly transformBillboardBase: number[] = [];
  /**
   * A batch gained its first shown record or lost its last (`Batch.shown`):
   * the bundles are recorded again, without rewriting the batch table.
   */
  batchesShownChanged = false;
}
