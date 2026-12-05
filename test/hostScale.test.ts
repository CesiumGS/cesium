// The host-scale feature check (CS-1471): content shaped like a host's, on
// the fake GPU (test/fakeGpu.ts). Tiles of thousands of one-feature
// primitives that each declare the full property table (CS-1442's shape),
// tables of tens of thousands of rows, and millions of declared rows across
// a tileset. A load and a pick must cost what the tile draws, not what its
// tables declare, so the checks count the work (keys computed) and never
// read the wall clock: they pass the same way under load.
//
// The same corpus (test/hostCorpus.ts) is what a host-shaped app loads in
// test/hostFixture.test.ts.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import type { World } from "../packages/core/src/scene/World.ts";
import { IdentityTable } from "../packages/core/src/scene/identity.ts";
import { fakeEngine } from "./fakeGpu.ts";
import {
  answerPicks,
  hostAsset,
  hostFetch,
  partKey,
  R,
  tileOf,
  type HostCorpus,
} from "./hostCorpus.ts";

const settle = () => new Promise((resolve) => setImmediate(resolve));

interface Loaded {
  engine: Engine;
  world: World;
  view: View;
  tileset: Awaited<ReturnType<Engine["loadTileset"]>>;
  /** Keys computed so far. */
  keyed: () => number;
}

/** Loads `corpus` into a world on the fake GPU and renders until every tile is in. */
async function load(corpus: HostCorpus, budget: number): Promise<Loaded> {
  // Keys computed, counted: past `budget` it throws, so a cost that grows
  // with the tables (tiles × primitives × rows) fails here at once, not by
  // a timeout.
  const proto = IdentityTable.prototype as unknown as {
    idOf: (...args: unknown[]) => unknown;
  };
  const idOf = proto.idOf;
  let keyed = 0;
  vi.spyOn(proto, "idOf").mockImplementation(function (
    this: unknown,
    ...args: unknown[]
  ) {
    if (++keyed > budget) {
      throw new Error(`more than ${budget} keys computed`);
    }
    return idOf.apply(this, args);
  });
  const engine = await fakeEngine();
  vi.spyOn(engine, "loadGltf").mockImplementation(async (url) => {
    const tile = tileOf(corpus, String(url));
    if (tile === undefined) {
      throw new Error(`not a tile of the corpus: ${String(url)}`);
    }
    return hostAsset(corpus, tile);
  });
  vi.stubGlobal("fetch", hostFetch(corpus));
  const world = engine.createWorld({
    maxDraws: corpus.tiles * corpus.primitives + 64,
  });
  const tileset = await engine.loadTileset(corpus.url);
  world.add(tileset, {
    id: "site",
    identity: { scope: "global", property: "PartKey" },
  });
  const view = engine.addView({ target: new OffscreenTarget(64, 48), world });
  view.camera.position.set([R + 2, 0, 0]);
  view.camera.direction.set([0, 0, 1]);
  view.camera.orient(Float64Array.of(1, 0, 0));
  view.camera.version++;
  for (let i = 0; i < 400 && tileset.stats.loaded < corpus.tiles; i++) {
    engine.renderFrame();
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  expect(tileset.stats).toMatchObject({ loaded: corpus.tiles });
  return { engine, world, view, tileset, keyed: () => keyed };
}

describe("host-scale content on the fake GPU", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("picks on a tile of thousands of one-feature primitives that each declare a table of tens of thousands of rows", async () => {
    // 3000 primitives × 50,000 rows: 150 million rows declared, 3000 drawn.
    const corpus: HostCorpus = {
      url: "https://tiles.test/host/tileset.json",
      tiles: 1,
      primitives: 3000,
      rows: 50_000,
    };
    const { engine, world, view, tileset, keyed } = await load(
      corpus,
      2 * corpus.primitives,
    );
    const draws = tileset.root.children[0]!.placement!.draws;
    expect(draws).toHaveLength(corpus.primitives);
    const k = 2711;
    const slot = world.scene.drawFeatureFirst[draws[k]!.index]! + k;
    const restore = answerPicks(engine, view, slot);
    const before = keyed();
    const picked = view.pick(32, 24);
    for (let i = 0; i < 3; i++) {
      engine.renderFrame();
      await settle();
    }
    restore();
    const pick = (await picked)!;
    expect(pick.key).toMatchObject({
      kind: "named",
      name: String(partKey(corpus, 0, k)),
    });
    // The pick computed its one hit's identity, never a table.
    expect(keyed() - before).toBe(1);
    world.identities.flush();
    // The index holds one key per drawn feature, not one per declared row.
    expect(keyed() - before).toBe(corpus.primitives);
    engine.removeView(view);
    engine.removeTileset(tileset);
    engine.destroy();
  }, 60_000);

  it("loads millions of declared rows across a tileset for the work of the features it draws", async () => {
    // 40 tiles × 50,000 rows: two million rows declared, 8000 features drawn.
    const corpus: HostCorpus = {
      url: "https://tiles.test/host-wide/tileset.json",
      tiles: 40,
      primitives: 200,
      rows: 50_000,
    };
    const drawn = corpus.tiles * corpus.primitives;
    const { engine, world, view, tileset, keyed } = await load(
      corpus,
      2 * drawn,
    );
    expect(corpus.tiles * corpus.rows).toBeGreaterThanOrEqual(2_000_000);
    // Tile 29's primitive 123 is the pick's hit.
    const tile = 29;
    const k = 123;
    const draws = tileset.root.children[tile]!.placement!.draws;
    expect(draws).toHaveLength(corpus.primitives);
    const slot = world.scene.drawFeatureFirst[draws[k]!.index]! + k;
    const restore = answerPicks(engine, view, slot);
    const before = keyed();
    const picked = view.pick(32, 24);
    for (let i = 0; i < 3; i++) {
      engine.renderFrame();
      await settle();
    }
    restore();
    const pick = (await picked)!;
    expect(pick.key).toMatchObject({
      kind: "named",
      name: String(partKey(corpus, tile, k)),
    });
    expect(keyed() - before).toBe(1);
    world.identities.flush();
    expect(keyed() - before).toBe(drawn);
    engine.removeView(view);
    engine.removeTileset(tileset);
    engine.destroy();
  }, 120_000);
});
