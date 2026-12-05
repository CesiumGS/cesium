/**
 * `defineResolver` (CS-269 round 2, docs/design/content-profiles.md,
 * "Registering providers"): the small helper a provider writes its
 * `AssetResolver` with. It adds what an object literal lacks: `accepts` by
 * ID, the engine's fetch provider for the resolver's own requests
 * (`init.fetch`), one way in for what `resolve` returns (copied through the
 * trust boundary by `RESOLVED_ASSET`, a credential kept by its brand), and
 * cancellation checked before and after.
 */
import { BoundaryRefusal, copyIn } from "../boundary/copyIn.ts";
import {
  CREDENTIAL,
  FETCH_PROVIDER,
  URL_OBJECT,
  s,
  type InletSpec,
  type Schema,
} from "../boundary/schema.ts";
import { FetchProvider } from "../io/fetchProvider.ts";
import { MAX_CREDITS } from "./inlets.ts";
import type {
  AssetRef,
  AssetResolver,
  AuthFailure,
  ResolvedAsset,
} from "./types.ts";

/** The inlet `defineResolver`'s results come in by, as refusals name it. */
export const RESOLVE_INLET = "AssetResolver.resolve";

/** A resolver's ID: 1 to 64 ASCII letters, digits and `-`, so it fits a reference and a log line. */
const RESOLVER_ID = /^[A-Za-z0-9-]{1,64}$/;

/** The engine's and ion's resolvers: no other `defineResolver` takes them, in any case. */
const RESERVED = new Set(["url", "ion"]);

/** Most characters of a kind's ID, a version or a media type. */
const MAX_TEXT = 256;
/** How deep a resolved asset's `options` nest. */
const OPTIONS_DEPTH = 16;

/**
 * What `resolve` may return, read once (CS-1188): a URL (an object, kept
 * by its brand and copied before use; its checks follow), credits as plain
 * data, a name in at most 128 characters (`open` checks its grammar), a
 * credential by its brand, and a fetch provider by its brand
 * (`ResolvedAsset.fetch`, CS-1545 A). Any other field is refused.
 */
export const RESOLVED_ASSET: Schema = s.record(
  {
    url: URL_OBJECT,
    credits: s.array(
      s.record({ html: s.string() }, { collapsible: s.boolean() }),
      MAX_CREDITS,
    ),
  },
  {
    kind: s.string({ nonEmpty: true, max: 64 }),
    credentials: CREDENTIAL,
    fetch: FETCH_PROVIDER,
    name: s.string({ nonEmpty: true, max: 128 }),
    version: s.string({ max: MAX_TEXT }),
    options: s.plain(OPTIONS_DEPTH),
    mediaType: s.string({ nonEmpty: true, max: MAX_TEXT }),
  },
);

/** Most bytes a resolved asset copies: its credits, name, options and other text. */
export const MAX_RESOLVED_BYTES = 1024 * 1024;

/** A resolver's result as an inlet (CS-1512): what `resolvedIn` copies it in by. */
export const RESOLVE: InletSpec = Object.freeze({
  name: RESOLVE_INLET,
  parameters: Object.freeze([{ name: "asset", schema: RESOLVED_ASSET }]),
  outcome: Object.freeze({
    bytes: MAX_RESOLVED_BYTES,
    refusal: "throw",
    afterEnd: "never",
    apply:
      "the asset its content opens, read once: its URL copied and checked (absolute, hierarchical, no user information), its credential and its fetch provider kept by reference, each by its brand; a refusal fails the open",
  }),
});

/**
 * What a provider writes: its ID, what it accepts (a string accepts
 * `{ resolver: <it>, id }`; a function keeps the full form), and its
 * resolve, given the engine's provider.
 * @experimental
 */
export interface ResolverDefinition {
  readonly id: string;
  readonly accepts: string | ((ref: AssetRef) => boolean);
  resolve(
    ref: AssetRef,
    init: { readonly signal: AbortSignal; readonly fetch: FetchProvider },
  ): Promise<ResolvedAsset>;
  /**
   * Service policy for its content's refused requests (CS-1626): the
   * resolver's `AssetResolver.onAuthFailure`. Its answer is checked by the
   * request path: a `Credential` the engine made, a new root, or nothing.
   */
  onAuthFailure?: AssetResolver["onAuthFailure"];
}

/**
 * An `AssetResolver` from `definition`. Refuses (`TypeError`) an ID outside
 * the grammar or a reserved one (`url`, `ion`, in any case). Its `resolve` rejects an
 * unclaimed reference before any request, checks the signal before and
 * after, and copies the result in by `RESOLVED_ASSET`: a refusal is fixed
 * text naming the inlet and the field, never a value.
 * @experimental
 */
export function defineResolver(definition: ResolverDefinition): AssetResolver {
  return makeResolver(definition, false);
}

/**
 * @internal `defineResolver` for the engine's and ion's own resolvers,
 * whose IDs are reserved (`url`, `ion`).
 */
export function defineReservedResolver(
  definition: ResolverDefinition,
): AssetResolver {
  return makeResolver(definition, true);
}

function makeResolver(
  definition: ResolverDefinition,
  reserved: boolean,
): AssetResolver {
  const { id, accepts, resolve, onAuthFailure } = definition;
  if (typeof id !== "string" || !RESOLVER_ID.test(id)) {
    throw new TypeError(
      "defineResolver: an ID is 1 to 64 ASCII letters, digits and -.",
    );
  }
  if (RESERVED.has(id.toLowerCase()) && !reserved) {
    throw new TypeError(
      "defineResolver: the IDs url and ion, in any case, are the engine's and ion's.",
    );
  }
  if (typeof resolve !== "function") {
    throw new TypeError("defineResolver: resolve is a function.");
  }
  if (onAuthFailure !== undefined && typeof onAuthFailure !== "function") {
    throw new TypeError("defineResolver: onAuthFailure is a function.");
  }
  const claims =
    typeof accepts === "string"
      ? (ref: AssetRef) =>
          typeof ref === "object" &&
          ref !== null &&
          "resolver" in ref &&
          ref.resolver === accepts
      : typeof accepts === "function"
        ? accepts
        : undefined;
  if (!claims) {
    throw new TypeError(
      "defineResolver: accepts is a resolver's name or a function.",
    );
  }
  const resolver: AssetResolver = {
    id,
    accepts: (ref) => claims(ref) === true,
    async resolve(ref, init = {}) {
      const signal = init.signal ?? new AbortController().signal;
      signal.throwIfAborted();
      if (claims(ref) !== true) {
        throw new TypeError(
          `${RESOLVE_INLET}: the reference isn't one this resolver accepts.`,
        );
      }
      let result: unknown;
      try {
        result = await resolve(ref, {
          signal,
          fetch: init.fetch ?? FetchProvider.default,
        });
      } catch (error) {
        // Settled after an abort: the abort, whatever it failed with.
        signal.throwIfAborted();
        throw error;
      }
      signal.throwIfAborted();
      return resolvedIn(result);
    },
    // Read once, as `resolve` is: the request path checks what it answers.
    ...(onAuthFailure
      ? {
          onAuthFailure: (
            failure: AuthFailure,
            init: { readonly signal: AbortSignal },
          ) => onAuthFailure(failure, init),
        }
      : {}),
  };
  return Object.freeze(resolver);
}

/**
 * `result` copied in by `RESOLVED_ASSET`, its URL copied and checked:
 * absolute and hierarchical (`scheme://`), with no user information. The
 * query is never read: an address goes out as its resolver gave it.
 */
export function resolvedIn(result: unknown): ResolvedAsset {
  const copy = copyIn<Record<string, unknown>>(
    RESOLVED_ASSET,
    result,
    RESOLVE_INLET,
    "asset",
    RESOLVE.outcome.bytes,
  );
  const url = new URL((copy.url as URL).href);
  if (
    !url.href.startsWith(`${url.protocol}//`) ||
    url.username !== "" ||
    url.password !== ""
  ) {
    throw new BoundaryRefusal(RESOLVE_INLET, "asset.url", "value");
  }
  return Object.freeze({ ...copy, url }) as unknown as ResolvedAsset;
}
