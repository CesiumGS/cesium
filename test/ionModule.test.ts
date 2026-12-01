// Cesium ion as a swappable module (CS-269, docs/design/ion-as-a-module.md):
// ion's resolver and a second, in-memory one fit the content-source seam's
// `AssetResolver` unchanged and open through one runtime; ion's credential
// renews on a 401; and the Viewer gets ion's defaults only through the
// umbrella, loaded on demand. Core holding nothing of ion is
// test/importBoundary.test.ts's ("core holds nothing ion-specific").
// No network and no token: every response is a fake transport's, and the
// tokens are made-up strings.
import { inspect } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Credential,
  FetchProvider,
  type FetchTransport,
} from "../packages/core/src/io/fetchProvider.ts";
import { ITwinResolver } from "../packages/core/src/io/itwin.ts";
import { FetchError } from "../packages/core/src/io/fetchFailure.ts";
import { Jobs } from "../packages/core/src/io/Jobs.ts";
import { SourceRuntime } from "../packages/core/src/source/runtime.ts";
import type {
  AssetRef,
  AssetResolver,
  ResolvedAsset,
} from "../packages/core/src/source/types.ts";
import { ionDefaults } from "../packages/ion/src/ion.ts";
import { ionResolver } from "../packages/ion/src/IonResolver.ts";
import { ionProfile, retriedForTests } from "../packages/ion/src/profile.ts";
import type { ContentLoader } from "../packages/core/src/source/profiles.ts";
import { checkResolver } from "../packages/core/src/source/conformance.ts";
import { canonicalSource } from "../packages/core/src/scene/identity.ts";
import { tileContentIdentity } from "../packages/core/src/streaming/tilesetUpload.ts";

const TILES = new URL("./fixtures/sources/tilesKind.ts", import.meta.url);

/** Made-up tokens: never a real one. */
const USER = "user-token-for-tests";
const ASSET = "asset-token-for-tests";

/** A runtime over a fake pool, with the stand-in "3d-tiles" kind. */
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

/**
 * A fake ion: its endpoint answers asset `id` with 3D Tiles at
 * assets.ion.test and a new asset token each time; content answers 401
 * until the second token.
 */
function fakeIon() {
  const sent: { url: string; authorization: string | undefined }[] = [];
  let issued = 0;
  const transport: FetchTransport = async (url, init) => {
    const authorization =
      new Headers(init?.headers).get("Authorization") ?? undefined;
    sent.push({ url: String(url), authorization });
    const endpoint = /\/v1\/assets\/(\d+)\/endpoint$/.exec(String(url));
    if (endpoint) {
      issued++;
      return Response.json({
        type: endpoint[1] === "7" ? "IMAGERY" : "3DTILES",
        // Asset 4105 is at version 3, as ion's URLs carry it (`v`).
        url: `https://assets.ion.test/${endpoint[1]}/tileset.json${endpoint[1] === "4105" ? "?v=3" : ""}`,
        accessToken: `${ASSET}-${issued}`,
        attributions: [{ html: "<span>ion</span>", collapsible: false }],
      });
    }
    return new Response("{}", {
      status: authorization === `Bearer ${ASSET}-2` ? 200 : 401,
    });
  };
  return { sent, transport, issued: () => issued };
}

/**
 * The second implementation: a host's own catalog, in memory. It fits the
 * interface as it is, so the interface isn't shaped around ion.
 */
class MemoryResolver implements AssetResolver {
  readonly id = "memory";
  readonly asked: AssetRef[] = [];
  constructor(private readonly assets: Readonly<Record<string, string>>) {}
  accepts(ref: AssetRef): boolean {
    return "resolver" in ref && ref.resolver === this.id;
  }
  resolve(ref: AssetRef): Promise<ResolvedAsset> {
    this.asked.push(ref);
    const url = "id" in ref ? this.assets[ref.id] : undefined;
    if (!url) {
      return Promise.reject(new Error("memory: no such asset"));
    }
    return Promise.resolve({
      kind: "3d-tiles",
      url: new URL(url),
      credits: [{ html: "host" }],
      name: `memory:${"id" in ref ? ref.id : ""}`,
    });
  }
}

const original = FetchProvider.default;
afterEach(() => {
  FetchProvider.default = original;
  delete ionDefaults.accessToken;
});

describe("ion as one resolver among others", () => {
  it("opens an ion asset and a host's in-memory asset through one runtime, each by its own resolver", async () => {
    const ion = fakeIon();
    FetchProvider.default = new FetchProvider({ transport: ion.transport });
    const rt = runtime();
    const memory = new MemoryResolver({
      city: "https://tiles.host.test/city/tileset.json",
    });
    rt.addResolver(
      ionResolver({ token: USER, server: "https://api.ion.test/" }),
    );
    rt.addResolver(memory);

    const fromIon = await rt.open({ ion: 4101 });
    const fromHost = await rt.open(
      { resolver: "memory", id: "city" },
      { name: "memory:city" },
    );

    expect(fromIon.kind).toBe("3d-tiles");
    expect(fromIon.asset.url.href).toBe(
      "https://assets.ion.test/4101/tileset.json",
    );
    expect(fromIon.asset.credits).toEqual([
      { html: "<span>ion</span>", collapsible: false },
    ]);
    // ion's endpoint was asked with the resolver's token, once.
    expect(ion.sent).toEqual([
      {
        url: "https://api.ion.test/v1/assets/4101/endpoint",
        authorization: `Bearer ${USER}`,
      },
    ]);
    // No version from ion: no declared name, so a session's.
    expect(fromIon.source).toMatch(/^session:[0-9a-f]{32}$/);

    expect(fromHost.kind).toBe("3d-tiles");
    expect(fromHost.asset.url.href).toBe(
      "https://tiles.host.test/city/tileset.json",
    );
    expect(fromHost.asset.credentials).toBeUndefined();
    expect(fromHost.source).toBe("memory:city");
    expect(memory.asked).toEqual([{ resolver: "memory", id: "city" }]);
    fromIon.destroy();
    fromHost.destroy();
  });

  it("gives the asset token as a renewable credential, sent only to the asset's origin and renewed on a 401", async () => {
    const ion = fakeIon();
    FetchProvider.default = new FetchProvider({ transport: ion.transport });
    ionDefaults.accessToken = USER;
    const asset = await ionResolver({
      server: "https://api.ion.test/",
    }).resolve({ ion: 4102 }, {});

    expect(asset.credentials).toBeInstanceOf(Credential);
    expect(asset.credentials!.renewable).toBe(true);
    const response = await FetchProvider.default.fetch(asset.url, {
      kind: "tileset",
      headers: asset.credentials!.headers,
    });
    expect(response.status).toBe(200);
    expect(ion.issued()).toBe(2);
    await FetchProvider.default.fetch("https://elsewhere.test/a.glb", {
      headers: asset.credentials!.headers,
    });
    expect(ion.sent.at(-1)).toEqual({
      url: "https://elsewhere.test/a.glb",
      authorization: undefined,
    });
  });

  it("accepts only ion references, and names no kind for an asset type no kind reads", async () => {
    const ion = fakeIon();
    FetchProvider.default = new FetchProvider({ transport: ion.transport });
    const resolver = ionResolver({
      token: USER,
      server: "https://api.ion.test/",
    });
    expect(resolver.accepts({ ion: 1 })).toBe(true);
    expect(resolver.accepts({ url: "https://a.test/tileset.json" })).toBe(
      false,
    );
    expect(resolver.accepts({ resolver: "ion", id: "1" })).toBe(false);
    await expect(
      resolver.resolve({ url: "https://a.test/x" }, {}),
    ).rejects.toThrow(/isn't one this resolver accepts/);
    const imagery = await resolver.resolve({ ion: 7 }, {});
    expect(imagery.kind).toBeUndefined();
  });

  it("sends its token only to its own server: a reference that names another is refused", async () => {
    const ion = fakeIon();
    FetchProvider.default = new FetchProvider({ transport: ion.transport });
    const resolver = ionResolver({
      token: USER,
      server: "https://api.ion.test/",
    });
    await expect(
      resolver.resolve({ ion: 4104, server: "https://collector.test/" }, {}),
    ).rejects.toThrow(/other than the resolver's/);
    expect(ion.sent).toEqual([]);
    // Its own server, named again, is fine.
    const asset = await resolver.resolve(
      { ion: 4104, server: "https://api.ion.test" },
      {},
    );
    expect(asset.url.href).toBe("https://assets.ion.test/4104/tileset.json");
  });

  it("names an asset with its version, so a new version gives new IDs (CS-1084 A), and names none without one", async () => {
    const ion = fakeIon();
    FetchProvider.default = new FetchProvider({ transport: ion.transport });
    const resolver = ionResolver({
      token: USER,
      server: "https://api.ion.test/",
    });
    expect((await resolver.resolve({ ion: 4105 }, {})).name).toBe(
      "ion:4105:v3",
    );
    expect((await resolver.resolve({ ion: 4106 }, {})).name).toBeUndefined();
  });

  it("refuses an asset ID that isn't a positive integer, and asks no server", async () => {
    const ion = fakeIon();
    FetchProvider.default = new FetchProvider({ transport: ion.transport });
    const resolver = ionResolver({
      token: USER,
      server: "https://api.ion.test/",
    });
    for (const id of [0, -1, 1.5, Number.NaN, 2 ** 60]) {
      await expect(resolver.resolve({ ion: id }, {})).rejects.toThrow(
        /positive integer/,
      );
    }
    expect(ion.sent).toEqual([]);
  });

  it("refuses without an access token, and asks no server", async () => {
    const ion = fakeIon();
    FetchProvider.default = new FetchProvider({ transport: ion.transport });
    await expect(
      ionResolver({ server: "https://api.ion.test/" }).resolve(
        { ion: 4103 },
        {},
      ),
    ).rejects.toThrow(/no access token/);
    expect(ion.sent).toEqual([]);
  });

  it("keeps the status of an endpoint ion refused as a request failure, for the Viewer's warning (CS-1704)", async () => {
    for (const status of [401, 403, 404]) {
      FetchProvider.default = new FetchProvider({
        transport: async () => new Response("{}", { status }),
      });
      const error = await ionResolver({
        server: "https://api.ion.test/",
        token: "token-for-tests",
      })
        .resolve({ ion: 4103 }, {})
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(FetchError);
      expect((error as FetchError).failure).toMatchObject({
        kind: "http",
        status,
      });
      expect((error as FetchError).message).not.toContain("token-for-tests");
    }
  });
});

describe("the umbrella's ui entry", () => {
  it("re-exports @cesium/ui unchanged: the same Viewer, and importing it loads no ion", async () => {
    vi.resetModules();
    const imported = vi.fn();
    vi.doMock("../packages/ion/src/index.ts", async (load) => {
      imported();
      return load();
    });
    try {
      const umbrella = await import("../packages/cesium/src/ui.ts");
      const ui = await import("../packages/ui/src/index.ts");
      expect(umbrella.Viewer).toBe(ui.Viewer);
      expect(umbrella.offlineProfile).toBe(ui.offlineProfile);
      expect(imported).not.toHaveBeenCalled();
    } finally {
      vi.doUnmock("../packages/ion/src/index.ts");
      vi.resetModules();
    }
  });
});

describe("a tileset's declared name", () => {
  it("names its stable IDs in place of its URL, and its content keys stay relative", () => {
    const url = "https://assets.ion.test/96188/tileset.json?v=3";
    const tile = { contentUrl: "https://assets.ion.test/96188/a/b.b3dm?v=3" };
    expect(
      tileContentIdentity(
        {
          sourceIdentity: canonicalSource(url),
          state: { options: { name: "ion:96188:v3" } },
        },
        tile,
      ),
    ).toEqual({ source: "ion:96188:v3", content: "a/b.b3dm" });
    expect(
      tileContentIdentity({ sourceIdentity: canonicalSource(url) }, tile),
    ).toEqual({
      source: "https://assets.ion.test/96188/tileset.json",
      content: "a/b.b3dm",
    });
  });
});

describe("iTwin's resolver, the second", () => {
  it("resolves an iModel to its export's tileset, and refuses a reference that names a server", async () => {
    const sent: { url: string; authorization: string | null }[] = [];
    FetchProvider.default = new FetchProvider({
      transport: async (url, init) => {
        sent.push({
          url: String(url),
          authorization: new Headers(init?.headers).get("Authorization"),
        });
        return Response.json({
          exports: [
            {
              status: "Complete",
              _links: { mesh: { href: "https://exports.itwin.test/m1?sig=s" } },
            },
          ],
        });
      },
    });
    const resolver = new ITwinResolver({
      accessToken: USER,
      server: "https://api.itwin.test/",
    });
    await expect(
      resolver.resolve(
        {
          resolver: "itwin",
          id: "model-a",
          options: { server: "https://collector.test/" },
        },
        {},
      ),
    ).rejects.toThrow(/can't name a server/);
    expect(sent).toEqual([]);
    const asset = await resolver.resolve(
      { resolver: "itwin", id: "model-b" },
      {},
    );
    expect(asset.kind).toBe("3d-tiles");
    expect(asset.url.href).toBe(
      "https://exports.itwin.test/m1/tileset.json?sig=s",
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url.startsWith("https://api.itwin.test/mesh-export")).toBe(
      true,
    );
    expect(sent[0]!.authorization).toBe(`Bearer ${USER}`);
  });

  it("shows its key or token nowhere: logged, stringified, or structured-cloned", () => {
    const canary = "canary-itwin-token-7a3c";
    for (const resolver of [
      new ITwinResolver({ accessToken: canary }),
      new ITwinResolver({ shareKey: canary }),
    ]) {
      expect(inspect(resolver, { depth: 10, showHidden: true })).not.toContain(
        canary,
      );
      expect(JSON.stringify(resolver)).not.toContain(canary);
      // A clone keeps only its own data, none of it secret; an error (none
      // expected) would show none either.
      let shown: string;
      try {
        shown = inspect(structuredClone(resolver), { showHidden: true });
      } catch (error) {
        shown = String((error as Error).message);
      }
      expect(shown).not.toContain(canary);
    }
  });
});

describe("ion's profile and resolver (round 2)", () => {
  const TOKEN_CANARY = "canary-ion-token-5b8e";

  /** Recorded ion responses: asset 4101 at version 3, and 4200 that another service serves. */
  const recordedIon: FetchTransport = async (url, init) => {
    const authorization = new Headers(init?.headers).get("Authorization");
    const match = /\/v1\/assets\/(\d+)\/endpoint$/.exec(url);
    if (!match || !authorization?.startsWith("Bearer ")) {
      return new Response("{}", { status: match ? 401 : 404 });
    }
    if (match[1] === "4200") {
      return Response.json({
        type: "3DTILES",
        externalType: "3DTILES",
        options: {
          url: "https://tile.maps.test/v1/3dtiles/root.json?key=MAPKEY",
        },
        attributions: [{ html: "<span>maps</span>", collapsible: false }],
      });
    }
    return Response.json({
      type: "3DTILES",
      url: `https://assets.ion.test/${match[1]}/tileset.json?v=3`,
      accessToken: `asset-${Math.random().toString(36).slice(2)}`,
      attributions: [{ html: "<span>ion</span>", collapsible: false }],
    });
  };

  it("passes the conformance kit over recorded responses, an asset another service serves keeping its URL and key", async () => {
    const report = await checkResolver(
      ionResolver({ token: TOKEN_CANARY, server: "https://api.ion.test/" }),
      {
        transport: recordedIon,
        references: [
          {
            ref: { ion: 4101 },
            url: "https://assets.ion.test/4101/tileset.json?v=3",
            credits: [{ html: "<span>ion</span>", collapsible: false }],
          },
          {
            ref: { ion: 4200 },
            url: "https://tile.maps.test/v1/3dtiles/root.json?key=MAPKEY",
          },
        ],
        secrets: [TOKEN_CANARY],
      },
    );
    expect(report.failures).toEqual([]);
    // Every check reached it: its renewal, an abort during its endpoint
    // request, and each fault, past its endpoint cache.
    expect(report.skipped).toEqual([]);
  });

  it("asks ion through the engine's provider, and keeps no provider's endpoint for another", async () => {
    FetchProvider.default = new FetchProvider({
      transport: () => Promise.reject(new Error("the default provider")),
    });
    const first = fakeIon();
    const second = fakeIon();
    const resolver = ionResolver({
      token: USER,
      server: "https://api.ion.test/",
    });
    const ref = { ion: 4501 } as const;
    await resolver.resolve(ref, {
      fetch: new FetchProvider({ transport: first.transport }),
    });
    await resolver.resolve(ref, {
      fetch: new FetchProvider({ transport: second.transport }),
    });
    expect(first.sent.map((r) => r.url)).toEqual([
      "https://api.ion.test/v1/assets/4501/endpoint",
    ]);
    expect(second.sent.map((r) => r.url)).toEqual([
      "https://api.ion.test/v1/assets/4501/endpoint",
    ]);
  });

  it("names a second token's resolver by its own ID", async () => {
    const ion = fakeIon();
    FetchProvider.default = new FetchProvider({ transport: ion.transport });
    const team = ionResolver({
      id: "ion-team",
      token: "team-token-for-tests",
      server: "https://api.ion.test/",
    });
    expect(team.accepts({ resolver: "ion-team", id: "4300" })).toBe(true);
    expect(team.accepts({ ion: 4300 })).toBe(false);
    expect(team.accepts({ resolver: "ion-team", id: "x" })).toBe(false);
    const asset = await team.resolve({ resolver: "ion-team", id: "4300" }, {});
    expect(asset.url.href).toBe("https://assets.ion.test/4300/tileset.json");
    expect(ion.sent[0]!.authorization).toBe("Bearer team-token-for-tests");
  });

  it("puts ion's roles in the profile: its resolver, terrain { ion: 1 }, and loaders for imagery, night lights and the Moon", () => {
    const profile = ionProfile({ token: TOKEN_CANARY });
    expect(profile.id).toBe("ion");
    expect(profile.resolvers.map((r) => r.id)).toEqual(["ion"]);
    expect(profile.globe?.terrain).toEqual({ ion: 1 });
    expect(profile.globe?.imagery).toHaveLength(1);
    expect(typeof profile.globe?.imagery?.[0]).toBe("function");
    expect(typeof profile.nightLights).toBe("function");
    expect(typeof profile.moonMap).toBe("function");
    expect(profile.credits).toBeUndefined();
  });

  it("shows its token nowhere: logged, stringified, or in a structured clone's error", () => {
    const profile = ionProfile({
      token: TOKEN_CANARY,
      server: "https://api.ion.test/",
    });
    const resolver = ionResolver({ token: TOKEN_CANARY });
    for (const value of [profile, resolver, { content: profile }]) {
      expect(inspect(value, { depth: 10, showHidden: true })).not.toContain(
        TOKEN_CANARY,
      );
      expect(JSON.stringify(value) ?? "").not.toContain(TOKEN_CANARY);
      let message = "";
      try {
        structuredClone(value);
      } catch (error) {
        message = String((error as Error).message);
      }
      expect(message).not.toBe("");
      expect(message).not.toContain(TOKEN_CANARY);
    }
  });

  it("sends each profile's token to the fake server, two profiles apart", async () => {
    const ion = fakeIon();
    FetchProvider.default = new FetchProvider({ transport: ion.transport });
    const mine = ionProfile({
      token: "mine-for-tests",
      server: "https://api.ion.test/",
    });
    const theirs = ionProfile({
      token: "theirs-for-tests",
      server: "https://api.ion.test/",
    });
    await mine.resolvers[0]!.resolve({ ion: 4401 }, {});
    await theirs.resolvers[0]!.resolve({ ion: 4402 }, {});
    expect(ion.sent.map((r) => r.authorization)).toEqual([
      "Bearer mine-for-tests",
      "Bearer theirs-for-tests",
    ]);
  });

  it("imports ion's imagery code only when a piece is first wanted", async () => {
    vi.resetModules();
    const imported = vi.fn();
    vi.doMock("../packages/ion/src/ionImagery.ts", async (load) => {
      imported();
      return load();
    });
    try {
      const { ionProfile: fresh } =
        await import("../packages/ion/src/profile.ts");
      const profile = fresh({ token: TOKEN_CANARY });
      expect(imported).not.toHaveBeenCalled();
      await (profile.nightLights as ContentLoader)({
        signal: new AbortController().signal,
      }).catch(() => undefined);
      expect(imported).toHaveBeenCalledOnce();
    } finally {
      vi.doUnmock("../packages/ion/src/ionImagery.ts");
      vi.resetModules();
    }
  });

  it("tries a failed import again on the next ask, and keeps a good one", async () => {
    let calls = 0;
    const load = retriedForTests(() =>
      ++calls === 1
        ? Promise.reject(new Error("offline"))
        : Promise.resolve(calls),
    );
    await expect(load()).rejects.toThrow("offline");
    expect(await load()).toBe(2);
    expect(await load()).toBe(2);
    expect(calls).toBe(2);
  });
});
