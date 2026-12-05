// A host application's code (CS-1471), as a host writes it: it imports the
// engine by the package name `cesium` and nothing else of ours. The host
// fixture (test/hostFixture.test.ts) installs the packed set into a folder
// holding this file, bundles it, and runs it.
/* global setTimeout */
import { Engine, OffscreenTarget } from "cesium";

/**
 * Creates an engine, a world and a view, loads the tileset at `url` into the
 * world and waits for its tiles. `target` is the view's render target (a
 * `CanvasTarget` in a page). Returns what a host keeps, with `pick` and
 * `destroy` over it.
 */
export async function createHost({
  url,
  target,
  identity,
  onEngine,
  placeCamera,
  ticks = 400,
}) {
  const engine = await Engine.create({ limits: "adapter" });
  await onEngine?.(engine);
  const world = engine.createWorld({ maxDraws: 4096 });
  const tileset = await engine.loadTileset(url);
  world.add(tileset, { id: "site", identity });
  const view = engine.addView({
    target: target ?? new OffscreenTarget(64, 48),
    world,
  });
  placeCamera?.(view);
  for (let i = 0; i < ticks && tileset.stats.loaded === 0; i++) {
    engine.renderFrame();
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  return {
    engine,
    world,
    view,
    tileset,
    loaded: () => tileset.stats.loaded,
    pick: (x, y) => view.pick(x, y),
    destroy() {
      engine.removeView(view);
      engine.removeTileset(tileset);
      engine.destroy();
    },
  };
}
