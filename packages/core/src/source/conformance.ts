/**
 * The resolver conformance kit (CS-269 round 2, docs/design/content-profiles.md,
 * "The conformance kit"): a provider proves its `AssetResolver` with
 * `checkResolver`, not with a reviewer. It runs a fixed list of checks over
 * the provider's own recorded responses and returns a report; it imports no
 * test framework, so a host asserts `report.failures` is empty in whatever
 * runner it uses.
 *
 * It is hermetic: for the run, the global `fetch` is a trap (a resolver that
 * reaches it fails "the network"), and the engine's default provider goes
 * through the kit's transport, which serves content requests itself and
 * sends the rest to the fixture's. Two of the design's rows wait for the
 * request path (CS-1617's implementation): "What is shown" (the display
 * rule) and the template cases of "Addresses as given"; so does an endpoint
 * whose body stalls, which needs its timers.
 */
import {
  FetchProvider,
  isCredential,
  type FetchTransport,
} from "../io/fetchProvider.ts";
import {
  childResource,
  composeUrl,
  fetchResource,
  RequestScope,
  rootResource,
} from "../io/requestPath.ts";
import { resolvedIn } from "./resolvers.ts";
import type {
  AssetRef,
  AssetResolver,
  CreditList,
  ResolvedAsset,
} from "./types.ts";

/**
 * One reference the provider's service knows, and what resolving it must
 * give.
 * @experimental
 */
export interface FixtureReference {
  readonly ref: AssetRef;
  /** The URL the asset must resolve to, byte for byte (default: not checked). */
  readonly url?: string;
  /** The credits it must carry (default: not checked). */
  readonly credits?: CreditList;
}

/**
 * How a provider's service answers, for `checkResolver`.
 * @experimental
 */
export interface ResolverFixture {
  /** The provider's service: a transport over its recorded responses. */
  readonly transport: FetchTransport;
  /** References the resolver claims; two or more for the names check. */
  readonly references: readonly FixtureReference[];
  /**
   * Strings that must appear in no error the resolver gives: its tokens,
   * keys and the fixture's secrets. The credentials' values are added.
   */
  readonly secrets?: readonly string[];
}

/**
 * The kit's checks, in its order.
 * @experimental
 */
export const RESOLVER_CHECKS = [
  "references",
  "result",
  "addresses",
  "relative",
  "renewal",
  "credits",
  "cancellation",
  "errors",
  "names",
  "network",
] as const;

/** @experimental */
export type ResolverCheck = (typeof RESOLVER_CHECKS)[number];

/**
 * What `checkResolver` found: one line per failure, naming its check, and
 * the checks that didn't apply or never reached the resolver (no credential
 * to renew, say, or no request to fault).
 * @experimental
 */
export interface ResolverReport {
  readonly failures: readonly string[];
  readonly skipped: readonly ResolverCheck[];
}

/** Content requests the kit's transport answers itself: a resource under a resolved asset's URL. */
type ContentMode = "ok" | "unauthorized" | "always-unauthorized";

/**
 * A request's `Authorization`, as the kit's transport saw it. Read in place,
 * never through a copy of the headers record (test/boundHeaderCopies.test.ts).
 */
const authorizationOf = (init?: RequestInit): string | undefined => {
  const headers = init?.headers;
  if (!headers) {
    return undefined;
  }
  if (headers instanceof Headers) {
    return headers.get("Authorization") ?? undefined;
  }
  const entries = Array.isArray(headers) ? headers : Object.entries(headers);
  for (const [name, value] of entries) {
    if (name.toLowerCase() === "authorization") {
      return value;
    }
  }
  return undefined;
};

/**
 * Runs the kit's checks against `resolver` over `fixture`, and reports.
 * Never throws for what the resolver does; restores the global `fetch` and
 * the default provider before it returns.
 * @experimental
 */
export async function checkResolver(
  resolver: AssetResolver,
  fixture: ResolverFixture,
): Promise<ResolverReport> {
  const failures: string[] = [];
  const skipped: ResolverCheck[] = [];
  const fail = (check: ResolverCheck, what: string) =>
    failures.push(`${check}: ${what}`);

  // The kit's transport: content under a resolved asset, the fixture's
  // service otherwise, perturbed as a check asks.
  const content = new Map<string, { generation: () => number }>();
  let contentMode: ContentMode = "ok";
  let endpointFault:
    ((url: string) => Response | Promise<Response>) | undefined;
  let requests = 0;
  const contentRequests: { url: string; authorization: string | undefined }[] =
    [];
  const transport: FetchTransport = async (url, init) => {
    requests++;
    const owner = [...content.keys()].find((root) =>
      url.startsWith(root.replace(/[?#].*$/s, "").replace(/[^/]*$/, "")),
    );
    if (owner !== undefined) {
      const authorization = authorizationOf(init);
      contentRequests.push({ url, authorization });
      const refused =
        contentMode === "always-unauthorized" ||
        (contentMode === "unauthorized" &&
          content.get(owner)!.generation() === 0);
      return new Response("{}", { status: refused ? 401 : 200 });
    }
    if (endpointFault) {
      return endpointFault(url);
    }
    return fixture.transport(url, init);
  };
  const provider = new FetchProvider({ transport });

  const previousDefault = FetchProvider.default;
  const previousFetch = globalThis.fetch;
  let reachedNetwork = false;
  globalThis.fetch = (() => {
    reachedNetwork = true;
    return Promise.reject(new TypeError("checkResolver: the network is off"));
  }) as typeof fetch;
  FetchProvider.default = provider;

  const resolve = (
    ref: AssetRef,
    signal?: AbortSignal,
    fetch: FetchProvider = provider,
  ) => resolver.resolve(ref, { fetch, ...(signal ? { signal } : {}) });
  // A provider of its own for each fault, over the same transport: a
  // resolver that keeps answers per provider (ion's endpoints) answers a
  // fault's ask anew instead of from what an earlier check resolved.
  const fresh = () => new FetchProvider({ transport });
  const secrets = new Set(fixture.secrets ?? []);
  const leaks = (error: unknown): string | undefined => {
    const parts: string[] = [];
    let at: unknown = error;
    for (let depth = 0; depth < 4 && at !== undefined; depth++) {
      if (at instanceof Error) {
        parts.push(at.message, at.stack ?? "");
        at = (at as { cause?: unknown }).cause;
      } else {
        parts.push(String(at));
        at = undefined;
      }
    }
    const text = parts.join("\n");
    return [...secrets].find((secret) => secret && text.includes(secret));
  };
  const remember = (asset: ResolvedAsset) => {
    for (const value of Object.values(asset.credentials?.headers ?? {})) {
      secrets.add(value.replace(/^Bearer /, ""));
    }
  };

  try {
    // ---- References: its own, and no one else's.
    const foreign: AssetRef[] = [
      { url: "https://elsewhere.invalid/tileset.json" },
      { resolver: `${resolver.id}-not`, id: "x" },
      ...(resolver.id === "ion" ? [] : [{ ion: 1 } as const]),
      ...(resolver.id === "url"
        ? []
        : [{ url: "https://plain.invalid/a.json", kind: "3d-tiles" }]),
    ];
    for (const { ref } of fixture.references) {
      if (resolver.accepts(ref) !== true) {
        fail("references", "it doesn't claim a reference of its own");
      }
    }
    for (const ref of foreign) {
      if (resolver.id === "url" && "url" in ref) {
        continue;
      }
      if (resolver.accepts(ref) === true) {
        fail("references", "it claims a reference that isn't its own");
      }
    }
    if (resolver.id !== "url") {
      const before = requests;
      const unclaimed = await settle(
        resolve({ resolver: `${resolver.id}-not`, id: "x" }),
      );
      if (unclaimed.ok) {
        fail("references", "it resolves a reference it doesn't claim");
      } else if (requests !== before) {
        fail(
          "references",
          "it made a request for a reference it doesn't claim",
        );
      }
    }

    // ---- The result: the schema, the URL, the credential's brand.
    const resolved: ResolvedAsset[] = [];
    for (const reference of fixture.references) {
      const outcome = await settle(resolve(reference.ref));
      if (!outcome.ok) {
        fail("result", "a reference of its own doesn't resolve");
        continue;
      }
      const asset = outcome.value;
      try {
        resolvedIn(asset);
      } catch (error) {
        fail(
          "result",
          `the result doesn't pass the schema (${error instanceof Error ? error.message : "refused"})`,
        );
        continue;
      }
      if (asset.credentials !== undefined && !isCredential(asset.credentials)) {
        fail("result", "its credential isn't one the engine made");
        continue;
      }
      remember(asset);
      resolved.push(asset);
      // ---- Addresses as given.
      if (reference.url !== undefined && asset.url.href !== reference.url) {
        fail("addresses", "a URL isn't the one its service gave");
      }
      // ---- Credits as the fixture says.
      if (
        reference.credits !== undefined &&
        JSON.stringify(asset.credits) !== JSON.stringify(reference.credits)
      ) {
        fail("credits", "its credits aren't the service's");
      }
    }

    // ---- Relative references: on the asset's origin, with its credential;
    // elsewhere, none.
    for (const asset of resolved) {
      const base = asset.url.href;
      const child = new URL(sentAs("child/tile.glb", base));
      const sibling = new URL(sentAs("../sibling/tileset.json", base));
      const away = new URL(sentAs("https://other.invalid/x.glb", base));
      if (
        child.origin !== asset.url.origin ||
        sibling.origin !== asset.url.origin
      ) {
        fail("relative", "a relative reference leaves the asset's origin");
      }
      if (away.search !== "") {
        fail("relative", "another origin's reference takes the asset's query");
      }
      for (const [key, value] of asset.url.searchParams) {
        if (child.searchParams.get(key) !== value) {
          fail("relative", "a same-origin child lacks the root's query keys");
          break;
        }
      }
      // A credential that lists origins must not list another's; one that
      // lists none goes only to its source's origin (the provider's rule).
      const listsOrigins =
        asset.credentials !== undefined &&
        !asset.credentials.appliesTo("https://none.invalid");
      if (listsOrigins && asset.credentials!.appliesTo(away.origin)) {
        fail("relative", "its credential goes to another origin");
      }
    }

    // ---- Renewing after a 401, once per credential and generation.
    const renewable = resolved.find((a) => a.credentials?.renewable === true);
    if (!renewable) {
      skipped.push("renewal");
    } else {
      const credential = renewable.credentials!;
      const start = credential.generation;
      content.set(renewable.url.href, {
        generation: () => credential.generation - start,
      });
      contentMode = "unauthorized";
      contentRequests.length = 0;
      // Sent as the engine sends content (CS-1626): under a request scope
      // with the asset's root and credential, through the kit's provider.
      const scope = new RequestScope({
        root: renewable.url.href,
        headers: credential.headers,
        provider,
      });
      const answers = await Promise.all(
        [0, 1, 2].map(() =>
          fetchResource(rootResource(scope), { kind: "tileset" }).then(
            (r) => r.status,
            () => 0,
          ),
        ),
      );
      if (credential.generation - start !== 1) {
        fail("renewal", "three refused requests didn't renew it exactly once");
      }
      if (answers.some((status) => status !== 200)) {
        fail("renewal", "a request wasn't sent again with the new values");
      }
      if (contentRequests.length !== 6) {
        fail("renewal", "each refused request wasn't sent exactly once more");
      }
      // A second 401 stands: no loop.
      contentMode = "always-unauthorized";
      contentRequests.length = 0;
      const second = await fetchResource(rootResource(scope), {
        kind: "tileset",
      }).then(
        (r) => r.status,
        () => 0,
      );
      scope.release();
      if (second !== 401 || contentRequests.length > 2) {
        fail("renewal", "a second 401 didn't stand");
      }
      contentMode = "ok";
      content.delete(renewable.url.href);
      // ---- Credits stay plain and the same after a renewal.
      const again = await settle(
        resolve(fixture.references[resolved.indexOf(renewable)]!.ref),
      );
      if (
        again.ok &&
        JSON.stringify(again.value.credits) !==
          JSON.stringify(renewable.credits)
      ) {
        fail("credits", "its credits change after a renewal");
      }
    }

    // ---- Cancellation: before, and during its request.
    const first = fixture.references[0]?.ref;
    if (first !== undefined) {
      const before = new AbortController();
      before.abort();
      const count = requests;
      const early = await settle(resolve(first, before.signal));
      if (early.ok || !isAbort(early.error)) {
        fail("cancellation", "an abort before resolve isn't an AbortError");
      }
      if (requests !== count) {
        fail("cancellation", "a request started after the abort");
      }
      const during = new AbortController();
      let sawSignal = false;
      endpointFault = (_url) => {
        during.abort();
        sawSignal = true;
        return new Response("{}", { status: 200 });
      };
      const midway = await settle(resolve(first, during.signal, fresh()));
      endpointFault = undefined;
      if (!sawSignal) {
        // It made no request to abort during (or answered from a cache).
        skipped.push("cancellation");
      } else if (midway.ok || !isAbort(midway.error)) {
        fail("cancellation", "an abort during its request isn't an AbortError");
      }
    }

    // ---- Errors: refused, failed and broken endpoints leak no secret.
    if (first !== undefined && resolver.id !== "url") {
      const reached = { fault: false };
      for (const fault of [403, 404, 500, "network"] as const) {
        endpointFault = () => {
          reached.fault = true;
          return fault === "network"
            ? Promise.reject(new TypeError("network failure"))
            : new Response(`refused ${[...secrets].join(" ")}`, {
                status: fault,
              });
        };
        const outcome = await settle(resolve(first, undefined, fresh()));
        endpointFault = undefined;
        if (outcome.ok) {
          continue; // a resolver that needs no endpoint
        }
        const leaked = leaks(outcome.error);
        if (leaked !== undefined) {
          fail("errors", `an error on a ${fault} shows a secret`);
        }
      }
      if (!reached.fault) {
        // No fault reached it: it made no request (or answered from a cache).
        skipped.push("errors");
      }
    } else {
      skipped.push("errors");
    }

    // ---- Names: the same for one reference, different or none for two.
    if (fixture.references.length > 0) {
      const [a, b] = fixture.references;
      const one = await settle(resolve(a!.ref));
      const twice = await settle(resolve(a!.ref));
      if (one.ok && twice.ok && one.value.name !== twice.value.name) {
        fail("names", "one reference gets two names");
      }
      if (b !== undefined) {
        const other = await settle(resolve(b.ref));
        if (
          one.ok &&
          other.ok &&
          one.value.name !== undefined &&
          one.value.name === other.value.name
        ) {
          fail("names", "two references get one name");
        }
      }
    }
  } finally {
    globalThis.fetch = previousFetch;
    FetchProvider.default = previousDefault;
  }
  if (reachedNetwork) {
    fail("network", "it called the global fetch");
  }
  return Object.freeze({
    failures: Object.freeze(failures),
    skipped: Object.freeze(skipped),
  });
}

async function settle<T>(
  promise: Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; error: unknown }> {
  try {
    return { ok: true, value: await promise };
  } catch (error) {
    return { ok: false, error };
  }
}

function isAbort(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

/** `uri` named by the root `base`, as the request path sends it (CS-1626). */
function sentAs(uri: string, base: string): string {
  const scope = new RequestScope({ root: base });
  try {
    return composeUrl(childResource(rootResource(scope), uri));
  } finally {
    scope.release();
  }
}
