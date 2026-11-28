// The engine's hard limits, reported as support notices where they bind
// (src/profile/limits.ts): a world's capacities when it is made, and each
// tick the screen-space error and caster scale a tileset raised over its
// budget, and a world's imagery slices at their ceiling or out of memory.
// Each is reported as it starts, so a limit that holds for many ticks counts
// once; under `strict` the first throws, after every new one is recorded.
// The state is a field on what is limited (`TilesetState.limitNotices`,
// `World.limitNotices`), not a table of the engine's.
import {
  SLICE_LIMIT_CEILING,
  SLICE_LIMIT_GROWTH,
  SlicePool,
} from "../globe/SlicePool.ts";
import {
  CASTER_SCALE_RAISED,
  IMAGERY_SLICE_CEILING,
  IMAGERY_SLICE_GROWTH,
  SCREEN_SPACE_ERROR_RAISED,
  worldCapacityNotice,
  type LimitNotice,
  type WorldCapacity,
} from "../profile/limits.ts";
import type { SupportNotices } from "../profile/notices.ts";
import type { TileSelection } from "../streaming/Stepwise.ts";
import type { Tileset3D } from "../streaming/Tileset3D.ts";
import type { TilesetState } from "../streaming/tilesetState.ts";
import type { World } from "./World.ts";
import type { WorldOptions } from "./world/types.ts";

/** `TilesetState.limitNotices`: the screen-space error is raised over budget. */
export const TILESET_LIMIT_ERROR = 1;
/** `TilesetState.limitNotices`: off-screen casters are coarsened. */
export const TILESET_LIMIT_CASTERS = 2;

const CAPACITIES: readonly WorldCapacity[] = [
  "maxDraws",
  "maxTransforms",
  "maxMaterials",
  "maxInstances",
];

/**
 * Reports `notice`, and returns the first error so far: `failed`, else what
 * `strict` threw for this one. Every notice is recorded before one throws.
 */
function limit(
  notices: SupportNotices,
  notice: LimitNotice,
  failed: unknown,
): unknown {
  try {
    notices.limit(notice);
  } catch (error) {
    return failed ?? error;
  }
  return failed;
}

/**
 * A capacity `options` asked for that `world` was given less of (one
 * storage binding holds no more on this device). Only what was asked: a
 * default that the device lowers is the engine's own choice.
 */
export function reportWorldCapacities(
  notices: SupportNotices,
  world: World,
  options: WorldOptions | undefined,
): void {
  let failed: unknown;
  for (const capacity of CAPACITIES) {
    const asked = options?.[capacity];
    const given = world[capacity];
    if (asked !== undefined && given < asked) {
      failed = limit(
        notices,
        worldCapacityNotice(capacity, asked, given),
        failed,
      );
    }
  }
  if (failed !== undefined) {
    throw failed;
  }
}

/**
 * The tilesets' and worlds' limits that started since the last tick. Reads
 * what the last tick's streaming left (`TileSelection`, `Tileset3D.stats`,
 * `SlicePool.limits`); allocates nothing while nothing starts.
 */
export function reportLimits(
  notices: SupportNotices,
  tilesets: readonly Tileset3D[],
  worlds: readonly World[],
): void {
  let failed: unknown;
  for (let i = 0; i < tilesets.length; i++) {
    const tileset = tilesets[i]!;
    // A real tileset always has its state and stats, and a policy once it
    // has loaded; the list is the host's to read, and a stand-in without
    // them has no limit to report. The tick must never throw for one.
    const state = tileset.state as TilesetState | undefined;
    if (!state) {
      continue;
    }
    const policy = state.policy as TileSelection | undefined;
    const now =
      (policy &&
      policy.memoryAdjustedScreenSpaceError > policy.maximumScreenSpaceError
        ? TILESET_LIMIT_ERROR
        : 0) |
      ((tileset.stats?.casterScale ?? 1) > 1 ? TILESET_LIMIT_CASTERS : 0);
    const started = now & ~state.limitNotices;
    state.limitNotices = now;
    if (started & TILESET_LIMIT_ERROR) {
      failed = limit(notices, SCREEN_SPACE_ERROR_RAISED, failed);
    }
    if (started & TILESET_LIMIT_CASTERS) {
      failed = limit(notices, CASTER_SCALE_RAISED, failed);
    }
  }
  for (let i = 0; i < worlds.length; i++) {
    const world = worlds[i]!;
    const now = SlicePool.limits(world);
    const started = now & ~world.limitNotices;
    world.limitNotices = now;
    if (started & SLICE_LIMIT_CEILING) {
      failed = limit(notices, IMAGERY_SLICE_CEILING, failed);
    }
    if (started & SLICE_LIMIT_GROWTH) {
      failed = limit(notices, IMAGERY_SLICE_GROWTH, failed);
    }
  }
  if (failed !== undefined) {
    throw failed;
  }
}
