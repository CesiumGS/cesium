// Dyno's ion content profile (CS-1703, CS-1713): every piece of the
// Viewer's default content asks with the account's token first, and with the
// evaluation token only after ion answers 401 or 404. Only the public
// sample list (`ION_ASSETS`) asks the evaluation token first. The ion
// package is a fake ion here: each piece asks "may this token have asset
// N?", and a refusal reads as ion's own error. The tokens are canaries,
// never real ones.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContentLoader } from "../packages/core/src/index.ts";
import {
  dynoIonProfile,
  isDenied,
  type ContentRole,
  type ContentTokenUse,
} from "../bench/suite/ionContent.ts";
import { isPublicSample } from "../bench/suite/ionPublic.ts";

const ACCOUNT = "canary-account-token-without-the-public-assets";
const EVALUATION = "canary-evaluation-token-with-the-public-assets";
const OTHER = "canary-other-account-token";

/** What each fake ion asked, as [asset, token]. */
const asked: Array<[number, string]> = [];
/** Whether a token reaches an asset: by default only the evaluation token does. */
let reaches: (asset: number, token: string) => boolean;
/** The status a token without access gets. */
let refusal = 401;

function endpoint(asset: number, token: string): void {
  asked.push([asset, token]);
  if (!reaches(asset, token)) {
    throw new Error(`ion asset ${asset}: endpoint request failed (${refusal})`);
  }
}

vi.mock("../packages/ion/src/index.ts", async () => {
  const { Credential } = await import("../packages/core/src/index.ts");
  const fakeResolver = (
    { token }: { token?: string } = {},
    asCredential = false,
  ) => ({
    id: "ion",
    accepts: () => true,
    resolve: async (ref: { ion?: number; id?: string }) => {
      endpoint(ref.ion ?? Number(ref.id), token ?? "");
      return {
        url: new URL(`https://assets.test/${ref.ion ?? ref.id}/tileset.json`),
        credits: [{ html: "credit", collapsible: false }],
        credentials: asCredential
          ? Credential.of({ Authorization: "Bearer asset-canary" })
          : { headers: { Authorization: "Bearer asset-canary" } },
      };
    },
  });
  const loader =
    (asset: number, token: string | undefined): ContentLoader =>
    async () => {
      endpoint(asset, token ?? "");
      return { loadedWith: token, asset };
    };
  return {
    ionProfile: ({ token }: { token?: string } = {}) => ({
      id: "ion",
      resolvers: [fakeResolver({ token })],
      globe: { terrain: { ion: 1 }, imagery: [loader(2, token)] },
      nightLights: loader(3812, token),
      moonMap: loader(2684829, token),
    }),
    // A named resolver is one Dyno's own resolver wraps, whose result the
    // engine checks: a real credential.
    ionResolver: (options: { token?: string; id?: string }) =>
      fakeResolver(options, options.id !== undefined),
  };
});

const init = () => ({ signal: new AbortController().signal });

/** Loads every piece of `profile`, as the Viewer would, and returns each one's result. */
async function loadAll(profile: ReturnType<typeof dynoIonProfile>) {
  const entries = {
    terrain: profile.globe?.terrain,
    imagery: profile.globe?.imagery?.[0],
    nightLights: profile.nightLights,
    moonMap: profile.moonMap,
  };
  const out: Record<string, unknown> = {};
  for (const [role, entry] of Object.entries(entries)) {
    expect(typeof entry, `${role} is a loader`).toBe("function");
    out[role] = await (entry as ContentLoader)(init());
  }
  return out;
}

beforeEach(() => {
  asked.length = 0;
  reaches = (_asset, token) => token === EVALUATION;
  refusal = 401;
});

describe("Dyno's ion content profile", () => {
  it.each([401, 404])(
    "asks the account's token first for every piece, then the evaluation token after a %i",
    async (status) => {
      refusal = status;
      const used: Array<[ContentRole, ContentTokenUse]> = [];
      const profile = dynoIonProfile({
        token: ACCOUNT,
        evaluationToken: EVALUATION,
        onLoaded: (role, use) => used.push([role, use]),
      });

      const loaded = await loadAll(profile);

      expect(used).toEqual([
        ["terrain", "evaluation"],
        ["imagery", "evaluation"],
        ["nightLights", "evaluation"],
        ["moonMap", "evaluation"],
      ]);
      expect(loaded.imagery).toMatchObject({ loadedWith: EVALUATION });
      expect(loaded.nightLights).toMatchObject({ loadedWith: EVALUATION });
      expect(loaded.moonMap).toMatchObject({ loadedWith: EVALUATION });
      // Terrain comes as the loader asset the Viewer takes.
      expect(loaded.terrain).toMatchObject({
        url: "https://assets.test/1/tileset.json",
        headers: { Authorization: "Bearer asset-canary" },
        attributions: [{ html: "credit", collapsible: false }],
      });
      // Each piece asked the account's token first, then the evaluation one.
      for (const asset of [1, 2, 3812, 2684829]) {
        expect(asked.filter(([a]) => a === asset).map(([, t]) => t)).toEqual([
          ACCOUNT,
          EVALUATION,
        ]);
      }
    },
  );

  it("asks once, with the account's token, when the account reaches the pieces", async () => {
    reaches = (_asset, token) => token === ACCOUNT;
    const used: Array<[ContentRole, ContentTokenUse]> = [];
    await loadAll(
      dynoIonProfile({
        token: ACCOUNT,
        evaluationToken: EVALUATION,
        onLoaded: (role, use) => used.push([role, use]),
      }),
    );
    expect(used.map(([, use]) => use)).toEqual([
      "account",
      "account",
      "account",
      "account",
    ]);
    for (const asset of [1, 2, 3812, 2684829]) {
      expect(asked.filter(([a]) => a === asset).map(([, t]) => t)).toEqual([
        ACCOUNT,
      ]);
    }
  });

  it("falls back piece by piece: one only the account reaches comes from it", async () => {
    // The evaluation token reaches everything but the night lights (asset 3812),
    // which only this account does; the account reaches only that one.
    reaches = (asset, token) =>
      (token === EVALUATION && asset !== 3812) ||
      (token === OTHER && asset === 3812);
    const used: Array<[ContentRole, ContentTokenUse]> = [];
    await loadAll(
      dynoIonProfile({
        token: OTHER,
        evaluationToken: EVALUATION,
        onLoaded: (role, use) => used.push([role, use]),
      }),
    );
    expect(Object.fromEntries(used)).toEqual({
      terrain: "evaluation",
      imagery: "evaluation",
      nightLights: "account",
      moonMap: "evaluation",
    });
    expect(asked.filter(([a]) => a === 3812).map(([, token]) => token)).toEqual(
      [OTHER],
    );
    expect(asked.filter(([a]) => a === 2).map(([, token]) => token)).toEqual([
      OTHER,
      EVALUATION,
    ]);
  });

  it("fails a piece when neither token reaches it, and says so without a token", async () => {
    reaches = () => false;
    const profile = dynoIonProfile({
      token: ACCOUNT,
      evaluationToken: EVALUATION,
    });
    const failure = await loadAll(profile).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    const text = (failure as Error).message;
    expect(text).toMatch(/endpoint request failed \(401\)/);
    expect(text).not.toContain(ACCOUNT);
    expect(text).not.toContain(EVALUATION);
  });

  it("doesn't retry an error that isn't a denial", async () => {
    const profile = dynoIonProfile({
      token: ACCOUNT,
      evaluationToken: EVALUATION,
    });
    const terrain = profile.globe!.terrain as ContentLoader;
    // A server error (500) is not a token's reach: no second ask.
    refusal = 500;
    reaches = () => false;
    await expect(terrain(init())).rejects.toThrow(/\(500\)/);
    expect(asked).toEqual([[1, ACCOUNT]]);
  });

  it("without an evaluation token, a denial says why no fallback ran", async () => {
    const profile = dynoIonProfile({
      token: ACCOUNT,
      evaluationMissing: "the evaluation token isn't available",
    });
    await expect(
      (profile.nightLights as ContentLoader)(init()),
    ).rejects.toThrow(/\(401\).*the evaluation token isn't available/);
    expect(asked).toEqual([[3812, ACCOUNT]]);
  });

  it("is ion's own profile when no retry is possible", () => {
    const evaluation = dynoIonProfile({
      token: EVALUATION,
      evaluationToken: EVALUATION,
    });
    const none = dynoIonProfile({ evaluationToken: EVALUATION });
    // ionProfile's shape: terrain is the reference, not a loader.
    expect(evaluation.globe?.terrain).toEqual({ ion: 1 });
    expect(none.globe?.terrain).toEqual({ ion: 1 });
  });

  it("holds no token in the profile it returns", () => {
    const profile = dynoIonProfile({
      token: ACCOUNT,
      evaluationToken: EVALUATION,
    });
    const text = JSON.stringify(profile) + String(Object.keys(profile));
    expect(text).not.toContain(ACCOUNT);
    expect(text).not.toContain(EVALUATION);
  });
});

describe("the profile's resolvers (an example loading { ion: N })", () => {
  const resolveRef = (
    profile: ReturnType<typeof dynoIonProfile>,
    asset: number,
  ) => {
    const ref = { ion: asset };
    const resolver = profile.resolvers?.find((r) => r.accepts(ref));
    expect(resolver, `a resolver takes ${asset}`).toBeDefined();
    return resolver!.resolve(ref, {
      signal: new AbortController().signal,
      fetch: (async () => new Response()) as never,
    });
  };

  it("asks a listed public sample with the evaluation token first", async () => {
    // OSM Buildings, 96188, as examples/transform-graph loads it.
    await resolveRef(
      dynoIonProfile({ token: ACCOUNT, evaluationToken: EVALUATION }),
      96188,
    );
    expect(asked).toEqual([[96188, EVALUATION]]);
  });

  it("asks the account's token for a listed sample only after the evaluation token is turned away", async () => {
    reaches = (_asset, token) => token === ACCOUNT;
    await resolveRef(
      dynoIonProfile({ token: ACCOUNT, evaluationToken: EVALUATION }),
      96188,
    );
    expect(asked).toEqual([
      [96188, EVALUATION],
      [96188, ACCOUNT],
    ]);
  });

  it("asks an unlisted asset with the account's token first", async () => {
    reaches = () => true;
    await resolveRef(
      dynoIonProfile({ token: ACCOUNT, evaluationToken: EVALUATION }),
      123456,
    );
    expect(asked).toEqual([[123456, ACCOUNT]]);
  });
});

describe("the four default pieces are not public samples", () => {
  it("keeps their ids out of ION_ASSETS, so the public resolver never takes them", () => {
    const profile = dynoIonProfile({
      token: ACCOUNT,
      evaluationToken: EVALUATION,
    });
    for (const asset of [1, 2, 3812, 2684829]) {
      expect(isPublicSample(asset), `${asset} is listed`).toBe(false);
      expect(
        profile.resolvers?.some(
          (r) => r.id === "dyno-ion-public" && r.accepts({ ion: asset }),
        ),
      ).toBe(false);
    }
  });

  it("asks a default piece's id through a reference with the account's token first", async () => {
    reaches = () => true;
    const profile = dynoIonProfile({
      token: ACCOUNT,
      evaluationToken: EVALUATION,
    });
    const ref = { ion: 3812 };
    const resolver = profile.resolvers?.find((r) => r.accepts(ref));
    await resolver!.resolve(ref, {
      signal: new AbortController().signal,
      fetch: (async () => new Response()) as never,
    });
    expect(asked).toEqual([[3812, ACCOUNT]]);
  });
});

describe("isDenied", () => {
  it("is true for ion's 401 and 404 only", () => {
    const failed = (status: number) =>
      new Error(`ion asset 3812: endpoint request failed (${status})`);
    expect(isDenied(failed(401))).toBe(true);
    expect(isDenied(failed(404))).toBe(true);
    expect(isDenied(failed(403))).toBe(false);
    expect(isDenied(failed(500))).toBe(false);
    expect(isDenied(new Error("ion asset 2: no access token"))).toBe(false);
    expect(isDenied("endpoint request failed (401)")).toBe(false);
  });
});
