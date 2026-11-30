// The request path (CS-1626, `docs/design/request-path.md`): composition at
// send, the hook's kit rows (one shared call per origin with per-origin
// answers, waiters that outlive a canceled first waiter, renewal before the
// hook, at most two sends, a new root reaching grandchildren and terrain
// tiles, a moved root refused, nothing standing, a bare proxy), and the
// referrer policy. Every token here is a fake canary.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Credential,
  DefaultProxy,
  FetchProvider,
  bindToSource,
  type FetchProviderOptions,
} from "../packages/core/src/io/fetchProvider.ts";
import { FetchError } from "../packages/core/src/io/fetchFailure.ts";
import {
  childResource,
  composeUrl,
  fetchResource,
  RequestScope,
  rootResource,
  type ResourceRef,
} from "../packages/core/src/io/requestPath.ts";
import { defineResolver } from "../packages/core/src/source/resolvers.ts";
import type {
  AuthAnswer,
  AuthFailure,
} from "../packages/core/src/source/types.ts";

const KEY = "canary-key-61f0";
const HEADER = "canary-header-a2c4";

interface Sent {
  url: string;
  headers: Record<string, string>;
  referrerPolicy: string | undefined;
}

/** A provider whose transport records each request and answers with `answer`. */
function serve(
  answer: (sent: Sent) => Response,
  options: Omit<FetchProviderOptions, "transport"> = {},
): { sent: Sent[]; provider: FetchProvider } {
  const sent: Sent[] = [];
  const provider = new FetchProvider({
    ...options,
    transport: async (url, init) => {
      const entry: Sent = {
        url,
        headers: { ...(init?.headers as Record<string, string> | undefined) },
        referrerPolicy: init?.referrerPolicy,
      };
      sent.push(entry);
      return answer(entry);
    },
  });
  return { sent, provider };
}

/** A promise and its resolve. */
function deferred<T = void>(): {
  promise: Promise<T>;
  resolve: (v: T) => void;
} {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const status = (code: number) => () => new Response(null, { status: code });

afterEach(() => {
  vi.useRealTimers();
});

describe("composition at send", () => {
  const scope = new RequestScope({
    root: `https://a.test/t/tileset.json?key=${KEY}&v=2`,
  });
  const root = rootResource(scope);

  it("the root's own address has no query; the scope holds it, and its request carries it", () => {
    expect(root.address).toBe("https://a.test/t/tileset.json");
    expect(composeUrl(root)).toBe(
      `https://a.test/t/tileset.json?key=${KEY}&v=2`,
    );
  });

  it("a child on the root's origin inherits the keys it lacks, its own winning", () => {
    const child = childResource(root, "c/1.b3dm?v=9");
    expect(child.address).toBe("https://a.test/t/c/1.b3dm?v=9");
    expect(composeUrl(child)).toBe(`https://a.test/t/c/1.b3dm?v=9&key=${KEY}`);
  });

  it("a child on another origin inherits nothing, unless it names that origin as one it inherits on", () => {
    const other = childResource(root, "https://b.test/x.b3dm");
    expect(composeUrl(other)).toBe("https://b.test/x.b3dm");
    const templated: ResourceRef = {
      scope,
      address: "https://t1.b.test/0/0/0.terrain",
      parent: root,
      inheritsOn: new Set(["https://t1.b.test"]),
    };
    expect(composeUrl(templated)).toBe(
      `https://t1.b.test/0/0/0.terrain?key=${KEY}&v=2`,
    );
  });

  it("a grandchild inherits what its ancestors hold, through an external tileset's own query", () => {
    const external = childResource(root, "sub/ext.json?session=S");
    const grandchild = childResource(external, "g.b3dm");
    expect(grandchild.address).toBe("https://a.test/t/sub/g.b3dm");
    expect(composeUrl(grandchild)).toBe(
      `https://a.test/t/sub/g.b3dm?session=S&key=${KEY}&v=2`,
    );
  });

  it("data: and blob: URLs go as they are", () => {
    const data = childResource(
      root,
      "data:application/octet-stream;base64,AAAA",
    );
    expect(composeUrl(data)).toBe("data:application/octet-stream;base64,AAAA");
  });

  it("an opaque root's query goes only to itself", () => {
    const file = new RequestScope({ root: `file:///data/t.json?key=${KEY}` });
    const own = rootResource(file);
    expect(composeUrl(own)).toBe(`file:///data/t.json?key=${KEY}`);
    expect(composeUrl(childResource(own, "c.b3dm"))).toBe(
      "file:///data/c.b3dm",
    );
  });
});

describe("the hook (AssetResolver.onAuthFailure)", () => {
  it("a defineResolver resolver keeps its hook: a 403 on its content reaches it, and its answer is sent", async () => {
    const calls: AuthFailure[] = [];
    const resolver = defineResolver({
      id: "assets",
      accepts: "assets",
      resolve: async () => ({
        url: new URL("https://a.test/t/tileset.json"),
        credits: [],
      }),
      onAuthFailure: async (failure) => {
        calls.push(failure);
        return new Credential({ headers: { "X-Auth": HEADER } });
      },
    });
    expect(Object.isFrozen(resolver)).toBe(true);
    const { sent, provider } = serve((s) =>
      s.headers["X-Auth"] === HEADER
        ? new Response("{}")
        : new Response(null, { status: 403 }),
    );
    // As `SourceRuntime.open` makes a content's scope.
    const scope = new RequestScope({
      root: "https://a.test/t/tileset.json",
      provider,
      onAuthFailure: (failure, init) => resolver.onAuthFailure!(failure, init),
    });
    const response = await fetchResource(
      childResource(rootResource(scope), "a.b3dm"),
    );
    expect(response.status).toBe(200);
    expect(calls.map((c) => c.status)).toEqual([403]);
    expect(sent).toHaveLength(2);
    expect(() =>
      defineResolver({
        id: "assets",
        accepts: "assets",
        resolve: async () => ({ url: new URL("https://a.test/"), credits: [] }),
        onAuthFailure: "no" as never,
      }),
    ).toThrow(/onAuthFailure is a function/);
  });

  it("an answer is a Credential by the engine's brand: a subclass's instance counts as nothing", async () => {
    class Sub extends Credential {}
    const hook = vi.fn(
      async (): Promise<AuthAnswer> =>
        new Sub({ headers: { "X-Auth": HEADER } }),
    );
    const { sent, provider } = serve((s) =>
      s.headers["X-Auth"] === HEADER
        ? new Response("{}")
        : new Response(null, { status: 403 }),
    );
    const scope = new RequestScope({
      root: "https://a.test/t/tileset.json",
      provider,
      onAuthFailure: hook,
    });
    const root = rootResource(scope);
    expect((await fetchResource(childResource(root, "a.b3dm"))).status).toBe(
      403,
    );
    // Not sent again with the subclass's headers.
    expect(sent).toHaveLength(1);
    // Nothing: later refusals in that state fail without a call.
    expect((await fetchResource(childResource(root, "b.b3dm"))).status).toBe(
      403,
    );
    expect(hook).toHaveBeenCalledTimes(1);
    expect(sent.every((s) => s.headers["X-Auth"] === undefined)).toBe(true);
  });

  it("requests refused together share one call per origin, and a content across two origins keeps both answers", async () => {
    const gate = deferred();
    const calls: AuthFailure[] = [];
    const onAuthFailure = async (failure: AuthFailure): Promise<AuthAnswer> => {
      calls.push(failure);
      await gate.promise;
      return new Credential({
        headers: { "X-Auth": `${HEADER}@${failure.origin}` },
      });
    };
    const { sent, provider } = serve((s) =>
      s.headers["X-Auth"] === `${HEADER}@${new URL(s.url).origin}`
        ? new Response("{}")
        : new Response(null, { status: 403 }),
    );
    const scope = new RequestScope({
      root: "https://a.test/t/tileset.json",
      provider,
      onAuthFailure,
    });
    const root = rootResource(scope);
    const onA = ["a.b3dm", "b.b3dm", "c.b3dm"].map((u) =>
      childResource(root, u),
    );
    const onB = ["https://b.test/a.b3dm", "https://b.test/b.b3dm"].map((u) =>
      childResource(root, u),
    );
    const all = [...onA, ...onB].map((r) => fetchResource(r));
    await vi.waitFor(() => expect(sent).toHaveLength(5));
    gate.resolve();
    const responses = await Promise.all(all);
    expect(responses.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(calls.map((c) => c.origin).sort()).toEqual([
      "https://a.test",
      "https://b.test",
    ]);
    // The failure names the composed URL, its origin, status and kind; never
    // a header value the engine added.
    expect(calls[0]).toMatchObject({ status: 403, kind: "other" });
    // Later requests on each origin send that origin's answer, with no call.
    await fetchResource(childResource(root, "d.b3dm"));
    await fetchResource(childResource(root, "https://b.test/c.b3dm"));
    expect(calls).toHaveLength(2);
    expect(sent.at(-2)!.headers["X-Auth"]).toBe(`${HEADER}@https://a.test`);
    expect(sent.at(-1)!.headers["X-Auth"]).toBe(`${HEADER}@https://b.test`);
  });

  it("a waiter canceled during the shared call gives up its own wait; the others get the answer, and the call isn't recorded as nothing", async () => {
    const gate = deferred();
    let calls = 0;
    const { sent, provider } = serve((s) =>
      s.headers["X-Auth"] === HEADER
        ? new Response("{}")
        : new Response(null, { status: 401 }),
    );
    const scope = new RequestScope({
      root: "https://a.test/t/tileset.json",
      provider,
      // A hook that honors its signal: a call aborted by a waiter's cancel
      // would fail every waiter.
      onAuthFailure: async (_failure, { signal }) => {
        calls++;
        await Promise.race([
          gate.promise,
          new Promise((_resolve, reject) =>
            signal.addEventListener("abort", () => reject(signal.reason)),
          ),
        ]);
        return new Credential({ headers: { "X-Auth": HEADER } });
      },
    });
    const root = rootResource(scope);
    const first = new AbortController();
    const canceled = fetchResource(childResource(root, "a.b3dm"), {
      signal: first.signal,
    });
    const other = fetchResource(childResource(root, "b.b3dm"));
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    first.abort();
    await expect(canceled).rejects.toMatchObject({ name: "AbortError" });
    gate.resolve();
    expect((await other).status).toBe(200);
    expect(calls).toBe(1);
    // The answer stands for its origin: the next request sends it at once.
    expect((await fetchResource(childResource(root, "c.b3dm"))).status).toBe(
      200,
    );
    expect(calls).toBe(1);
  });

  it("a waiter whose time to first byte fires during the shared call fails alone", async () => {
    vi.useFakeTimers();
    const gate = deferred();
    let calls = 0;
    const { sent, provider } = serve((s) =>
      s.headers["X-Auth"] === HEADER
        ? new Response("{}")
        : new Response(null, { status: 401 }),
    );
    const scope = new RequestScope({
      root: "https://a.test/t/tileset.json",
      provider,
      onAuthFailure: async () => {
        calls++;
        await gate.promise;
        return new Credential({ headers: { "X-Auth": HEADER } });
      },
    });
    const root = rootResource(scope);
    const short = { ttfbMs: 50, stallMs: 1000, hardCapMs: 10_000 };
    const long = { ttfbMs: 5000, stallMs: 1000, hardCapMs: 10_000 };
    const timed = fetchResource(
      childResource(root, "a.b3dm"),
      {},
      { policy: short },
    );
    timed.catch(() => {});
    const other = fetchResource(
      childResource(root, "b.b3dm"),
      {},
      { policy: long },
    );
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    await vi.advanceTimersByTimeAsync(60);
    await expect(timed).rejects.toMatchObject({ name: "TimeoutError" });
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect((await other).status).toBe(200);
    expect(calls).toBe(1);
  });

  it("releasing the content ends every waiter and leaves no call pending", async () => {
    let hookSignal: AbortSignal | undefined;
    const { sent, provider } = serve(status(403));
    const scope = new RequestScope({
      root: "https://a.test/t/tileset.json",
      provider,
      onAuthFailure: (_failure, { signal }) => {
        hookSignal = signal;
        return new Promise<AuthAnswer>((_resolve, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason)),
        );
      },
    });
    const root = rootResource(scope);
    const waiting = ["a.b3dm", "b.b3dm"].map((u) =>
      fetchResource(childResource(root, u)),
    );
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    await vi.waitFor(() => expect(hookSignal).toBeDefined());
    scope.release();
    for (const request of waiting) {
      await expect(request).rejects.toMatchObject({ name: "AbortError" });
    }
    expect(hookSignal!.aborted).toBe(true);
    // Released: a later request stops at once, with no send.
    await expect(
      fetchResource(childResource(root, "c.b3dm")),
    ).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(sent).toHaveLength(2);
  });

  it("a renewable content credential's 401 renews it, and the hook isn't called", async () => {
    const hook = vi.fn(async (): Promise<AuthAnswer> => undefined);
    const { sent, provider } = serve((s) =>
      s.headers["X-Auth"] === "new"
        ? new Response("{}")
        : new Response(null, { status: 401 }),
    );
    const credential = new Credential(
      { headers: { "X-Auth": "old" } },
      { refresh: async () => ({ headers: { "X-Auth": "new" } }) },
    );
    const scope = new RequestScope({
      root: "https://a.test/t/tileset.json",
      headers: credential.headers,
      provider,
      onAuthFailure: hook,
    });
    const response = await fetchResource(rootResource(scope));
    expect(response.status).toBe(200);
    expect(sent.map((s) => s.headers["X-Auth"])).toEqual(["old", "new"]);
    expect(hook).not.toHaveBeenCalled();
  });

  it("on an origin an answer covers, the content's headers aren't sent; a renewable answer's 401 renews only it", async () => {
    let answerSeen = "";
    let refused401 = false;
    const { sent, provider } = serve((s) => {
      const answer = s.headers["X-Answer"];
      if (!answer) {
        return new Response(null, { status: 403 });
      }
      if (refused401 && answer === "a1") {
        return new Response(null, { status: 401 });
      }
      answerSeen = answer;
      return new Response("{}");
    });
    const contentRefresh = vi.fn(async () => ({
      headers: { "X-Content": "c2" },
    }));
    const content = new Credential(
      { headers: { "X-Content": HEADER } },
      { refresh: contentRefresh },
    );
    const answerRefresh = vi.fn(async () => ({
      headers: { "X-Answer": "a2" },
    }));
    const hook = vi.fn(
      async (): Promise<AuthAnswer> =>
        new Credential(
          { headers: { "X-Answer": "a1" } },
          { refresh: answerRefresh },
        ),
    );
    const scope = new RequestScope({
      root: "https://a.test/t/tileset.json",
      headers: content.headers,
      provider,
      onAuthFailure: hook,
    });
    const root = rootResource(scope);
    expect((await fetchResource(childResource(root, "a.b3dm"))).status).toBe(
      200,
    );
    expect(sent[0]!.headers["X-Content"]).toBe(HEADER);
    expect(sent[1]!.headers).toEqual({ "X-Answer": "a1" });
    refused401 = true;
    expect((await fetchResource(childResource(root, "b.b3dm"))).status).toBe(
      200,
    );
    expect(answerSeen).toBe("a2");
    expect(answerRefresh).toHaveBeenCalledTimes(1);
    expect(contentRefresh).not.toHaveBeenCalled();
    expect(hook).toHaveBeenCalledTimes(1);
    for (const s of sent.slice(1)) {
      expect(s.headers["X-Content"]).toBeUndefined();
    }
  });

  it("a non-renewable answer's 401 goes to the hook again, in its new state", async () => {
    let n = 0;
    const { provider } = serve((s) =>
      s.headers["X-Answer"] === "a2"
        ? new Response("{}")
        : new Response(null, { status: 401 }),
    );
    const hook = vi.fn(async (): Promise<AuthAnswer> => {
      n++;
      return new Credential({ headers: { "X-Answer": `a${n}` } });
    });
    const scope = new RequestScope({
      root: "https://a.test/t/tileset.json",
      provider,
      onAuthFailure: hook,
    });
    const root = rootResource(scope);
    // Refused, answered with a1, refused again: the request's two sends.
    expect((await fetchResource(childResource(root, "a.b3dm"))).status).toBe(
      401,
    );
    // A new request in the new state: one more call, answered a2.
    expect((await fetchResource(childResource(root, "b.b3dm"))).status).toBe(
      200,
    );
    expect(hook).toHaveBeenCalledTimes(2);
  });

  it("each request is sent at most twice, whatever the hook answers", async () => {
    const { sent, provider } = serve(status(401));
    let n = 0;
    const scope = new RequestScope({
      root: "https://a.test/t/tileset.json",
      headers: new Credential(
        { headers: { "X-Auth": "c0" } },
        { refresh: async () => ({ headers: { "X-Auth": `c${++n}` } }) },
      ).headers,
      provider,
      onAuthFailure: async () =>
        new Credential(
          { headers: { "X-Answer": `h${++n}` } },
          { refresh: async () => ({ headers: { "X-Answer": `r${++n}` } }) },
        ),
    });
    const root = rootResource(scope);
    for (const uri of ["a.b3dm", "b.b3dm", "c.b3dm"]) {
      const before = sent.length;
      expect((await fetchResource(childResource(root, uri))).status).toBe(401);
      expect(sent.length - before).toBe(2);
    }
  });

  it("a new root's query reaches a nested grandchild and a terrain tile on their next request", async () => {
    const calls: AuthFailure[] = [];
    const { sent, provider } = serve((s) =>
      new URL(s.url).searchParams.get("sig") === "new"
        ? new Response("{}")
        : new Response(null, { status: 403 }),
    );
    const scope = new RequestScope({
      root: `https://a.test/t/tileset.json?sig=old&key=${KEY}`,
      provider,
      onAuthFailure: async (failure) => {
        calls.push(failure);
        return {
          root: new URL(`https://a.test/t/tileset.json?sig=new&key=${KEY}`),
        };
      },
    });
    const root = rootResource(scope);
    const grandchild = childResource(
      childResource(root, "sub/ext.json"),
      "deep/g.b3dm",
    );
    const layer = childResource(root, "terrain/layer.json");
    const tile: ResourceRef = {
      scope,
      address:
        "https://t2.a.test/terrain/1/0/0.terrain?extensions=octvertexnormals",
      parent: layer,
      inheritsOn: new Set(["https://t2.a.test"]),
    };
    expect((await fetchResource(grandchild)).status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toContain("sig=old");
    expect(sent.at(-1)!.url).toBe(
      `https://a.test/t/sub/deep/g.b3dm?sig=new&key=${KEY}`,
    );
    expect((await fetchResource(tile)).status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(sent.at(-1)!.url).toBe(
      `https://t2.a.test/terrain/1/0/0.terrain?extensions=octvertexnormals&sig=new&key=${KEY}`,
    );
    // Each resource keeps its own address: its identity.
    expect(grandchild.address).toBe("https://a.test/t/sub/deep/g.b3dm");
    expect(scope.rootGeneration).toBe(1);
  });

  it.each([
    ["another origin", "https://evil.test/t/tileset.json?sig=x-canary"],
    ["another path", "https://a.test/u/tileset.json?sig=x-canary"],
  ])(
    "a new root on %s is refused, and reported through displayUrl",
    async (_name, moved) => {
      const { provider } = serve(status(403));
      const scope = new RequestScope({
        root: "https://a.test/t/tileset.json?sig=old",
        provider,
        onAuthFailure: async () => ({ root: new URL(moved) }),
      });
      const error = await fetchResource(
        childResource(rootResource(scope), "a.b3dm"),
      ).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(FetchError);
      const message = (error as FetchError).message;
      expect(message).toContain(new URL(moved).origin);
      expect(message).toContain("sig=…");
      expect(message).not.toContain("x-canary");
      expect((error as FetchError).failure).toMatchObject({
        kind: "http",
        status: 403,
      });
      expect(scope.rootGeneration).toBe(0);
    },
  );

  it("nothing fails the request, and a later refusal in the same state makes no call", async () => {
    const hook = vi.fn(async (): Promise<AuthAnswer> => undefined);
    const rejecting = vi.fn(async (): Promise<AuthAnswer> => {
      throw new Error("the service is down");
    });
    for (const onAuthFailure of [hook, rejecting]) {
      const { sent, provider } = serve(status(403));
      const scope = new RequestScope({
        root: "https://a.test/t/tileset.json",
        provider,
        onAuthFailure,
      });
      const root = rootResource(scope);
      expect((await fetchResource(childResource(root, "a.b3dm"))).status).toBe(
        403,
      );
      expect((await fetchResource(childResource(root, "b.b3dm"))).status).toBe(
        403,
      );
      expect(onAuthFailure).toHaveBeenCalledTimes(1);
      expect(sent).toHaveLength(2);
    }
  });

  it("a refusal through a bare proxy makes no call, and renews nothing", async () => {
    const hook = vi.fn(async (): Promise<AuthAnswer> => undefined);
    const refresh = vi.fn(async () => ({ headers: { "X-Auth": "new" } }));
    const { sent, provider } = serve(status(401), {
      proxy: new DefaultProxy("https://proxy.test/p/"),
    });
    const scope = new RequestScope({
      root: `https://a.test/t/tileset.json?key=${KEY}`,
      headers: new Credential({ headers: { "X-Auth": HEADER } }, { refresh })
        .headers,
      provider,
      onAuthFailure: hook,
    });
    expect((await fetchResource(rootResource(scope))).status).toBe(401);
    expect(sent).toHaveLength(1);
    // The bare hop strips the composed URL's token parameters too.
    expect(sent[0]!.url).not.toContain(KEY);
    expect(sent[0]!.headers["X-Auth"]).toBeUndefined();
    expect(hook).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("anything posing as a Credential is refused as nothing", async () => {
    const { sent, provider } = serve(status(403));
    const scope = new RequestScope({
      root: "https://a.test/t/tileset.json",
      provider,
      onAuthFailure: async () =>
        ({ headers: { "X-Auth": HEADER } }) as unknown as AuthAnswer,
    });
    expect((await fetchResource(rootResource(scope))).status).toBe(403);
    expect(sent).toHaveLength(1);
  });
});

describe("the referrer policy", () => {
  it("every request sends no-referrer unless the origin actually sent to has a rule", async () => {
    const { sent, provider } = serve(() => new Response("{}"), {
      origins: [
        { origin: "https://checks.test", referrerPolicy: "strict-origin" },
        {
          origin: "https://proxy.test",
          allowCredentials: true,
          referrerPolicy: "origin",
          proxy: null,
        },
        {
          origin: "https://via.test",
          proxy: new DefaultProxy("https://proxy.test/p/"),
        },
      ],
    });
    await provider.fetch("https://a.test/x");
    await provider.fetch("https://checks.test/x");
    await provider.fetch("https://via.test/x");
    expect(sent.map((s) => s.referrerPolicy)).toEqual([
      "no-referrer",
      "strict-origin",
      // Through the proxy: the proxy's rule, not the target's.
      "origin",
    ]);
  });

  it("each hop the provider follows takes its own rule's policy", async () => {
    const { sent, provider } = serve(
      (s) =>
        s.url.startsWith("https://a.test/")
          ? new Response(null, {
              status: 302,
              headers: { Location: "https://c.test/x" },
            })
          : new Response("{}"),
      {
        origins: [
          { origin: "https://a.test", referrerPolicy: "strict-origin" },
          { origin: "https://c.test", referrerPolicy: "same-origin" },
        ],
      },
    );
    // A source's own header: the provider follows the redirect by hand.
    await provider.fetch("https://a.test/x", {
      headers: bindToSource({ "X-Api-Key": HEADER }, "https://a.test/t.json"),
    });
    expect(sent.map((s) => [s.url, s.referrerPolicy])).toEqual([
      ["https://a.test/x", "strict-origin"],
      ["https://c.test/x", "same-origin"],
    ]);
    expect(sent[1]!.headers["X-Api-Key"]).toBeUndefined();
  });
});
