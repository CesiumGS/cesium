// defineResolver and the credential's brand (CS-269 round 2,
// docs/design/content-profiles.md, "Registering providers"): one way in for
// what a resolver returns, through the trust boundary, with a credential
// kept by a brand only the engine's own class gives. No network; tokens are
// canaries.
import { describe, expect, it } from "vitest";
import { BoundaryRefusal } from "../packages/core/src/boundary/copyIn.ts";
import {
  Credential,
  FetchProvider,
  isCredential,
} from "../packages/core/src/io/fetchProvider.ts";
import {
  childResource,
  composeUrl,
  RequestScope,
  rootResource,
} from "../packages/core/src/io/requestPath.ts";
import {
  defineResolver,
  defineReservedResolver,
} from "../packages/core/src/source/resolvers.ts";
import type { ResolvedAsset } from "../packages/core/src/source/types.ts";

/** `uri` named by the root `base`, as the request path sends it (CS-1626). */
function resolveUri(uri: string, base: string): string {
  return composeUrl(
    childResource(rootResource(new RequestScope({ root: base })), uri),
  );
}

const CANARY = "canary-token-7f3a";
const REF = { resolver: "assets", id: "city" } as const;

/** A resolver that answers `REF` with `result`. */
const answering = (result: unknown) =>
  defineResolver({
    id: "assets",
    accepts: "assets",
    resolve: () => Promise.resolve(result as ResolvedAsset),
  });

const good = (extra: Record<string, unknown> = {}) => ({
  url: new URL("https://tiles.test/city/tileset.json"),
  credits: [{ html: "<b>host</b>" }],
  ...extra,
});

describe("Credential's brand", () => {
  it("is given to the engine's own class only, and freezes it", () => {
    const real = new Credential({ headers: { Authorization: CANARY } });
    expect(isCredential(real)).toBe(true);
    expect(Object.isFrozen(real)).toBe(true);
    expect(() => {
      (real as unknown as { rotate: unknown }).rotate = () => {};
    }).toThrow(TypeError);
    // A forged prototype, a record and a subclass's instance aren't one.
    expect(isCredential(Object.create(Credential.prototype))).toBe(false);
    expect(isCredential({ headers: { Authorization: CANARY } })).toBe(false);
    class Sub extends Credential {}
    const sub = new Sub({ headers: {} });
    expect(isCredential(sub)).toBe(false);
    expect(Object.isFrozen(sub)).toBe(false);
  });

  it("still renews and rotates once frozen: its state lives apart", async () => {
    let renewed = 0;
    const credential = new Credential(
      { headers: { Authorization: "a" } },
      {
        refresh: () => {
          renewed++;
          return Promise.resolve({ headers: { Authorization: "b" } });
        },
      },
    );
    expect(credential.generation).toBe(0);
    await Promise.all([credential.renew(0), credential.renew(0)]);
    expect(renewed).toBe(1);
    expect(credential.generation).toBe(1);
    expect(credential.headers.Authorization).toBe("b");
    credential.rotate({ headers: { Authorization: "c" } });
    expect(credential.generation).toBe(2);
  });
});

describe("defineResolver", () => {
  it("accepts its own references by ID, and a function's", () => {
    const byId = answering(good());
    expect(byId.accepts(REF)).toBe(true);
    expect(byId.accepts({ resolver: "other", id: "city" })).toBe(false);
    expect(byId.accepts({ url: "https://a.test/x" })).toBe(false);
    const byFunction = defineResolver({
      id: "mine",
      accepts: (ref) =>
        "url" in ref && String(ref.url).startsWith("https://mine.test/"),
      resolve: () => Promise.resolve(good() as ResolvedAsset),
    });
    expect(byFunction.accepts({ url: "https://mine.test/a" })).toBe(true);
    expect(byFunction.accepts({ url: "https://other.test/a" })).toBe(false);
  });

  it("refuses an ID outside the grammar, and the engine's and ion's", () => {
    for (const id of ["", "a b", "x".repeat(65), "a/b", "émoji"]) {
      expect(() =>
        defineResolver({ id, accepts: id, resolve: () => Promise.reject() }),
      ).toThrow(/1 to 64 ASCII/);
    }
    for (const id of ["url", "ion"]) {
      expect(() =>
        defineResolver({ id, accepts: id, resolve: () => Promise.reject() }),
      ).toThrow(/engine's and ion's/);
      expect(
        defineReservedResolver({
          id,
          accepts: id,
          resolve: () => Promise.reject(),
        }).id,
      ).toBe(id);
    }
    // In any case: `ION` or `Url` would read as the engine's in a log line.
    for (const id of ["ION", "Ion", "URL", "Url"]) {
      expect(() =>
        defineResolver({ id, accepts: id, resolve: () => Promise.reject() }),
      ).toThrow(/engine's and ion's/);
    }
  });

  it("gives resolve the engine's provider, and the default where none is given", async () => {
    const seen: FetchProvider[] = [];
    const resolver = defineResolver({
      id: "assets",
      accepts: "assets",
      resolve: (_ref, init) => {
        seen.push(init.fetch);
        return Promise.resolve(good() as ResolvedAsset);
      },
    });
    const engines = new FetchProvider();
    await resolver.resolve(REF, { fetch: engines });
    await resolver.resolve(REF, {});
    expect(seen[0]).toBe(engines);
    expect(seen[1]).toBe(FetchProvider.default);
  });

  it("rejects a reference it doesn't claim before resolve runs", async () => {
    let ran = false;
    const resolver = defineResolver({
      id: "assets",
      accepts: "assets",
      resolve: () => {
        ran = true;
        return Promise.resolve(good() as ResolvedAsset);
      },
    });
    await expect(
      resolver.resolve({ resolver: "other", id: "x" }, {}),
    ).rejects.toThrow(/isn't one this resolver accepts/);
    expect(ran).toBe(false);
  });

  it("checks the signal before and after resolve", async () => {
    let ran = false;
    const before = new AbortController();
    before.abort();
    const resolver = defineResolver({
      id: "assets",
      accepts: "assets",
      resolve: () => {
        ran = true;
        return Promise.resolve(good() as ResolvedAsset);
      },
    });
    await expect(
      resolver.resolve(REF, { signal: before.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(ran).toBe(false);
    // A resolver that ignores its signal still can't hand content back.
    const during = new AbortController();
    const ignoring = defineResolver({
      id: "assets",
      accepts: "assets",
      resolve: () => {
        during.abort();
        return Promise.resolve(good() as ResolvedAsset);
      },
    });
    await expect(
      ignoring.resolve(REF, { signal: during.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("copies the result in: a fresh URL, plain credits, a live credential by reference", async () => {
    const credential = new Credential({ headers: { Authorization: CANARY } });
    const given = good({ credentials: credential, name: "assets:city:v1" });
    const asset = await answering(given).resolve(REF, {});
    expect(asset.url).not.toBe(given.url);
    expect(asset.url.href).toBe(given.url.href);
    expect(asset.credits).not.toBe(given.credits);
    expect(asset.credits).toEqual(given.credits);
    expect(asset.credentials).toBe(credential);
    expect(Object.isFrozen(asset)).toBe(true);
    // Later changes to what the resolver returned reach nothing.
    given.credits[0]!.html = "changed";
    expect(asset.credits[0]!.html).toBe("<b>host</b>");
  });

  it("refuses a forged credential, a URL with user information, an opaque URL and an unknown field, naming the field and no value", async () => {
    class Sub extends Credential {}
    const cases: [unknown, RegExp][] = [
      [
        good({ credentials: Object.create(Credential.prototype) }),
        /asset\.credentials has the wrong type/,
      ],
      [
        good({ credentials: { headers: { Authorization: CANARY } } }),
        /asset\.credentials has the wrong type/,
      ],
      [
        good({ credentials: new Sub({ headers: { Authorization: CANARY } }) }),
        /asset\.credentials has the wrong type/,
      ],
      [
        good({ url: new URL(`https://user:${CANARY}@tiles.test/x.json`) }),
        /asset\.url isn't one of the values it takes/,
      ],
      [
        good({ url: new URL("mailto:someone@tiles.test") }),
        /asset\.url isn't one/,
      ],
      [
        good({ url: new URL("https://user@tiles.test/x.json") }),
        /asset\.url isn't one of the values it takes/,
      ],
      [
        good({ url: `https://tiles.test/${CANARY}` }),
        /asset\.url has the wrong type/,
      ],
      [
        good({ transport: new FetchProvider() }),
        /asset has a field it doesn't take/,
      ],
      [
        good({ credits: [{ html: 1 }] }),
        /asset\.credits\[\*\]\.html has the wrong type/,
      ],
    ];
    for (const [result, expected] of cases) {
      const outcome = await answering(result)
        .resolve(REF, {})
        .then(
          () => undefined,
          (error: unknown) => error,
        );
      expect(outcome).toBeInstanceOf(BoundaryRefusal);
      const message = (outcome as Error).message;
      expect(message).toMatch(/^AssetResolver\.resolve: /);
      expect(message).toMatch(expected);
      expect(message).not.toContain(CANARY);
    }
  });

  it("never reads or moves a query: a presigned root's children keep their own signature, and a key reaches the same origin only", async () => {
    const root =
      "https://bucket.test/city/tileset.json?X-Amz-Signature=ROOT&key=K";
    const asset = await answering(good({ url: new URL(root) })).resolve(
      REF,
      {},
    );
    expect(asset.url.href).toBe(root);
    // A presigned child on the same origin: its own signature is the one sent.
    const child = new URL(
      resolveUri("tiles/0.glb?X-Amz-Signature=CHILD", asset.url.href),
    );
    expect(child.searchParams.getAll("X-Amz-Signature")).toEqual(["CHILD"]);
    expect(child.searchParams.get("key")).toBe("K");
    // Another origin's child gets none of the root's keys.
    const away = new URL(resolveUri("https://cdn.test/1.glb", asset.url.href));
    expect(away.search).toBe("");
  });
});
