/**
 * One request path (CS-1626; `docs/design/request-path.md`). Every request
 * the engine makes for content goes through `fetchResource`, which alone
 * applies the format's inheritance, the content's credentials, the one
 * retry and the fetch layer's timers. `test/fetchSeam.test.ts` fails on a
 * loader that fetches its own URL anywhere else.
 *
 * **A content's requests share one request scope** (`RequestScope`): the
 * content's root as given, keys included (the one place they live), its
 * provider, its headers bound to the root (CS-966's `bindToSource`), its
 * resolver's hook (`AssetResolver.onAuthFailure`) and the hook's answers by
 * origin, and a signal aborted when the content is released. Requests with
 * no content (a resolver's endpoint, reference data, the engine's own
 * files) use a scope with no root and no hook (`scopeless`).
 *
 * **A resource is its own address and its parent** (`ResourceRef`): the
 * address the content gave, resolved against its parent's own address by
 * the URL standard, and a link to that parent. No loader or worker ever
 * holds a URL with an inherited key in it. The root's own address is the
 * root without its query, which the scope holds.
 *
 * **Composition at send** (`composeUrl`): a resource on its parent's
 * origin, or on one of its `inheritsOn` origins (a template's `{s}` hosts, a
 * `layer.json`'s `tiles` hosts), adds each of its parent's composed query
 * keys that its own address lacks; its own keys win. That is
 * `resolveUri`'s rule as built (same origin only, an opaque origin matching
 * only its own resource, `data:` and `blob:` untouched), applied at send.
 * So a grandchild inherits what its ancestors hold now, and a hook's new
 * root reaches the next request on every path.
 *
 * **The hook** (`RequestScope`'s refusal handling). After a 401 that no
 * renewal fixed, or a 403, a scope with a hook asks it, at most once for
 * each state of what a request on that origin would send (the root's
 * generation, its answer there, and the generation of the one credential
 * that applies there). Requests refused in the same state share one call;
 * a request refused in an older state is sent again with the current one,
 * without a call. A shared call gets the scope's signal alone: a waiter's
 * cancel or timer ends only its own wait. A call that ends by abort records
 * nothing; after the hook answers nothing, later refusals in that state
 * fail without a call.
 *
 * **Its answers.** A `Credential` goes to the origins it lists, else to the
 * refused request's origin alone, and there replaces the content's headers
 * whole (and any earlier answer). A new root (`{ root }`) must keep the
 * current root's origin and path; only its query is used, replacing the
 * root's. One with another origin or path is refused, and the request
 * fails naming it through `displayUrl`.
 *
 * **The one retry.** A request is sent at most twice in all
 * (`sendBounded`): after a renewal or after the hook's answer, never both.
 */

import type {
  AssetResolver,
  AuthAnswer,
  AuthFailure,
  ResolvedAsset,
} from "../source/types.ts";
import { displayUrl } from "./displayUrl.ts";
import {
  NO_BODY,
  timed,
  type FetchOptions,
  type FetchResult,
  type TimedResponse,
} from "./fetchBytes.ts";
import { FetchError, httpError } from "./fetchFailure.ts";
import {
  bindToSource,
  Credential,
  credentialOrigins,
  FetchProvider,
  isCredential,
  sendBounded,
  type ProviderRequestInit,
  type Refusal,
  type RequestKind,
  type RequestPlan,
} from "./fetchProvider.ts";

/** A resource: its own address, and the resource that named it. */
export interface ResourceRef {
  readonly scope: RequestScope;
  /**
   * As the content gave it, resolved against `parent`'s own address. Never
   * an inherited key. The root's is the root without its query, which the
   * scope holds.
   */
  readonly address: string;
  /** The resource that named it (a tileset JSON, a glTF, a `layer.json`); undefined for the root. */
  readonly parent: ResourceRef | undefined;
  /**
   * Origins this resource inherits its parent's query on, beyond the
   * parent's own: a template's `{s}` hosts, a `layer.json`'s `tiles` hosts.
   * Undefined: the parent's origin only.
   */
  readonly inheritsOn?: ReadonlySet<string> | undefined;
}

/** What a scope is made from. */
export interface RequestScopeOptions {
  /** The content's root as given, keys included. Absent for a scope with no content. */
  readonly root?: string | URL | undefined;
  /**
   * The content's own headers: a `Credential`'s (`ResolvedAsset.credentials`)
   * or a plain record a loader was given. Bound to the root (`bindToSource`).
   */
  readonly headers?: Readonly<Record<string, string>> | undefined;
  /**
   * The provider its requests use, or how to read it per request. Default
   * `FetchProvider.default`, read per request.
   */
  readonly provider?: FetchProvider | (() => FetchProvider) | undefined;
  /** Its resolver's hook, if any. */
  readonly onAuthFailure?: AssetResolver["onAuthFailure"] | undefined;
  /** Releases the scope when it aborts (its content's own signal). */
  readonly signal?: AbortSignal | undefined;
}

/** A hook's answer on one origin. */
interface Answer {
  readonly credential: Credential;
  /** Its headers as sent there: bound to the refused URL, unless it lists origins. */
  readonly headers: Readonly<Record<string, string>>;
}

/** How a shared hook call ended. */
type Outcome =
  /** Something changed: send again with the current state. */
  | { readonly kind: "changed" }
  /** The hook answered nothing, or rejected: the refusal stands in this state. */
  | { readonly kind: "nothing" }
  /** A new root on another origin or path: refused, and reported. */
  | { readonly kind: "moved"; readonly message: string }
  /** The scope was released while it ran: nothing is recorded. */
  | { readonly kind: "aborted" };

/** One origin's hook call, for one state. */
interface Call {
  readonly state: string;
  readonly done: Promise<Outcome>;
  outcome?: Outcome;
}

/** A send's plan, with the state it was made in. */
interface ScopePlan extends RequestPlan {
  /** The composed URL's origin (`"null"` for an opaque one). */
  readonly origin: string;
  readonly state: string;
}

/**
 * What a content's requests share (see the module's header). Made once by
 * the content's opener, released with the content. Engine-internal: the
 * Viewer's bridge reaches it through `@cesium/core/internal`.
 */
export class RequestScope {
  /** The root's own resource; undefined for a scope with no root. */
  readonly resource: ResourceRef | undefined;
  /** The content's own headers, bound to its root. */
  readonly headers: Readonly<Record<string, string>> | undefined;
  readonly onAuthFailure: AssetResolver["onAuthFailure"] | undefined;
  readonly #root: URL | undefined;
  #rootGeneration = 0;
  readonly #provider: FetchProvider | (() => FetchProvider) | undefined;
  readonly #credential: Credential | undefined;
  readonly #controller = new AbortController();
  readonly #answers = new Map<string, Answer>();
  readonly #answerGenerations = new Map<string, number>();
  readonly #calls = new Map<string, Call>();

  constructor(options: RequestScopeOptions = {}) {
    if (options.root !== undefined) {
      const root = new URL(String(options.root), globalThis.location?.href);
      this.#root = root;
      this.resource = {
        scope: this,
        address: ownRootAddress(root),
        parent: undefined,
      };
    }
    this.headers = this.#root
      ? bindToSource(options.headers, this.#root)
      : options.headers;
    this.#credential = Credential.of(options.headers);
    this.#provider = options.provider;
    this.onAuthFailure = options.onAuthFailure;
    const signal = options.signal;
    if (signal?.aborted) {
      this.release();
    } else {
      signal?.addEventListener("abort", () => this.release(), { once: true });
    }
  }

  /** The root as given, keys included (a copy); a hook's new root's query replaces its query. */
  get root(): URL | undefined {
    return this.#root ? new URL(this.#root.href) : undefined;
  }

  /** Increases each time a hook's new root replaces the root's query. */
  get rootGeneration(): number {
    return this.#rootGeneration;
  }

  /** The provider its requests use. */
  get provider(): FetchProvider {
    const provider = this.#provider;
    return typeof provider === "function"
      ? provider()
      : (provider ?? FetchProvider.default);
  }

  /** Aborted when the content is released: pending hook calls and requests stop. */
  get signal(): AbortSignal {
    return this.#controller.signal;
  }

  /** Releases the scope: its pending hook calls and requests stop. */
  release(): void {
    this.#controller.abort(new DOMException("Released", "AbortError"));
  }

  /** @internal The root's current query pairs. */
  rootQuery(): ReadonlyArray<readonly [string, string]> {
    return this.#root ? [...this.#root.searchParams] : [];
  }

  /** @internal What a request for `resource` sends now. */
  plan(resource: ResourceRef): ScopePlan {
    const url = composeUrl(resource);
    const origin = originKey(url);
    const answer = this.#answers.get(origin);
    return {
      url,
      origin,
      headers: answer ? answer.headers : this.headers,
      state: this.stateOn(origin, answer),
    };
  }

  /**
   * @internal After a refusal no renewal fixed: whether to send again.
   * Asks the hook at most once per state of what `refusal`'s origin sends.
   */
  async refused(
    refusal: Refusal<ScopePlan>,
    kind: RequestKind,
    waiter: AbortSignal | undefined,
  ): Promise<boolean> {
    const hook = this.onAuthFailure;
    if (!hook) {
      return false;
    }
    const { plan } = refusal;
    const origin = plan.origin;
    if (this.stateOn(origin, this.#answers.get(origin)) !== plan.state) {
      // Refused in an older state: send again with the current one.
      return true;
    }
    let call = this.#calls.get(origin);
    if (!call || call.state !== plan.state) {
      call = this.ask(hook, origin, plan.state, {
        url: plan.url,
        origin,
        status: refusal.status,
        kind,
        headers: refusal.headers,
      });
    }
    const outcome = call.outcome ?? (await waitFor(call.done, waiter));
    switch (outcome.kind) {
      case "changed":
        return true;
      case "nothing":
        return false;
      case "moved":
        throw new FetchError(
          { kind: "http", status: refusal.status },
          outcome.message,
        );
      case "aborted":
        throw this.signal.reason;
    }
  }

  /** The state of what a request on `origin` would send. */
  private stateOn(origin: string, answer: Answer | undefined): string {
    const credential = answer ? answer.credential : this.#credential;
    return `${this.#rootGeneration}:${this.#answerGenerations.get(origin) ?? 0}:${credential?.generation ?? 0}`;
  }

  /** Starts the one hook call for `origin` in `state`. */
  private ask(
    hook: NonNullable<AssetResolver["onAuthFailure"]>,
    origin: string,
    state: string,
    failure: AuthFailure,
  ): Call {
    const signal = this.signal;
    const done = (async (): Promise<Outcome> => {
      let answer: AuthAnswer;
      try {
        signal.throwIfAborted();
        answer = await hook(failure, { signal });
      } catch {
        // A rejection is final for its state, unless the scope was released.
        return signal.aborted ? { kind: "aborted" } : { kind: "nothing" };
      }
      if (signal.aborted) {
        return { kind: "aborted" };
      }
      return this.apply(answer, failure);
    })();
    const call: Call = { state, done };
    this.#calls.set(origin, call);
    void done.then((outcome) => {
      call.outcome = outcome;
      if (outcome.kind === "aborted" && this.#calls.get(origin) === call) {
        this.#calls.delete(origin);
      }
    });
    return call;
  }

  /** Takes a hook's answer in. */
  private apply(answer: unknown, failure: AuthFailure): Outcome {
    if (answer === undefined || answer === null) {
      return { kind: "nothing" };
    }
    // By the engine's brand: a subclass's instance, or a forged prototype,
    // is no answer.
    if (isCredential(answer)) {
      const listed = credentialOrigins(answer);
      const origins = listed ? [...listed] : [failure.origin];
      for (const origin of origins) {
        this.#answers.set(origin, {
          credential: answer,
          headers: listed
            ? answer.headers
            : bindToSource(answer.headers, failure.url),
        });
        this.#answerGenerations.set(
          origin,
          (this.#answerGenerations.get(origin) ?? 0) + 1,
        );
      }
      return { kind: "changed" };
    }
    if (typeof answer === "object" && "root" in answer) {
      return this.newRoot((answer as { readonly root: unknown }).root);
    }
    // Anything posing as an answer is refused.
    return { kind: "nothing" };
  }

  /** A hook's new root: only its query is used, on the same origin and path. */
  private newRoot(given: unknown): Outcome {
    let root: URL | undefined;
    try {
      root =
        given instanceof URL || typeof given === "string"
          ? new URL(String(given))
          : undefined;
    } catch {
      root = undefined;
    }
    const current = this.#root;
    if (
      !root ||
      !current ||
      root.origin === "null" ||
      root.username !== "" ||
      root.password !== "" ||
      root.origin !== current.origin ||
      root.pathname !== current.pathname
    ) {
      const shown = root ? displayUrl(root) : "(not a URL)";
      return {
        kind: "moved",
        message: `request refused: the resolver's new root ${shown} moves the content to another origin or path, so it is refused`,
      };
    }
    current.search = root.search;
    this.#rootGeneration++;
    return { kind: "changed" };
  }
}

/**
 * A scope for a resolved asset and its resolver (`ResolvedAsset.credentials`
 * and `AssetResolver.onAuthFailure`), with the asset's URL as its root.
 */
export function requestScope(
  asset: Pick<ResolvedAsset, "url" | "credentials" | "fetch">,
  resolver?: Pick<AssetResolver, "onAuthFailure">,
  signal?: AbortSignal,
): RequestScope {
  const hook = resolver?.onAuthFailure;
  return new RequestScope({
    root: asset.url,
    headers: asset.credentials?.headers,
    ...(asset.fetch ? { provider: asset.fetch } : {}),
    ...(hook
      ? {
          onAuthFailure: (failure, init) => hook.call(resolver, failure, init),
        }
      : {}),
    ...(signal ? { signal } : {}),
  });
}

/** The root's resource of `scope`; throws for a scope with no root. */
export function rootResource(scope: RequestScope): ResourceRef {
  if (!scope.resource) {
    throw new Error("rootResource: the scope has no root");
  }
  return scope.resource;
}

/**
 * The resource `uri` names in `parent` (a tileset JSON's child, a glTF's
 * buffer), resolved by the URL standard against `parent`'s own address,
 * with no query merged.
 */
export function childResource(
  parent: ResourceRef,
  uri: string,
  inheritsOn?: ReadonlySet<string>,
): ResourceRef {
  return {
    scope: parent.scope,
    address: new URL(uri, parsed(parent)).href,
    parent,
    ...(inheritsOn ? { inheritsOn } : {}),
  };
}

/**
 * The own address `uri` names in `parent` (`childResource`'s address),
 * without making a resource: a tile's identity and its cache key.
 */
export function addressIn(parent: ResourceRef, uri: string): string {
  return new URL(uri, parsed(parent)).href;
}

/**
 * `base` as a resource: itself, or for an address (a test's tree, a
 * source's own tiles) a resource with no content scope.
 */
export function asResource(base: ResourceRef | string): ResourceRef {
  return typeof base === "string" ? scopeless(base) : base;
}

/**
 * A resource at `url` with no content: no root, no hook, no inheritance. Its
 * headers are its own request's, as today's direct requests: they are not
 * bound to `url` here, so a plain record goes wherever the request goes
 * (the caller binds them with `bindToSource` to limit them to an origin).
 */
export function scopeless(
  url: string | URL,
  headers?: Readonly<Record<string, string>>,
  provider?: FetchProvider,
): ResourceRef {
  const scope = new RequestScope({
    ...(headers ? { headers } : {}),
    ...(provider ? { provider } : {}),
  });
  return { scope, address: String(url), parent: undefined };
}

/**
 * The URL a request for `resource` is sent to: its own address with the
 * query it inherits added (see the module's header).
 */
export function composeUrl(resource: ResourceRef): string {
  const inherited = inheritedBy(resource);
  if (inherited.length === 0) {
    return resource.address;
  }
  const url = new URL(parsed(resource).href);
  const own = url.search;
  const missing = own
    ? inherited.filter(([key]) => !url.searchParams.has(key))
    : inherited;
  if (missing.length === 0) {
    return resource.address;
  }
  const extra = new URLSearchParams(missing as [string, string][]).toString();
  url.search = own ? `${own.slice(1)}&${extra}` : extra;
  return url.href;
}

/** What each resource's composition costs once per root generation. */
interface Composed {
  readonly generation: number;
  readonly query: ReadonlyArray<readonly [string, string]>;
}
const composedCache = new WeakMap<ResourceRef, Composed>();
const parsedCache = new WeakMap<ResourceRef, URL>();

/** `resource`'s own address, parsed once (against the page for a relative one). */
function parsed(resource: ResourceRef): URL {
  let url = parsedCache.get(resource);
  if (!url) {
    url = new URL(resource.address, globalThis.location?.href);
    parsedCache.set(resource, url);
  }
  return url;
}

/** The query pairs `resource` inherits (before its own keys win). */
function inheritedBy(
  resource: ResourceRef,
): ReadonlyArray<readonly [string, string]> {
  if (resource === resource.scope.resource) {
    return resource.scope.rootQuery();
  }
  const parent = resource.parent;
  if (!parent || !inherits(resource, parent)) {
    return [];
  }
  return composedQuery(parent);
}

/** `resource`'s composed query: its own pairs, then those it inherits that it lacks. */
function composedQuery(
  resource: ResourceRef,
): ReadonlyArray<readonly [string, string]> {
  const generation = resource.scope.rootGeneration;
  const cached = composedCache.get(resource);
  if (cached && cached.generation === generation) {
    return cached.query;
  }
  const own = [...parsed(resource).searchParams];
  const names = new Set(own.map(([key]) => key));
  const query = [
    ...own,
    ...inheritedBy(resource).filter(([key]) => !names.has(key)),
  ];
  composedCache.set(resource, { generation, query });
  return query;
}

/**
 * Whether `resource` inherits `parent`'s query: on `parent`'s origin, or on
 * one of its own `inheritsOn` origins. `data:` and `blob:` never do; an
 * opaque origin matches only `parent`'s own resource.
 */
function inherits(resource: ResourceRef, parent: ResourceRef): boolean {
  const url = parsed(resource);
  if (url.protocol === "data:" || url.protocol === "blob:") {
    return false;
  }
  const base = parsed(parent);
  if (base.origin === "null" || url.origin === "null") {
    return withoutQuery(url) === withoutQuery(base);
  }
  return (
    url.origin === base.origin ||
    (resource.inheritsOn?.has(url.origin) ?? false)
  );
}

function withoutQuery(url: URL): string {
  const bare = new URL(url.href);
  bare.search = "";
  bare.hash = "";
  return bare.href;
}

/** `root` (a URL as given) without its query: its own address. */
export function ownAddress(root: string): string {
  try {
    return ownRootAddress(new URL(root, globalThis.location?.href));
  } catch {
    return root;
  }
}

/** The root without its query: its own address. */
function ownRootAddress(root: URL): string {
  if (root.protocol === "data:" || root.protocol === "blob:") {
    return root.href;
  }
  const own = new URL(root.href);
  own.search = "";
  return own.href;
}

/** A URL's origin as the per-origin state keys it. */
function originKey(url: string): string {
  try {
    return new URL(url, globalThis.location?.href).origin;
  } catch {
    return "null";
  }
}

/** `done`, unless `signal` aborts first: then its reason. */
function waitFor<T>(
  done: Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T> {
  if (!signal) {
    return done;
  }
  signal.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    done.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

/** One request's options on the request path. */
export interface ResourceInit {
  readonly kind?: RequestKind;
  /** This request's `Accept` header. */
  readonly accept?: string | undefined;
  readonly signal?: AbortSignal | undefined;
}

/**
 * Sends `resource` with the one retry and no timers, for a caller that
 * reads the body as a stream; ends when its scope is released.
 */
function send(
  resource: ResourceRef,
  init: ResourceInit,
  signal: AbortSignal | undefined,
): Promise<Response> {
  const scope = resource.scope;
  const kind = init.kind ?? "other";
  const request: ProviderRequestInit = {
    kind,
    ...(init.accept ? { accept: init.accept } : {}),
    ...(signal ? { signal } : {}),
  };
  return sendBounded(
    scope.provider,
    request,
    () => scope.plan(resource),
    (refusal) => scope.refused(refusal, kind, signal),
  );
}

/**
 * The one way the engine requests content: `resource`, composed and sent
 * with its scope's credentials and hook, retried at most once, and bounded
 * by the fetch layer's three timers (`fetchBytes.ts`). Resolves with any
 * status, a 2xx with its whole body; rejects with a `FetchError` for a
 * timeout or a network failure, with the caller's reason for a cancel, and
 * when the scope is released.
 */
export async function fetchResource(
  resource: ResourceRef,
  init: ResourceInit = {},
  options: Pick<FetchOptions, "policy" | "originActiveAt"> = {},
): Promise<TimedResponse> {
  const released = resource.scope.signal;
  const caller = joined(init.signal, released);
  try {
    return await timed(
      (signal) => send(resource, init, signal),
      caller.signal,
      options,
    );
  } finally {
    caller.done();
  }
}

/** `fetchResource`'s body, rejecting with a `FetchError` outside 2xx too. */
export async function fetchResourceBytes(
  resource: ResourceRef,
  init: ResourceInit = {},
  options: Pick<FetchOptions, "policy" | "originActiveAt"> = {},
): Promise<FetchResult> {
  const response = await fetchResource(resource, init, options);
  if (!response.ok || response.bytes === undefined) {
    throw httpError(response, `request failed (${response.status})`);
  }
  return {
    status: response.status,
    headers: response.headers,
    bytes: response.bytes,
  };
}

/**
 * `fetchResource` as a `Response`, for code that reads one: its body
 * already read (none outside 2xx), its status and headers kept.
 */
export async function fetchResourceResponse(
  resource: ResourceRef,
  init: ResourceInit = {},
  options: Pick<FetchOptions, "policy" | "originActiveAt"> = {},
): Promise<Response> {
  return asResponse(await fetchResource(resource, init, options));
}

function asResponse(response: TimedResponse): Response {
  return new Response(
    NO_BODY.has(response.status) ? null : (response.bytes ?? null),
    { status: response.status, headers: response.headers },
  );
}

/**
 * A fetch bound to a content's request scope (CS-1626), given to a
 * provider's `fetchTile` and to a source (`SourceHost.fetch`): its requests
 * carry the content's credentials and inheritance, the one retry and the
 * fetch layer's timers. It resolves with the body already read (none
 * outside 2xx). A provider that ignores it and calls `FetchProvider.default`
 * still works, with no scope.
 * @experimental
 */
export type ScopedFetch = (
  url: string,
  init?: {
    readonly kind?: RequestKind;
    readonly accept?: string;
    readonly signal?: AbortSignal;
  },
) => Promise<Response>;

/**
 * A `ScopedFetch` for `scope`: each URL a resource under `parent` (default
 * the scope's root), resolved against its own address.
 */
export function scopedFetch(
  scope: RequestScope,
  kind: RequestKind,
  parent: ResourceRef | undefined = scope.resource,
  inheritsOn?: ReadonlySet<string>,
): ScopedFetch {
  return (url, init = {}) => {
    const resource: ResourceRef = parent
      ? {
          scope,
          address: new URL(url, parsed(parent)).href,
          parent,
          ...(inheritsOn ? { inheritsOn } : {}),
        }
      : { scope, address: url, parent: undefined };
    return fetchResourceResponse(resource, {
      kind: init.kind ?? kind,
      ...(init.accept ? { accept: init.accept } : {}),
      ...(init.signal ? { signal: init.signal } : {}),
    });
  };
}

/**
 * A request with no content scope through `provider` (default
 * `FetchProvider.default`, read per request), with no timers: the engine's
 * endpoint, reference-data and asset requests, which
 * `test/fetchSeam.test.ts` lists by name. A resolver passes the engine's
 * provider it was given (`AssetResolver.resolve`'s `init.fetch`, CS-269),
 * so the host's proxies, origin rules and hooks apply to its endpoint. Its
 * headers are its own, bound to it unless already bound.
 */
export function engineFetch(
  input: string | URL,
  init: ProviderRequestInit = {},
  provider?: FetchProvider,
): Promise<Response> {
  return send(
    scopeless(input, init.headers, provider),
    {
      ...(init.kind ? { kind: init.kind } : {}),
      ...(init.accept ? { accept: init.accept } : {}),
    },
    init.signal ?? undefined,
  );
}

/** A scope-less request, timed (`fetchResource` on `scopeless(url, headers)`). */
export function fetchTimed(
  url: string,
  init: ProviderRequestInit = {},
  options: FetchOptions = {},
): Promise<TimedResponse> {
  return fetchResource(
    scopeless(url, init.headers, options.provider),
    resourceInit(init),
    options,
  );
}

/** A scope-less request's body (`fetchResourceBytes`). */
export function fetchBytes(
  url: string,
  init: ProviderRequestInit = {},
  options: FetchOptions = {},
): Promise<FetchResult> {
  return fetchResourceBytes(
    scopeless(url, init.headers, options.provider),
    resourceInit(init),
    options,
  );
}

/** A scope-less request as a `Response` (`fetchResourceResponse`). */
export function fetchResponse(
  url: string,
  init: ProviderRequestInit = {},
  options: FetchOptions = {},
): Promise<Response> {
  return fetchResourceResponse(
    scopeless(url, init.headers, options.provider),
    resourceInit(init),
    options,
  );
}

function resourceInit(init: ProviderRequestInit): ResourceInit {
  return {
    ...(init.kind ? { kind: init.kind } : {}),
    ...(init.accept ? { accept: init.accept } : {}),
    ...(init.signal ? { signal: init.signal } : {}),
  };
}

/** A signal that aborts with either of two, and a way to stop listening. */
function joined(
  a: AbortSignal | undefined,
  b: AbortSignal,
): { signal: AbortSignal; done: () => void } {
  if (!a) {
    return { signal: b, done: () => {} };
  }
  const controller = new AbortController();
  const onA = () => controller.abort(a.reason);
  const onB = () => controller.abort(b.reason);
  if (a.aborted) {
    onA();
  } else if (b.aborted) {
    onB();
  } else {
    a.addEventListener("abort", onA, { once: true });
    b.addEventListener("abort", onB, { once: true });
  }
  return {
    signal: controller.signal,
    done: () => {
      a.removeEventListener("abort", onA);
      b.removeEventListener("abort", onB);
    },
  };
}
