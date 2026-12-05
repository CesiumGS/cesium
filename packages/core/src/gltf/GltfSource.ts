/**
 * One glTF or GLB file as a content source (CS-556): a `whole` source.
 *
 * Once an item shows it, it asks the budget for its one key; once granted,
 * it decodes the file on a content worker through its kind's decoder
 * (`gltf:file`, the parser 3D Tiles content uses), and hands the asset to
 * the model sink, which uploads it and places its draws once per item. Its
 * draws are named by the file's nodes and primitives, so their feature and
 * instance IDs, and those of their `EXT_mesh_features` features, hold
 * across reloads and runs of the same declared name (CS-815).
 *
 * Where it goes is its options' (`AssetRef.options`), plain data: a
 * `modelMatrix` (16 numbers, column-major) or `at` (`{ longitude, latitude,
 * height }`, degrees and meters on WGS 84, east-north-up), under the
 * Earth's anchor; with neither, at the anchor's origin. `axes` and
 * `colorTransfer` are as `ModelResourceOptions`'. Items have no placement
 * of their own yet (CS-554), so every item draws it there.
 *
 * Not yet: parts and animations through the item. A placed model has
 * them (`ModelPlacement.part`, `ModelPlacement.animations`, CS-1563), but
 * this content's items share one place until they have their own (CS-554).
 * Also not yet: its lights (`KHR_lights_punctual`), and glTF 2.1's external
 * references.
 */
import { Ellipsoid, fromDegrees } from "../math/ellipsoid.ts";
import { eastNorthUpToFixedFrame } from "../math/transforms.ts";
import * as m4 from "../math/mat4.ts";
import * as v3 from "../math/vec3.ts";
import type { Job } from "../io/Jobs.ts";
import { ownAddress } from "../io/requestPath.ts";
import type { GltfAsset } from "../io/gltfTypes.ts";
import { READ_ONLY } from "../source/editing.ts";
import type {
  ContentSource,
  ModelBatch,
  PlainValue,
  ResolvedAsset,
  SourceHost,
  SourceTick,
} from "../source/types.ts";
import { GLTF_JOB, GLTF_KIND } from "./modules.ts";

/** Its one content key. */
export const MODEL_KEY = "model";

/** Where it is and how it decodes, read from its options once, at open. */
interface Placement {
  readonly matrix?: Float64Array;
  readonly axes?: ModelBatch["axes"];
  readonly colorTransfer?: ModelBatch["colorTransfer"];
}

type State = "idle" | "loading" | "loaded" | "failed";

export class GltfSource implements ContentSource {
  readonly kind = GLTF_KIND;
  readonly capabilities = {
    selection: "whole",
    outputs: ["meshes"],
    settles: true,
    pushes: false,
    write: READ_ONLY,
  } as const;
  readonly credits = [];
  /**
   * Resolves once its model is first placed; rejects when its first load
   * fails. It settles once: a load after an invalidation, which may succeed
   * where the first failed, doesn't change it.
   */
  readonly ready: Promise<void>;
  private readonly placement: Placement;
  private state: State = "idle";
  private job: Job<void> | undefined;
  /** Its failure, thrown once from the next update, so the engine reports it. */
  private failure: Error | undefined;
  private resolveReady!: () => void;
  private rejectReady!: (error: Error) => void;
  private destroyed = false;

  constructor(
    readonly asset: ResolvedAsset,
    private readonly host: SourceHost,
  ) {
    this.placement = readPlacement(asset.options);
    this.ready = new Promise<void>((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
    });
    // Its failure reaches the engine's errors through update; a host that
    // never awaits `ready` isn't told twice.
    this.ready.catch(() => {});
  }

  update(tick: SourceTick): void {
    if (tick.invalidated.length > 0 && this.state !== "idle") {
      // Changed upstream: it loads again.
      this.unload();
    }
    if (this.failure) {
      const failure = this.failure;
      this.failure = undefined;
      throw failure;
    }
    if (this.state === "idle" && tick.grant.keys.includes(MODEL_KEY)) {
      this.load();
    }
    if (this.state === "idle") {
      this.host.budget.want({
        key: MODEL_KEY,
        class: "now",
        benefit: 1,
        // Its size isn't known until it's fetched: the model sink settles
        // it at its upload's measured bytes.
        cost: { bytes: 0 },
        origin: originOf(this.asset.url),
      });
    }
  }

  private load(): void {
    this.state = "loading";
    this.job = this.host.jobs.submit<GltfAsset, void>({
      type: GLTF_JOB,
      payload: {
        // The asset's own address (CS-1626): the root's keys stay in the
        // content's scope on the page, and the job's requests are sent
        // under it.
        url: ownAddress(this.asset.url.href),
        textureTarget: this.host.textureTarget,
      },
      apply: (asset) => this.place(asset),
      discard: (asset) => closeImages(asset),
    });
    const job = this.job;
    job.promise.then(
      () => {
        if (this.job === job) {
          this.job = undefined;
        }
      },
      (error: unknown) => {
        if (this.job !== job || this.destroyed) {
          return; // canceled: unloaded or closed
        }
        this.job = undefined;
        this.state = "failed";
        this.host.budget.release(MODEL_KEY);
        const failure =
          error instanceof Error ? error : new Error(String(error));
        this.failure = failure;
        this.rejectReady(failure);
      },
    );
  }

  /**
   * Its decoded asset: uploaded and placed by the model sink, which settles
   * its key at the upload's measured bytes.
   */
  private place(asset: GltfAsset): void {
    if (this.destroyed || this.state !== "loading") {
      closeImages(asset);
      return;
    }
    try {
      this.host.sinks.models.put({
        key: MODEL_KEY,
        asset,
        ...(this.placement.matrix ? { matrix: this.placement.matrix } : {}),
        ...(this.placement.axes ? { axes: this.placement.axes } : {}),
        ...(this.placement.colorTransfer
          ? { colorTransfer: this.placement.colorTransfer }
          : {}),
      });
    } catch (error) {
      // Not uploaded: its bitmaps close now, not at garbage collection.
      closeImages(asset);
      throw error;
    }
    this.state = "loaded";
    this.resolveReady();
  }

  /** Drops what it loaded or is loading. */
  private unload(): void {
    this.job?.cancel();
    this.job = undefined;
    this.failure = undefined;
    this.host.sinks.models.remove(MODEL_KEY);
    this.host.budget.release(MODEL_KEY);
    this.state = "idle";
  }

  destroy(): void {
    this.destroyed = true;
    this.job?.cancel();
    this.job = undefined;
  }
}

/** A request's origin, for the budget's per-origin slots. */
function originOf(url: URL): string {
  return url.origin === "null" ? url.protocol : url.origin;
}

/** Reads `modelMatrix` or `at`, `axes` and `colorTransfer`, refusing what doesn't fit. */
function readPlacement(
  options: Readonly<Record<string, PlainValue>> | undefined,
): Placement {
  if (options === undefined) {
    return {};
  }
  const known = new Set(["modelMatrix", "at", "axes", "colorTransfer"]);
  for (const name of Object.keys(options)) {
    if (!known.has(name)) {
      throw new TypeError(
        "gltf: its options are modelMatrix or at, axes and colorTransfer; it has another.",
      );
    }
  }
  const { modelMatrix, at, axes, colorTransfer } = options;
  if (modelMatrix !== undefined && at !== undefined) {
    throw new TypeError("gltf: its options give modelMatrix or at, not both.");
  }
  let matrix: Float64Array | undefined;
  if (modelMatrix !== undefined) {
    if (
      !Array.isArray(modelMatrix) ||
      modelMatrix.length !== 16 ||
      !modelMatrix.every((x) => typeof x === "number" && Number.isFinite(x))
    ) {
      throw new TypeError(
        "gltf: options.modelMatrix is 16 finite numbers, column-major.",
      );
    }
    matrix = Float64Array.from(modelMatrix as number[]);
  }
  if (at !== undefined) {
    const place = at as Readonly<Record<string, PlainValue>>;
    const { longitude, latitude, height = 0 } = place ?? {};
    if (
      place === null ||
      typeof place !== "object" ||
      Array.isArray(place) ||
      !isFinite(longitude) ||
      !isFinite(latitude) ||
      !isFinite(height) ||
      Math.abs(latitude) > 90
    ) {
      throw new TypeError(
        "gltf: options.at is { longitude, latitude, height? }: degrees and meters, finite.",
      );
    }
    const e = Ellipsoid.WGS84;
    matrix = eastNorthUpToFixedFrame(
      e.cartographicToCartesian(
        fromDegrees(longitude, latitude, height),
        v3.vec3(),
      ),
      e,
      m4.mat4(),
    );
  }
  if (
    axes !== undefined &&
    axes !== "gltf" &&
    axes !== "3d-tiles" &&
    axes !== "3d-tiles-x-up" &&
    axes !== "none"
  ) {
    throw new TypeError(
      'gltf: options.axes is "gltf", "3d-tiles", "3d-tiles-x-up" or "none".',
    );
  }
  if (
    colorTransfer !== undefined &&
    colorTransfer !== "srgb" &&
    colorTransfer !== "gamma2.2"
  ) {
    throw new TypeError('gltf: options.colorTransfer is "srgb" or "gamma2.2".');
  }
  return {
    ...(matrix ? { matrix } : {}),
    ...(axes !== undefined ? { axes } : {}),
    ...(colorTransfer !== undefined ? { colorTransfer } : {}),
  };
}

function isFinite(value: PlainValue | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Closes a discarded asset's bitmaps: their memory freed now, not at GC. */
function closeImages(asset: GltfAsset): void {
  for (const image of asset.images) {
    if (!("kind" in image) && typeof image.close === "function") {
      image.close();
    }
  }
}
