// A host's ion renewal, run against the engine and ion modules it was given
// (CS-1696): the source modules, the browser build's entries, or a build
// that holds a second copy of the engine. A fake ion answers with an asset
// token that expires after an hour, 3D Tiles content refuses an expired one
// with a 401, and the clock is faked, so no network, no wait and no real
// token. Tokens are canaries.
import { vi } from "vitest";
import type * as Engine from "../packages/core/src/index.ts";
import type * as Ion from "../packages/ion/src/index.ts";
import { tilesetsInProcess } from "./runtimeTilesets.ts";

const USER_TOKEN = "canary-ion-access-token-1696";
const R = 6_378_137;
const HOUR_MS = 60 * 60 * 1000;

/** The engine's and ion's modules as a host imports them. */
export type EngineModule = typeof Engine;
export type IonModule = typeof Ion;

interface Sent {
  readonly url: string;
  /** The `Authorization` header the request carried. */
  readonly authorization: string | undefined;
  /** The status the fake answered with. */
  status?: number;
}

export interface RenewalRun {
  /** The asset token the host got first. */
  readonly oldToken: string;
  /** The one the renewal issued. */
  readonly newToken: string;
  /** Whether the engine asked ion for a new token. */
  readonly renewed: boolean;
  /** Every request to the asset's host, in order, with its token. */
  readonly assetRequests: readonly { url: string; token: string | undefined }[];
  /** The tokens of the asset requests from the first with the new token on. */
  readonly tokensAfterRenewal: readonly string[];
  readonly afterRenewal: readonly string[];
  /** Whether the old token is on any request after that. */
  readonly oldTokenAfterRenewal: boolean;
  /**
   * Whether an asset request that met a 401 was sent again, to the same URL,
   * with the new token: renewal shown on the 401 path.
   */
  readonly retriedAfter401: boolean;
  /** Whether the tileset reached the content behind the renewal. */
  readonly loadedAll: boolean;
}

const box = [0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10];
const at = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, R, 0, 0, 1];
const external = (uri: string) => ({
  geometricError: 0,
  boundingVolume: { box },
  content: { uri },
});
const json = (value: unknown) =>
  new Response(JSON.stringify(value), {
    headers: { "Content-Type": "application/json" },
  });

/**
 * A host loads a tileset from ion with `resolveIonAsset`'s headers, an hour
 * passes, and the engine's next tile requests meet a 401. Returns what the
 * engine sent.
 */
export async function renewalScenario(
  engine: EngineModule,
  ion: IonModule,
): Promise<RenewalRun> {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  const sent: Sent[] = [];
  const expiry = new Map<string, number>();
  let issued = 0;
  const transport: Engine.FetchTransport = async (url, init) => {
    const authorization =
      new Headers(init?.headers).get("Authorization") ?? undefined;
    const record: Sent = { url: String(url), authorization };
    sent.push(record);
    const response = answer(record);
    record.status = response.status;
    return response;
  };
  const answer = ({ url, authorization }: Sent): Response => {
    const path = new URL(url);
    if (path.origin === "https://api.ion.test") {
      issued++;
      const token = `canary-asset-token-1696-${issued}`;
      expiry.set(token, Date.now() + HOUR_MS);
      return Response.json({
        type: "3DTILES",
        url: "https://assets.ion.test/4105/tileset.json?v=3",
        accessToken: token,
        attributions: [],
      });
    }
    const token = authorization?.replace(/^Bearer /, "");
    if (!token || (expiry.get(token) ?? 0) <= Date.now()) {
      return new Response("expired", { status: 401 });
    }
    switch (path.pathname) {
      case "/4105/tileset.json":
        return json({
          asset: { version: "1.1" },
          geometricError: 1e6,
          root: {
            geometricError: 1e6,
            refine: "REPLACE",
            transform: at,
            boundingVolume: { box },
            children: [external("one.json"), external("two.json")],
          },
        });
      case "/4105/one.json":
        return json({
          asset: { version: "1.1" },
          geometricError: 0,
          root: {
            geometricError: 1e6,
            refine: "REPLACE",
            boundingVolume: { box },
            children: [external("deep/three.json")],
          },
        });
      case "/4105/two.json":
      case "/4105/deep/three.json":
        return json({
          asset: { version: "1.1" },
          geometricError: 0,
          root: { geometricError: 0, boundingVolume: { box } },
        });
      default:
        return new Response("not found", { status: 404 });
    }
  };
  // A second copy of the engine has a provider of its own, which sends with
  // the global fetch: the fake answers there too, so nothing is ever real.
  vi.stubGlobal("fetch", (url: string | URL, init?: RequestInit) =>
    transport(String(url), init),
  );
  const saved = engine.FetchProvider.default;
  engine.FetchProvider.default = new engine.FetchProvider({ transport });
  const savedToken = ion.ionDefaults.accessToken;
  const savedServer = ion.ionDefaults.server;
  ion.ionDefaults.accessToken = USER_TOKEN;
  ion.ionDefaults.server = "https://api.ion.test/";
  // The fake GPU's workers never answer: the tileset JSON goes through the
  // runtime in this process, as the job would decode it (CS-1437).
  const instance = tilesetsInProcess(
    await engine.Engine.create({ limits: "adapter" }),
  );
  try {
    // The host: ion's asset, then the engine's tileset with its headers.
    const asset = await ion.resolveIonAsset(4105);
    const oldToken = asset.headers.Authorization!.replace(/^Bearer /, "");
    const tileset = await engine.Tileset3D.load(
      instance,
      instance.createWorld(),
      asset.url,
      { headers: asset.headers },
    );
    // An hour later the token has expired, and so has the cached endpoint.
    vi.advanceTimersByTime(HOUR_MS + 60_000);
    const view = {
      id: 0,
      position: new Float64Array([R + 1000, 0, 0]),
      direction: new Float64Array([-1, 0, 0]),
      cartographic: { longitude: 0, latitude: 0, height: 1000 },
      planes: new Float64Array(0),
      sseDenominator: 2 * Math.tan(Math.PI / 6),
      height: 1000,
    };
    const latest = () => `canary-asset-token-1696-${issued}`;
    const reached = () =>
      ["one.json", "two.json", "deep/three.json"].every((name) =>
        sent.some(
          (s) =>
            s.url.startsWith(`https://assets.ion.test/4105/${name}`) &&
            s.authorization === `Bearer ${latest()}`,
        ),
      );
    try {
      for (let i = 0; i < 300 && !(issued > 1 && reached()); i++) {
        tileset.update([view]);
        await new Promise((resolve) => setImmediate(resolve));
      }
    } finally {
      tileset.destroy();
    }
    const assetRequests = sent
      .filter((s) => new URL(s.url).origin === "https://assets.ion.test")
      .map((s) => ({
        url: s.url,
        token: s.authorization?.replace(/^Bearer /, ""),
      }));
    const newToken = latest();
    const first = assetRequests.findIndex((r) => r.token === newToken);
    const after = first < 0 ? [] : assetRequests.slice(first);
    return {
      oldToken,
      newToken,
      renewed: issued > 1,
      assetRequests,
      afterRenewal: after.map((r) => r.url),
      tokensAfterRenewal: [...new Set(after.map((r) => r.token ?? ""))],
      oldTokenAfterRenewal: after.some((r) => r.token === oldToken),
      retriedAfter401: sent.some(
        (s, i) =>
          s.status === 401 &&
          new URL(s.url).origin === "https://assets.ion.test" &&
          sent
            .slice(i + 1)
            .some(
              (t) =>
                t.url === s.url &&
                t.status === 200 &&
                t.authorization === `Bearer ${newToken}`,
            ),
      ),
      loadedAll: reached(),
    };
  } finally {
    instance.destroy();
    vi.unstubAllGlobals();
    engine.FetchProvider.default = saved;
    ion.ionDefaults.accessToken = savedToken;
    ion.ionDefaults.server = savedServer;
  }
}
