import type { World } from "./World.ts";

/** What `shownWorld` reads of a view. */
export interface ShowsWorld {
  readonly world: World | undefined;
  readonly emptyWorld?: (() => World) | undefined;
}

/**
 * The world a view draws: its world, or its engine's empty world while it
 * has none (CS-1405), so a view without a world draws its background
 * through the same passes. Throws for a view without a world that no
 * engine holds.
 */
export function shownWorld(view: ShowsWorld): World {
  const world = view.world;
  if (world !== undefined) {
    return world;
  }
  const empty = view.emptyWorld?.();
  if (empty === undefined) {
    throw new Error("View: the view has no world.");
  }
  return empty;
}
