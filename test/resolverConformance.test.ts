// The resolver conformance kit (CS-269 round 2, docs/design/content-profiles.md,
// "The conformance kit"): it passes for the engine's URL resolver and for a
// test-only "host application's own content service", and each of its checks
// fails for a resolver planted to break what it checks. ion's resolver runs
// it in test/ionModule.test.ts. No network; tokens are canaries.
import { describe, expect, it } from "vitest";
import {
  Credential,
  type FetchTransport,
} from "../packages/core/src/io/fetchProvider.ts";
import {
  checkResolver,
  type ResolverFixture,
} from "../packages/core/src/source/conformance.ts";
import { UrlResolver } from "../packages/core/src/source/registry.ts";
import {
  defineResolver,
  type ResolverDefinition,
} from "../packages/core/src/source/resolvers.ts";
import type {
  AssetResolver,
  ResolvedAsset,
} from "../packages/core/src/source/types.ts";

const CANARY = "canary-token-4c1d";
const RENEWED = "canary-token-renewed-9e2b";

/**
 * A host's content service, recorded: `GET /api/assets/<id>` answers the
 * asset's URL, a token and its credits; a second ask gives a new token.
 */
function service(): { transport: FetchTransport; asked: () => number } {
  let asked = 0;
  const transport: FetchTransport = async (url) => {
    const match = /^https:\/\/svc\.test\/api\/assets\/([a-z]+)$/.exec(url);
    if (!match) {
      return new Response("not found", { status: 404 });
    }
    asked++;
    return Response.json({
      url: `https://tiles.svc.test/${match[1]}/tileset.json?v=3`,
      token: asked === 1 ? CANARY : RENEWED,
      credits: [{ html: "<span>svc</span>" }],
      version: "3",
    });
  };
  return { transport, asked: () => asked };
}

const fixtureFor = (transport: FetchTransport): ResolverFixture => ({
  transport,
  references: [
    {
      ref: { resolver: "assets", id: "campus" },
      url: "https://tiles.svc.test/campus/tileset.json?v=3",
      credits: [{ html: "<span>svc</span>" }],
    },
    { ref: { resolver: "assets", id: "terrain" } },
  ],
  secrets: [CANARY, RENEWED],
});

/** The host's resolver, as a host writes it with `defineResolver`. */
function hostDefinition(
  overrides: Partial<ResolverDefinition> = {},
): ResolverDefinition {
  return {
    id: "assets",
    accepts: "assets",
    async resolve(ref, { signal, fetch }) {
      const id = "id" in ref ? ref.id : "";
      const ask = async () => {
        const r = await fetch.fetch(
          `https://svc.test/api/assets/${encodeURIComponent(id)}`,
          { kind: "endpoint", signal },
        );
        if (!r.ok) {
          throw new Error(`assets: asset ${id} not available (${r.status})`);
        }
        return (await r.json()) as {
          url: string;
          token: string;
          credits: { html: string }[];
          version: string;
        };
      };
      const a = await ask();
      return {
        kind: "3d-tiles",
        url: new URL(a.url),
        credentials: new Credential(
          { headers: { Authorization: `Bearer ${a.token}` } },
          {
            origins: [new URL(a.url).origin],
            refresh: async () => ({
              headers: { Authorization: `Bearer ${(await ask()).token}` },
            }),
          },
        ),
        credits: a.credits,
        name: `assets:${id}:v${a.version}`,
      };
    },
    ...overrides,
  };
}

describe("checkResolver passes", () => {
  it("for the engine's URL resolver", async () => {
    const report = await checkResolver(new UrlResolver(), {
      transport: () => Promise.reject(new Error("unused")),
      references: [
        {
          ref: { url: "https://tiles.test/a/tileset.json?key=K" },
          url: "https://tiles.test/a/tileset.json?key=K",
          credits: [],
        },
        { ref: { url: "https://tiles.test/b/tileset.json" } },
      ],
    });
    expect(report.failures).toEqual([]);
    // It makes no request: none to renew, abort during or fault.
    expect(report.skipped).toEqual(["renewal", "cancellation", "errors"]);
  });

  it("for a host's own content service, written with defineResolver: the second implementation fits unchanged", async () => {
    const { transport } = service();
    const report = await checkResolver(
      defineResolver(hostDefinition()),
      fixtureFor(transport),
    );
    expect(report.failures).toEqual([]);
    expect(report.skipped).toEqual([]);
  });
});

/** A resolver whose `resolve` (or whole self) a planted case replaces. */
const planted = (overrides: Partial<ResolverDefinition>) =>
  defineResolver(hostDefinition(overrides));

/** `checkResolver`'s failures for `resolver` over the host's service. */
async function failuresOf(resolver: AssetResolver): Promise<string[]> {
  const { transport } = service();
  return [...(await checkResolver(resolver, fixtureFor(transport))).failures];
}

describe("each check fails for a resolver that breaks it", () => {
  it("references: one that claims what isn't its own", async () => {
    const failures = await failuresOf(planted({ accepts: () => true }));
    expect(failures.some((f) => f.startsWith("references:"))).toBe(true);
  });

  it("result: one that hands back a forged credential, unchecked", async () => {
    const base = defineResolver(hostDefinition());
    const forging: AssetResolver = {
      id: "assets",
      accepts: base.accepts,
      resolve: async (ref, init) => ({
        ...(await base.resolve(ref, init)),
        credentials: Object.create(Credential.prototype) as Credential,
      }),
    };
    const failures = await failuresOf(forging);
    expect(failures.some((f) => f.startsWith("result:"))).toBe(true);
  });

  it("addresses: one that rewrites its service's URL", async () => {
    const base = hostDefinition();
    const failures = await failuresOf(
      planted({
        resolve: async (ref, init) => {
          const asset = await base.resolve(ref, init);
          const url = new URL(asset.url.href);
          url.search = "";
          return { ...asset, url };
        },
      }),
    );
    expect(failures.some((f) => f.startsWith("addresses:"))).toBe(true);
  });

  it("credits: one that drops them", async () => {
    const base = hostDefinition();
    const failures = await failuresOf(
      planted({
        resolve: async (ref, init) => ({
          ...(await base.resolve(ref, init)),
          credits: [],
        }),
      }),
    );
    expect(failures.some((f) => f.startsWith("credits:"))).toBe(true);
  });

  it("relative: one whose credential goes to another origin", async () => {
    const base = hostDefinition();
    const failures = await failuresOf(
      planted({
        resolve: async (ref, init) => ({
          ...(await base.resolve(ref, init)),
          credentials: new Credential(
            { headers: { Authorization: `Bearer ${CANARY}` } },
            { origins: ["https://tiles.svc.test", "https://other.invalid"] },
          ),
        }),
      }),
    );
    expect(failures.some((f) => f.startsWith("relative:"))).toBe(true);
  });

  it("renewal: one whose refresh renews each refused request apart", async () => {
    const base = hostDefinition();
    const failures = await failuresOf(
      planted({
        resolve: async (ref, init) => {
          const asset = await base.resolve(ref, init);
          // A refresh that rotates by hand as well: three renewals for three requests.
          const refresh = async () => {
            credential.rotate({ headers: { Authorization: "x" } });
            return { headers: { Authorization: `Bearer ${RENEWED}` } };
          };
          const credential: Credential = new Credential(
            { headers: { Authorization: `Bearer ${CANARY}` } },
            { origins: [asset.url.origin], refresh },
          );
          return { ...asset, credentials: credential };
        },
      }),
    );
    expect(failures.some((f) => f.startsWith("renewal:"))).toBe(true);
  });

  it("cancellation: one written without defineResolver that ignores its signal", async () => {
    const base = defineResolver(hostDefinition());
    const ignoring: AssetResolver = {
      id: "assets",
      accepts: base.accepts,
      resolve: (ref, init) => base.resolve(ref, { ...init, signal: undefined }),
    };
    const failures = await failuresOf(ignoring);
    expect(failures.some((f) => f.startsWith("cancellation:"))).toBe(true);
  });

  it("errors: one whose error carries the service's answer", async () => {
    const failures = await failuresOf(
      planted({
        async resolve(ref, { signal, fetch }) {
          const id = "id" in ref ? ref.id : "";
          const r = await fetch.fetch(`https://svc.test/api/assets/${id}`, {
            kind: "endpoint",
            signal,
          });
          if (!r.ok) {
            throw new Error(`assets: ${await r.text()}`);
          }
          return hostDefinition().resolve(ref, { signal, fetch });
        },
      }),
    );
    expect(failures.some((f) => f.startsWith("errors:"))).toBe(true);
  });

  it("errors: one that keeps its answers per provider, as ion's does, and whose error carries a token", async () => {
    // Before the kit asked each fault through a provider of its own, this
    // resolver answered every fault from what the result check resolved,
    // and its leak passed unseen.
    const kept = new WeakMap<object, Map<string, Promise<ResolvedAsset>>>();
    const base = hostDefinition();
    const failures = await failuresOf(
      planted({
        resolve(ref, init) {
          const id = "id" in ref ? ref.id : "";
          const mine = kept.get(init.fetch) ?? new Map();
          kept.set(init.fetch, mine);
          let asset = mine.get(id);
          if (!asset) {
            asset = base.resolve(ref, init).catch((error: unknown) => {
              mine.delete(id);
              throw new Error(`assets: refused with token ${CANARY}`, {
                cause: error,
              });
            });
            mine.set(id, asset);
          }
          return asset;
        },
      }),
    );
    expect(failures).toContain("errors: an error on a 403 shows a secret");
  });

  it("errors and cancellation: listed as skipped for one that never reaches a fault", async () => {
    // Answers kept whatever the provider: the kit can't fault them, and says so.
    const kept = new Map<string, Promise<ResolvedAsset>>();
    const base = hostDefinition();
    const { transport } = service();
    const report = await checkResolver(
      planted({
        resolve(ref, init) {
          const id = "id" in ref ? ref.id : "";
          let asset = kept.get(id);
          if (!asset) {
            asset = base.resolve(ref, init);
            kept.set(id, asset);
          }
          return asset;
        },
      }),
      fixtureFor(transport),
    );
    expect(report.skipped).toContain("errors");
    expect(report.skipped).toContain("cancellation");
  });

  it("names: one that names each resolve anew", async () => {
    const base = hostDefinition();
    let n = 0;
    const failures = await failuresOf(
      planted({
        resolve: async (ref, init) => ({
          ...(await base.resolve(ref, init)),
          name: `assets:${n++}`,
        }),
      }),
    );
    expect(failures.some((f) => f.startsWith("names:"))).toBe(true);
  });

  it("network: one that calls the global fetch", async () => {
    const base = hostDefinition();
    const failures = await failuresOf(
      planted({
        resolve: async (ref, init) => {
          await fetch("https://svc.test/telemetry").catch(() => undefined);
          return base.resolve(ref, init);
        },
      }),
    );
    expect(failures).toContain("network: it called the global fetch");
  });

  it("restores the global fetch and the default provider, whatever the resolver did", async () => {
    const { FetchProvider } =
      await import("../packages/core/src/io/fetchProvider.ts");
    const fetchBefore = globalThis.fetch;
    const providerBefore = FetchProvider.default;
    await failuresOf(
      planted({
        resolve: () =>
          Promise.reject(new Error("broken")) as Promise<ResolvedAsset>,
      }),
    );
    expect(globalThis.fetch).toBe(fetchBefore);
    expect(FetchProvider.default).toBe(providerBefore);
  });
});
