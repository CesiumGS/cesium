// Content profiles (CS-269 round 2, docs/design/content-profiles.md): a
// profile's resolvers are asked first at the opens it is given to, and are
// never added to the engine, so two profiles with the same resolver ID
// share one engine without colliding, and neither answers the other's
// opens. In memory: no network.
import { describe, expect, it } from "vitest";
import { FetchProvider } from "../packages/core/src/io/fetchProvider.ts";
import { Jobs } from "../packages/core/src/io/Jobs.ts";
import { SourceRuntime } from "../packages/core/src/source/runtime.ts";
import type { ContentProfile } from "../packages/core/src/source/profiles.ts";
import type {
  AssetRef,
  AssetResolver,
  ResolvedAsset,
} from "../packages/core/src/source/types.ts";

const TILES = new URL("./fixtures/sources/tilesKind.ts", import.meta.url);

function runtime(): SourceRuntime {
  const jobs = new Jobs({ size: 1, post: () => {} });
  const rt = SourceRuntime.make({
    pool: { jobs, submit: (spec) => jobs.submit(spec), loadDecoder: () => {} },
    fetch: () => FetchProvider.default,
    clock: () => ({
      seconds: 0,
      epoch: "1970-01-01T00:00:00Z",
      timeScale: "UTC",
      wallSeconds: 0,
      stepped: false,
    }),
    report: () => {},
  });
  rt.registerKind({ id: "3d-tiles", module: TILES });
  return rt;
}

/** A host's resolver over `assets`: what it was asked, and its answers. */
function catalog(
  id: string,
  host: string,
  assets: readonly string[],
): AssetResolver & { readonly asked: AssetRef[] } {
  const asked: AssetRef[] = [];
  return {
    id,
    asked,
    accepts: (ref) => "resolver" in ref && ref.resolver === id,
    resolve(ref): Promise<ResolvedAsset> {
      asked.push(ref);
      const name = "id" in ref ? ref.id : "";
      return assets.includes(name)
        ? Promise.resolve({
            kind: "3d-tiles",
            url: new URL(`https://${host}/${name}/tileset.json`),
            credits: [],
          })
        : Promise.reject(new Error(`${id}: no ${name}`));
    },
  };
}

describe("a profile's resolvers", () => {
  it("serve the opens they are given to on one engine, the same ID in two profiles apart", async () => {
    const rt = runtime();
    const a = catalog("assets", "a.test", ["city"]);
    const b = catalog("assets", "b.test", ["city"]);
    const first: ContentProfile = { id: "first", resolvers: [a] };
    const second: ContentProfile = { id: "second", resolvers: [b] };
    const ref = { resolver: "assets", id: "city" } as const;

    const fromA = await rt.open(ref, { resolvers: first.resolvers });
    const fromB = await rt.open(ref, { resolvers: second.resolvers });

    expect(fromA.asset.url.host).toBe("a.test");
    expect(fromB.asset.url.host).toBe("b.test");
    expect(a.asked).toHaveLength(1);
    expect(b.asked).toHaveLength(1);
    // Neither was added to the engine: an open without them finds none,
    // and the engine can still take a resolver with the same ID.
    await expect(rt.open(ref)).rejects.toThrow(/no resolver accepts/);
    rt.addResolver(catalog("assets", "engine.test", ["city"]));
    expect((await rt.open(ref)).asset.url.host).toBe("engine.test");
    fromA.destroy();
    fromB.destroy();
  });

  it("are asked before the engine's, and plain URLs still resolve", async () => {
    const rt = runtime();
    const engine = catalog("assets", "engine.test", ["city"]);
    const profile = catalog("assets", "profile.test", ["city"]);
    rt.addResolver(engine);
    const ref = { resolver: "assets", id: "city" } as const;

    const opened = await rt.open(ref, { resolvers: [profile] });
    expect(opened.asset.url.host).toBe("profile.test");
    expect(engine.asked).toHaveLength(0);

    const plain = await rt.open(
      { url: "https://plain.test/x/tileset.json", kind: "3d-tiles" },
      { resolvers: [profile] },
    );
    expect(plain.asset.url.host).toBe("plain.test");
    expect(profile.asked).toHaveLength(1);
  });

  it("resolve a reference without opening it, in the same order (the Viewer's bridge until CS-554 and CS-555)", async () => {
    const rt = runtime();
    const engine = catalog("assets", "engine.test", ["terrain"]);
    const profile = catalog("assets", "profile.test", ["terrain"]);
    rt.addResolver(engine);
    const ref = { resolver: "assets", id: "terrain" } as const;
    expect((await rt.resolve(ref, { resolvers: [profile] })).url.host).toBe(
      "profile.test",
    );
    expect((await rt.resolve(ref)).url.host).toBe("engine.test");
    await expect(
      rt.resolve({ resolver: "elsewhere", id: "x" }),
    ).rejects.toThrow(/no resolver accepts/);
  });
});
