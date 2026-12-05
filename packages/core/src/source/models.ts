/**
 * The model sink (CS-556): decoded glTF assets by content key, uploaded and
 * placed by the engine. A source can't upload a model itself (materials and
 * textures are the world's, behind the renderer), so it hands the asset
 * over, and the engine's placer (`ModelPlacer`, scene/contentModels.ts)
 * uploads it into the content's world and writes its transforms and draws
 * through the content's own draw sink. Those draws are then the content's,
 * as a source's own are: placed once per item, with the content's feature
 * and instance IDs, under its edits.
 *
 * It is engine-only:
 * - only a kind the engine registers by a reserved URL (`cesium:`) gets a
 *   working sink, an inlet of the trust boundary (CS-1188,
 *   `INLETS.modelsPut`), which copies the batch in; every other kind's
 *   `put` throws (`refusingModels`);
 * - its asset passes the boundary by reference, as a brand (`isDecoded`):
 *   one of those kinds' own decode jobs made it (`markDecoded`, which the
 *   runtime calls on each job's result before its source sees it), and no
 *   put has taken it, so what it uploads was bounded by the parser's budget
 *   and never built by hand;
 * - it reads the boundary's copy of the matrix once more, into its own;
 * - the budget counts the upload's measured bytes, charged by the engine
 *   (CS-1406 A, CS-1784), not a number the source gives; an upload that
 *   doesn't fit beside what every source holds is taken back and its put
 *   refused.
 */
import { BoundaryRefusal } from "../boundary/copyIn.ts";
import type { FeatureIdSetInfo } from "../scene/identity.ts";
import type { DrawHandle, DrawOptions } from "../scene/world/types.ts";
import type { DrawSink } from "../streaming/DrawSink.ts";
import type { ContentWorld } from "./content.ts";
import type { ContentKey, ModelBatch, ModelSink } from "./types.ts";

/**
 * One model placed for a content: its GPU bytes, and how it goes.
 * @internal
 */
export interface PlacedModel {
  /** GPU bytes its upload holds. */
  readonly bytes: number;
  /** Removes its draws and transforms, and frees its upload. */
  remove(): void;
}

/**
 * What the placer writes a model's draws through: the content's draw sink,
 * and its model draws, which carry their glTF primitive's feature-ID sets.
 * @internal
 */
export interface ModelDrawSink {
  readonly sink: DrawSink;
  addDraw(
    options: DrawOptions,
    sets: {
      readonly set: number;
      readonly sets?: readonly FeatureIdSetInfo[];
    },
  ): DrawHandle;
}

/** A batch as the sink checked it: its matrix its own copy. */
export interface CheckedModelBatch extends ModelBatch {
  readonly matrix: Float64Array | undefined;
}

/**
 * How the engine uploads a model into a world and places it through a
 * content's draw sink (scene/contentModels.ts).
 * @internal
 */
export interface ModelPlacer {
  place(
    world: ContentWorld,
    draws: ModelDrawSink,
    batch: CheckedModelBatch,
  ): PlacedModel;
}

/** Content's side of the sink: its world, its draws, and whether it's open. */
export interface ModelHost {
  readonly world: ContentWorld | undefined;
  readonly drawSink: DrawSink;
  readonly destroyed: boolean;
  addModelDraw: ModelDrawSink["addDraw"];
}

/** The budget's side: what the engine charges for the sink. */
export interface ModelBudget {
  /** Bytes a model may still hold: the shared budget less what every source holds. */
  room(): number;
  /** `key`'s model holds `bytes` measured GPU bytes from now (0: none). */
  hold(key: ContentKey, bytes: number): void;
  /**
   * A put placed `key`'s model: its load landed, so a grant of `key` in
   * flight ends. A remove never calls it, so removing the old model while
   * its key reloads leaves the new grant in flight.
   */
  land(key: ContentKey): void;
}

/** Assets the engine's own kinds' decode jobs made, not yet put. */
const decoded = new WeakSet<object>();

/**
 * @internal Whether `asset` is one an engine kind's decode job made and no
 * put has taken: the boundary's brand for a batch's asset (`MODEL_BATCH`),
 * an intrinsic check that runs none of the value's code.
 */
export function isDecoded(asset: object): boolean {
  return decoded.has(asset);
}

/**
 * @internal An engine kind's decode job's result: the model sink takes an
 * asset only if it went through here (the runtime calls it, before the
 * job's source sees the result).
 */
export function markDecoded(result: unknown): void {
  if (result !== null && typeof result === "object") {
    decoded.add(result);
  }
}

/**
 * The sink an outside kind's source gets: it takes nothing, and reads
 * nothing (its put throws before reading its argument). Whether a loader
 * package's kind counts as the engine's own is CS-977's to say.
 * @internal
 */
export const refusingModels: ModelSink = Object.freeze({
  put(): void {
    throw new Error(
      "ModelSink.put: the model sink takes the engine's own kinds' assets only.",
    );
  },
  remove(): void {},
});

/**
 * One content's models (`ContentSinks.models`), for an engine kind's source.
 * @internal
 */
export class ContentModels implements ModelSink {
  private readonly held = new Map<ContentKey, PlacedModel>();

  constructor(
    private readonly host: ModelHost,
    private readonly placer: ModelPlacer | undefined,
    private readonly budget: ModelBudget,
  ) {}

  put(batch: ModelBatch): void {
    if (this.host.destroyed) {
      throw new Error("ModelSink.put: the content is destroyed.");
    }
    if (batch === null || typeof batch !== "object") {
      throw new TypeError("ModelSink.put: a batch is an object.");
    }
    // Each field read once, into what the sink holds from here on.
    const { key, asset, matrix, axes, colorTransfer } = batch;
    if (typeof key !== "string" || key.length === 0) {
      throw new TypeError(
        "ModelSink.put: a batch's key is a non-empty string.",
      );
    }
    if (asset === null || typeof asset !== "object" || !decoded.has(asset)) {
      throw new TypeError(
        "ModelSink.put: a batch's asset is one the engine's own decoder made for this put, not yet put.",
      );
    }
    const checked: CheckedModelBatch = {
      key,
      asset,
      matrix: matrix === undefined ? undefined : copyMatrix(matrix),
      ...(axes !== undefined ? { axes: checkAxes(axes) } : {}),
      ...(colorTransfer !== undefined
        ? { colorTransfer: checkColorTransfer(colorTransfer) }
        : {}),
    };
    const world = this.host.world;
    if (!world) {
      throw new Error(
        "ModelSink.put: the content isn't in a world yet (World.add); a source writes in update().",
      );
    }
    if (!this.placer) {
      throw new Error("ModelSink.put: this engine places no models.");
    }
    // Taken once: a second put of it is refused, so it is never uploaded
    // twice (its images close once uploaded).
    decoded.delete(asset);
    // Placed before the old one goes, so a put that fails leaves it; the
    // GPU memory of both is held for that moment.
    const placed = this.placer.place(
      world,
      {
        sink: this.host.drawSink,
        addDraw: (options, sets) => this.host.addModelDraw(options, sets),
      },
      checked,
    );
    if (!(placed.bytes <= this.budget.room())) {
      // Measured only once uploaded: taken back, and refused as a row
      // sink's put that doesn't fit is (CS-1784). What its key held stays.
      placed.remove();
      throw new BoundaryRefusal("ModelSink.put", "batch", "room");
    }
    this.remove(key);
    this.held.set(key, placed);
    this.budget.hold(key, placed.bytes);
    this.budget.land(key);
  }

  remove(key: ContentKey): void {
    const held = this.held.get(key);
    if (!held) {
      return;
    }
    this.held.delete(key);
    held.remove();
    this.budget.hold(key, 0);
  }

  /** Whether `key` holds a model. */
  has(key: ContentKey): boolean {
    return this.held.has(key);
  }

  /** GPU bytes its models' uploads hold. */
  get bytes(): number {
    let bytes = 0;
    for (const placed of this.held.values()) {
      bytes += placed.bytes;
    }
    return bytes;
  }

  /** Its content closed: every model goes, its GPU memory freed. */
  close(): void {
    for (const key of [...this.held.keys()]) {
      this.remove(key);
    }
  }
}

/**
 * A matrix read once, element by element, into a new array of 16 finite
 * numbers: a getter or a proxy is read no more than that, and what the
 * placer reads is the copy.
 */
function copyMatrix(matrix: unknown): Float64Array {
  const refused = () =>
    new TypeError(
      "ModelSink.put: a batch's matrix is 16 finite numbers, column-major.",
    );
  if (
    matrix === null ||
    typeof matrix !== "object" ||
    !(Array.isArray(matrix) || matrix instanceof Float64Array)
  ) {
    throw refused();
  }
  const source = matrix as ArrayLike<unknown>;
  if (source.length !== 16) {
    throw refused();
  }
  const out = new Float64Array(16);
  for (let i = 0; i < 16; i++) {
    const value = source[i];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw refused();
    }
    out[i] = value;
  }
  return out;
}

function checkAxes(axes: unknown): NonNullable<ModelBatch["axes"]> {
  if (
    axes !== "gltf" &&
    axes !== "3d-tiles" &&
    axes !== "3d-tiles-x-up" &&
    axes !== "none"
  ) {
    throw new TypeError(
      'ModelSink.put: a batch\'s axes are "gltf", "3d-tiles", "3d-tiles-x-up" or "none".',
    );
  }
  return axes;
}

function checkColorTransfer(
  transfer: unknown,
): NonNullable<ModelBatch["colorTransfer"]> {
  if (transfer !== "srgb" && transfer !== "gamma2.2") {
    throw new TypeError(
      'ModelSink.put: a batch\'s colorTransfer is "srgb" or "gamma2.2".',
    );
  }
  return transfer;
}
