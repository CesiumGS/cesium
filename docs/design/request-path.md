# One request path (design, 2026-11-29)

**What this holds:** how every request the engine makes goes through one function, and how that function applies the owner's credential choices (CS-1585 A, as amended on 2026-11-29). It is CS-1617's design, made against the code on main at `ff4cd5980b`, and checked again after merging main at `c2ad8e594c`, which changed no fetch code. Fix round 1 folds in the review's two Importants and its Minors, and the owner's answer on a tile's identity. It is design only: nothing here is built. It files one implementation item, named at the end.

**Why it exists.** CS-1517's rounds 3 to 7 each designed a rule about addresses or renewal, and each check found a fetch path the rule didn't reach yet. The second step back named the cause: the engine has no single place where a request is made, and the design gave the engine services' policy. This note creates that place first, and gives the engine only what it alone can know: the format's inheritance, origin-scoped header credentials, one bounded retry, and one display rule. Service policy goes to one hook.

**What it read.** `packages/core/src/io/` (`fetchProvider.ts`, `fetchBytes.ts`, `workerFetch.ts`, `resolveUri.ts`, `redirects.ts`, `worker.ts`, `WorkerPool.ts`, `gltfParse.ts`, `ion.ts`, `itwin.ts`, `moonMap.ts`); `packages/core/src/streaming/Tile.ts` and `Tileset3D.ts`; `packages/core/src/globe/` (`TerrainProvider.ts`, `TerrainSource.ts`, `ImageryProvider.ts`, `ionImagery.ts`, `GlobeImagery.ts`); `packages/core/src/source/types.ts` and `runtime.ts`; every other fetch site, listed in "Every fetch site". CS-1517's "Credentials and requests" and its appendix, "Inputs to the request-path design", now on main (`docs/design/content-profiles.md`). The two step-back notes from the orchestrator's session.

**What to read first.** "The shape in one page", then "The hook" and "What loaders and workers keep". The rest is detail.

## Not decided here

The owner's scope fence for this design (2026-11-29):

- Building it: the implementation item, which this design files.
- Profiles and resolvers: CS-1517.
- The folder provider: CS-1565. This note only says where its `parent` rides.
- ion's adapter: CS-1618. This note only gives the hook it answers.
- Shader trust for fetched content: CS-1587, F6.

The owner's decided choices stand as given, and this note designs to each: addresses as given; same-origin inheritance plus a template's own `{s}` hosts; header credentials scoped by origin; `Credential.query` gone; same-origin cookies and no Referer; one display rule; service policy as host adapters through one hook. Nothing in the code stops any of them from holding, so no decision goes back to the owner on them.

## The shape in one page

1. **One function makes every request.** `fetchResource(resource, init)` (working name; CS-102 names it) is the only caller of the provider's transport. `fetchTimed`, `fetchBytes`, `fetchResponse`, `engineFetch` and `FetchProvider.fetch` all become calls to it. It alone applies the inheritance, the credentials, the retry and the fetch defaults.
2. **A content's requests share one request scope.** The scope holds the content's current root address, its credentials, its provider, its hook, and the hook's answers by origin. One is made when a content is opened, and it is released with that content. Requests with no content (a resolver's endpoint, reference data, the engine's own files) use a scope with no root and no hook.
3. **A resource is its own address and its parent.** Loaders keep `ResourceRef`s: the address the content gave, resolved against its parent's own address by the URL standard, and a link to that parent. No loader or worker ever holds a URL with an inherited key or a header value in it. The request path composes the inherited query when it sends.
4. **One hook, on the resolver.** When a request is refused (a 401 that no renewal fixed, or a 403), the request path asks the scope's hook, `AssetResolver.onAuthFailure`, once per state of what it sent. The hook answers with a `Credential` for some origins, a new query for the root, or nothing.
5. **One retry per request, in all.** A refused request is sent at most once more, after a renewal or after the hook's answer, never both. The retry stays inside the request's own timers and its window slot.
6. **One display function.** Every URL the engine shows goes through `displayUrl`, which keeps the origin, the path and the query's names, and elides every query value. No header value is ever shown.

```ts
// Working names: the public API review (CS-102) names them.

/** What a content's requests share. Engine-internal: loaders get it through `@cesium/core/internal`. */
interface RequestScope {
  /** The root's address as given, keys included: the one place they live. A hook's new root's query replaces its query. */
  readonly root: URL | undefined;
  /** The provider its requests use: `ResolvedAsset.fetch` (CS-1545 A), else the engine's. */
  readonly provider: FetchProvider;
  /**
   * The content's own headers, bound to its root with `bindToSource`: a `Credential`'s
   * (`ResolvedAsset.credentials`), or a plain record a loader was given (`TilesetOptions.headers`).
   */
  readonly headers: Readonly<Record<string, string>> | undefined;
  /** Its resolver's hook, if any. */
  readonly onAuthFailure: AssetResolver["onAuthFailure"];
  /** Aborted when the content is released: pending hook calls and requests stop. */
  readonly signal: AbortSignal;
}

/** A resource: its own address, and where it was named. */
interface ResourceRef {
  readonly scope: RequestScope;
  /**
   * As the content gave it, resolved against `parent`'s own address. Never an inherited key.
   * The root's is the root without its query, which the scope holds.
   */
  readonly address: string;
  /** The resource that named it (a tileset JSON, a glTF, a `layer.json`); undefined for the root. */
  readonly parent: ResourceRef | undefined;
  /**
   * Origins this resource inherits its parent's query on, beyond the parent's own:
   * a template's `{s}` hosts, a `layer.json`'s `tiles` hosts. Undefined: the parent's origin only.
   */
  readonly inheritsOn?: ReadonlySet<string>;
}

interface AssetResolver {
  // …as today (`packages/core/src/source/types.ts`), plus:
  /** Service policy for a refused request of content this resolver resolved. */
  onAuthFailure?(failure: AuthFailure, init: { readonly signal: AbortSignal }): Promise<AuthAnswer>;
}

interface AuthFailure {
  /** The request's composed URL, before the host's `onRequest` hook and any proxy. */
  readonly url: string;
  /** `url`'s origin: the one the per-origin state and an answer's default binding use. */
  readonly origin: string;
  readonly status: 401 | 403;
  readonly kind: RequestKind;
  /** The refusal's headers (`WWW-Authenticate` among them). */
  readonly headers: Headers;
}

/** A `Credential` for the origins it lists (else the refused request's), a new root's query, or nothing. */
type AuthAnswer = Credential | { readonly root: URL } | undefined;
```

## The code today, and what each part becomes

| Part | Today | In the request path |
| --- | --- | --- |
| `fetchProvider.ts`: `FetchProvider.send` | Origin rules, the `onRequest` hook, a source's headers bound by origin (`bindToSource`, CS-966), the proxy, the credentials mode, the transport, redirects | Stays the transport layer, unchanged in what it decides. It takes a list of bound credentials instead of one record, and reports which were sent. It adds `referrerPolicy`. |
| `FetchProvider.fetch` | The one retry: renews a sent, renewable `Credential` after a 401 | The retry moves up into `fetchResource`, which adds the hook. `FetchProvider.fetch(url, init)` stays public, as a scope-less `fetchResource`, for a host's and a resolver's own requests (`init.fetch`). |
| `Credential` | Headers and query, origins, renew, generation | Headers, origins, renew, generation. `query` goes ("`Credential.query` and the proxy strip"). The brand is CS-1517's. |
| `fetchBytes.ts` | Three timers around `provider.fetch` | The same timers around `fetchResource`, which applies them itself; `fetchTimed`, `fetchBytes` and `fetchResponse` stay as its private parts. The renewal and the hook's call stay inside the time to first byte, as the renewal does today. |
| `resolveUri.ts` | Resolves a child and merges the base's query into it, on the base's origin | Splits in two. Reading content resolves by the URL standard only (`new URL(uri, parent.address)`), with no query merge. Sending composes the inherited query ("Composition at send"). The same-origin and opaque-origin rules move unchanged. |
| `redirects.ts` | Follows hops by hand for a request with a source's own headers; prints a URL without its query | Unchanged, except that its `display` becomes `displayUrl`, and each hop sends its rule's `referrerPolicy`. |
| `workerFetch.ts` | The page keeps a job's headers by scope; a worker sends a URL, a kind and the job's scope | The page keeps the job's `ResourceRef` by scope instead of its headers. A worker sends its URL and, for a nested resource, the parent it named ("What loaders and workers keep"). |

## What a content's requests share: the request scope

**One scope per opened content.** It holds what every request of that content needs and nothing else:

- **The root,** as its resolver gave it, keys included. It is the one place a content's inherited keys live. A hook's new root replaces its query.
- **The provider,** `ResolvedAsset.fetch` when the asset carries one (CS-1545 A, the folder provider's), else the engine's.
- **The content's headers,** bound to the root with `bindToSource` as today: a `Credential`'s (`ResolvedAsset.credentials`), which goes to the root's origin or to its own `origins`, or the plain record a loader was given, which goes to the root's origin.
- **The hook,** the content's resolver's `onAuthFailure`.
- **The hook's answers, by origin** ("The hook").
- **A signal,** aborted when the content is released.

**Who makes one.** The opener, once, from a resolved asset and its resolver:

- `SourceRuntime.open` makes the scope of every content opened through `engine.open`. A registered source's fetch (`SourceHost.fetch`, which nothing calls yet) is that scope's. So is the job of a source kind's decode: today `GltfSource`'s job carries the asset's URL and no headers, and `ResolvedAsset.credentials` is read nowhere, so a resolver's credential never reaches its content's requests. The scope carries it.
- Until CS-554 and CS-555 move 3D Tiles and the globe behind the seam, the Viewer's bridge resolves a tileset's or terrain's reference itself (CS-1517, "How the Viewer opens a profile's references"). It makes the scope with `requestScope(asset, resolver)` from `@cesium/core/internal`, and passes it to `Tileset3D.fromUrl`, `QuantizedMeshTerrain.fromUrl` and the imagery providers as an `@internal` option. So bridged content gets its resolver's hook, and no public option is added. The bridge's scope goes with the bridge.
- A public loader called directly with a URL and headers (`Tileset3D.fromUrl(url, { headers })`, `QuantizedMeshTerrain.fromUrl`, `new UrlTemplateImagery(…, { headers })`) makes its own scope from them, with no hook. Its requests compose, renew and display as every scope's do; a refusal that no renewal fixes stands, as today.
- Before CS-269, ion's imagery, the night lights, the Moon map and the bridge call `resolveIonAsset` directly (CS-1517's round 7 check). Their scopes have ion's credential and no hook, so they renew after a 401 exactly as today. CS-1618 gives them ion's hook through `ionProfile`'s resolver.

**Requests with no content.** A resolver's endpoint requests (CS-1517's `init.fetch`, and ion's and iTwin's endpoints today), reference data (`dataResources.ts`), shader assets, the decoders' wasm and the engine's own files use a scope with no root and no hook. No inheritance applies, and a 401 or 403 there goes to its caller, which made the request and handles it. The credentials (headers passed with the request, bound to it as today), the retry's bound, the defaults and the display rule all apply.

**Its lifetime.** A scope lives as long as its content. When the content is released (its source's `destroy`, a tileset's or terrain source's, its loader's abort, or its Viewer's or engine's end), the scope's signal aborts: a pending hook call sees its signal, its requests stop, and its worker scopes close. Nothing else holds a scope, so it is collected with its content.

## Resources: an address and a parent

**What a loader keeps.** Each resource's own address, as the content gave it, resolved against its parent's own address by the URL standard, and a link to its parent. A `Tile` keeps its content URI and a `ResourceRef` for the tileset JSON that named it, in place of `Tile.baseUrl`'s string. One `ResourceRef` per tileset JSON is shared by its tiles, so a tile costs one pointer, as `baseUrl` does today. A tile's `contentUrl` becomes its `ResourceRef`, made on use.

**The root's own address is the root without its query.** The scope holds the root's query, and composition adds it to the root's own request and to every request that inherits from it. So no loader-held URL carries the root's keys. That includes three public fields that hold the root, keys included, today: `Tileset3D.url`, `QuantizedMeshTerrain.url` and `TerrainSource.url`. They hold the root's own address, without its query. The code that reads them changes with them:

- `heightCaptures.ts` and `georeferenceTileset.ts` print them through `displayUrl`.
- `HeightClamping.ts` keys its caches on the tileset object rather than its URL, so two tilesets whose roots differ only in their query don't share a key.
- `tileContentIdentity` (`streaming/tilesetUpload.ts`) computes the source's identity once, at open, from the scope's root as given, by `canonicalSource`'s own rule, which keeps ion's `v` and drops the rest. `SceneItem.ts` computes an item's default key as `canonicalSource(host.tileset.url)`; it takes the scope's root as given too, never `Tileset3D.url`, so the key keeps ion's `v`. So identity is unchanged.

**Where a format puts a key in an address,** it stays there: a presigned child's own signature, a template whose own text carries a key, an iTwin export link's signature on its root. Those are the content's addresses, and they go out byte for byte.

**Composition at send.** When the request path sends a `ResourceRef`, it composes the URL:

1. Start from the resource's own address.
2. If the resource is on its parent's origin, or on one of its `inheritsOn` origins, add each of the parent's composed query keys that the address lacks. Its own keys win.
3. The parent's composed query is found the same way, up to the scope's current root.

That is `resolveUri`'s rule as built (same origin only, opaque origins matching only their own resource, `data:` and `blob:` untouched), applied at send instead of at read. So a grandchild inherits what its ancestors hold now, and a new root reaches the next request on every path. The composed query of each parent is cached on its `ResourceRef`, keyed by the scope's root generation, so a send costs one URL parse and one merge, and reading a tileset JSON costs one URL parse per child, less than `resolveUri`'s merge today.

**A template's own hosts.** A template's tiles are children of the resource that gave the template. They inherit on that resource's origin and on the origins the template itself names, and on no other:

- **Imagery templates with `{s}`:** the origins of the template expanded with each subdomain. The provider computes them once and gives them as `inheritsOn`.
- **A terrain `layer.json`'s `tiles` list:** each entry's origin, since the list names its hosts as a template's `{s}` does (a call, under "Settled here").
- **A template without `{s}` on another host** inherits nothing, by the owner's words.
- **A template a host passes directly** (`new UrlTemplateImagery(name, template)`) has no parent: its tiles carry the template's own query, as given, and inherit nothing.

Today this holds only in part, and by accident. `TerrainProvider.tileUrl` and `ionImagery.ts` build each tile with `new URL(path, base)`, which drops the base's query. A terrain tile on `layer.json`'s own origin still gets it, because `TerrainSource` gives each tile the source's URL as its `baseUrl`, and `Tile.contentUrl` runs `resolveUri` again. A tile on another `tiles` host gets nothing, and ion's TMS imagery tiles get nothing. And `Engine.addTerrain` builds `layer.json` from a base with `new URL("layer.json", base)`, which drops the base's own query. So this is a change for the hosts a template names and for ion's tile map: a root whose address carries a key now passes it to its tiles on its own hosts, as the owner chose. Quantized mesh's `extensions` parameter is the format's own addressing, like a template's tags, and stays in the tile's own address. `layer.json` is the base's child, and inherits its query on its origin.

**A tile's identity** is its own address before inheritance (the owner's answer, 2026-11-29: "Own address (Recommended)"). The root's inherited keys, and any new root, never enter it. A query the tile's own address carries does: a map service's extent and size, a child's own session (Google's `session`), and a key in a template's own text. So reopening a content whose service hands out new sessions, or a host that rebuilds a template with a new key, gives new identities. That follows from "own address", and it is the intended outcome. Composition at send gives this reading with no extra rule.

**Its limits, as CS-1517's round 7 stated them, still hold:**

- **A whole-query signature.** When a presigned child lacks a key its parent has, inheritance appends it, and a signature over the whole query refuses the request. This is today's behavior in 2.0 and in CesiumJS.
- **A shared origin.** The boundary is the origin, not the path, so on path-style buckets another tenant's path inherits the root's key.

## Credentials

**As built, applied per scope.** A content's `Credential` is CS-966's: headers, the origins they go to (its own list, else its root's origin), and a renew function. A template imagery provider's `headers` are bound to the template's own hosts (its `{s}` expansions) by a `Credential` that lists them; today `UrlTemplateImagery` passes them unbound, which sends them to whatever URL a request ends at. The provider checks each request's credentials on the URL the host's `onRequest` hook leaves and on every redirect hop, as today. A scope adds only the hook's answers, which are `Credential`s too, so every header a content sends is a `Credential`'s, scoped by CS-966's rules. No new scoping rule is added.

**One content credential per origin.** The provider's order stays: origin-rule headers, then the host's `onRequest` hook, then the content's headers. On the origins an answer from the hook covers, the answer replaces the content's headers whole, and nowhere else. So each request sends at most one content-side set of headers, and "the credential whose header was sent" always names one credential: the answer on its origins, the content's own elsewhere. Only that one renews there: the answer, if it is renewable, until a later answer replaces it. The content's own credential still renews on the origins no answer covers.

**Cookies and Referer.** Engine requests keep the browser's `credentials: "same-origin"` default, as built: no rule, no mode. Every request the provider sends gets `referrerPolicy: "no-referrer"`, a change from today. `OriginRule` gains `referrerPolicy`, for a server that checks the Referer. Both are read from the rule of the origin the request is actually sent to (the proxy's, when there is one), and on each redirect hop the provider follows, from that hop's rule. Its limit: on a redirect the browser follows itself, the redirect response's own `Referrer-Policy` header replaces the request's policy for the next hop (Fetch's HTTP-redirect fetch). So "no Referer" holds up to what a redirecting server sets. The page's URL is the most such a server's next hop can see.

## The hook

**Where it lives: on the resolver.** `AssetResolver.onAuthFailure` answers for every scope its resolver's assets made. So the hook follows the token: a second ion token is a second resolver with its own hook (CS-1517), and `checkResolver` can test a provider's adapter with the same kit. There is no second hook on `FetchProviderOptions`: content with no resolver of its own is the URL resolver's, which has no hook, and a host that wants policy for plain URLs writes a resolver that claims them (`defineResolver`'s `accepts` as a function). That covers content opened through `engine.open` and the Viewer's bridge. A host that calls a loader directly (`Tileset3D.fromUrl`, `new UrlTemplateImagery`) gets a scope with no hook: its renewable `Credential` still renews, and any other refusal stands. The host's existing `onRequest` and `onResponse` hooks stay as built; they sign and observe, and never answer a refusal.

**When it's called.** For a request of a scope with a hook, after the server refuses it:

- **A 401.** If a renewable `Credential`'s header was sent, that credential renews first, as built. If it renews, the request is retried, and the hook isn't called. If it doesn't renew, or no renewable credential's header was sent, the hook is called.
- **A 403.** The hook is called. A renewal never runs on a 403, as today.
- **Through a bare proxy,** a request sent with no credentials because no origin rule allows the proxy them (`OriginRule.allowCredentials`), the hook isn't called, as a renewal isn't today: no answer could reach that request. The refusal stands. A host whose proxied content needs authority gives its proxy that rule.
- **Anything else,** a 400 included, isn't a refusal of authority, and goes to the content's own failure handling, as today. A map service answers out-of-matrix tiles with 400 (CS-1517's round 4 check), so a 400 trigger would have no bound.

**What it gets.** `AuthFailure.url` is the request's composed URL before the host's `onRequest` hook changes it, and before any proxy: the URL the content and its own service gave. `origin` is that URL's origin, and the per-origin state and an answer's default binding use it, so a hook that moves requests to a mirror doesn't split one origin's state in two. It also gets the status, the kind and the refusal's headers. The hook is the resolver's own code, for its own service's content, so it gets the URL its own service gave. It never gets a header value the engine added: an answer is new values, never a read of old ones.

**What it may answer:**

- **A `Credential`.** Its headers go to the origins it lists, else to `AuthFailure.origin` alone, bound with `bindToSource` to `AuthFailure.url` as a source's headers are. On each origin it covers it replaces the content's headers whole, and the scope's earlier answer there; it changes nothing on other origins. It may be renewable: a later 401 on those origins renews it, and only it, under CS-966's rule. It is copied in by its brand (CS-1517's `ResolvedAsset` schema), and anything posing as one is refused.
- **A new root,** `{ root }`: an absolute, hierarchical URL with no userinfo, with the current root's origin and path. Only its query is used: it replaces the root's query, and every later request inherits from it, while every resource keeps its own address. Children were resolved against the old root's address, so a new path could never reach them. A root with another origin or path is refused: the refusal stands, and the content reports it through the display rule, as a root that moved. This is the answer for a content whose children inherit a key that expires: iTwin's export link, whose signature lasts about an hour (`io/itwin.ts`), or a container signature on a host's own store.
- **Nothing** (`undefined`, or a rejection). The refusal stands as a `FetchError` of kind `"http"`, and a rejection is final for that state, so an adapter retries its own brief failures before it rejects.

**Shared, and called once per state.** The hook is called at most once for each state of what a request on an origin would send. That state is the scope's root generation, its answer on that origin, and the generation of the one credential that applies there. Requests refused in the same state share one call. A request refused in an older state is retried with the current state, without a call. After nothing, later refusals in the same state fail without a call; any change to the state (a renewal, a host's `rotate`, an answer on that origin, a new root) opens one new call. So a content that spans origins keeps one answer per origin, and the requests in flight on one origin never lose another's (CS-1517's round 7 check, the candidate fix taken whole).

**Its time, and its waiters.** A shared call belongs to no one request, as CS-966's shared `refresh` doesn't (`Credential.renew`, which takes no request's signal). So:

- The call gets the scope's signal alone, aborted only when the content is released.
- Each waiter's own signal and timers (the time to first byte, rearmed while its origin answers others, up to its limit, and the hard cap, `fetchBytes.ts`) end only that waiter's wait. A tile canceled while it waits gives up its wait, and the call goes on for the others.
- A call that ends by abort records no answer for its state, so the next refusal makes one new call. "Nothing" is recorded only when the hook itself returns nothing or rejects for a reason other than that abort.

No new timer is added.

## The retry's bound

- **Each request is sent at most twice.** The second send follows a renewal or the hook's answer, never both, and never a second of either. A second refusal stands, and doesn't go to the hook.
- **Each origin's hook calls are bounded by its state changes,** above. A hook that answers each call with a new `Credential` that is refused still costs each request two sends.
- **The retry keeps its slot.** It stays in the request's slot of its origin's window (`RequestScheduler`, CS-146), as the renewal does today, so it never adds requests in flight.
- **It doesn't multiply with the episode's retries.** A 401 or 403 that stands is final for the tile's episode (CS-147, planned): it isn't one of the transient failures the episode retries, and the implementation item states it in `fetchFailure.ts` where CS-147 will read it.

## What loaders and workers keep

**Loaders keep `ResourceRef`s, never composed URLs.** A tileset keeps one per JSON (root and external), a tile its content URI and its JSON's ref, terrain its `layer.json`'s ref and its templates, an imagery provider its root's ref (if it has one) and its template. A loader that needs a URL as a key (a cache, a request window's origin) uses the resource's own address. `Tile.contentOrigin`'s fast path still reads the parent's origin without parsing.

**Workers keep addresses as the content gave them, and nothing more.** A worker that parses a glTF or an i3dm resolves its buffers, images and external glTF by the URL standard against the address it was given, and asks the page for bytes. It never sees an inherited key or a header.

- **The job.** `WorkerPool` already strips a job message's `headers` and keeps them on the page (`server.open(id, headers)`). It keeps the job's `ResourceRef` instead (`server.open(id, resource)`), and the worker gets that resource's own address.
- **A worker's request** (`WorkerFetchRequest`) keeps `url`, `kind`, `accept` and `scope`, and gains an optional `parent`: the own address of the resource that named the URL, when that isn't the job's resource (an i3dm's external glTF naming its buffers).
- **The page checks the parent.** It accepts a `parent` only if it served that address in that job, and otherwise takes the job's resource as the parent. So a worker can't claim a parent it wasn't given, which is what CS-1565's parent rule needs from the relay.
- **Then the page composes,** as for any request, from the scope the job's resource belongs to. The reply is unchanged.

**The folder provider's `parent`.** Every `ResourceRef` names its parent, so the request path passes `parent` to the provider on every request, a worker's included. CS-1565 adds `ProviderRequestInit.parent` and the folder provider's check of it; this design only carries it. A cache or a deduplication of requests above the provider keys on the scope and the parent as well as the address, so a refused request can't be answered from another content's result.

## The display function

`displayUrl(url)` gives the only text the engine prints for a URL. Its output:

| Input | Output |
| --- | --- |
| `https://user:pw@a.test:8443/t/tileset.json?key=K&session=S#x` | `https://a.test:8443/t/tileset.json?key=…&session=…` |
| `https://a.test/t.json?flag&v=2` | `https://a.test/t.json?…&v=…` |
| `https://a.test/t.json?secret=&v=2` | `https://a.test/t.json?…&v=…` |
| A query name over 32 characters | `…` in that name's place, for that part only |
| `https://a.test/t.json?` or no query | `https://a.test/t.json` |
| `data:image/png;base64,iVBOR…` | `data:image/png,…` |
| `blob:https://a.test/0f3c…` | `blob:https://a.test/…` |
| `file:///home/me/city/tileset.json` | `file:///…/tileset.json` |
| Another scheme (`ellipsoid:`, `urn:…`) | the scheme and `…` (`urn:…`) |
| A URL that doesn't parse, against the page's URL | `(a URL that doesn't parse)` |

- **Names are kept, values never.** The engine can't tell a secret value from another, so it elides all of them: no list of names. A part with no `=`, or with `=` and nothing after it (`?secret=`), is elided whole, since its name may be the token, and so is a name over 32 characters.
- **The path is shown,** percent-encoded as the URL holds it, because a path is how a person finds a failing resource. That is its limit: a token in a path segment is shown. The other limit is the platform's: Resource Timing entries show every raw URL to any script in the page, and no engine can hide them.
- **Header values are never shown,** as the provider holds today.
- **Where it applies:** every URL in engine-made text. That is an error's message, a warning, an event, the inspector, a log line, a worker's message, and a name the engine makes from a URL. It replaces `redirects.ts`'s own `display` (which drops the query whole) and the places that show a URL raw today, which "Every fetch site" lists. Two are not messages:
  - The tileset's `"request"` event (`streaming/tilesetLoad.ts`) hands listeners the full content URL, query included. It carries `displayUrl` of the resource's own address.
  - `georeferenceTileset.ts` uses `tileset.url` as a reference frame's fallback name, so every later message that names the reference frame repeats the URL. The fallback name is `displayUrl`'s output.
- **A URL kept as a key is not shown,** and keeps the own address: `HeightClamping.ts`'s cache key and a tile's identity.
- **The guard is a seam test,** `test/displaySeam.test.ts`: a scan of `packages/*/src` that fails, naming the line, on a URL-named value (`url`, `uri`, `href`, `src`, `address`) put into a message's text other than through `displayUrl`. Behind it, a canary test per fetch path proves the claim.

## `Credential.query` and the proxy strip

**`Credential.query` goes.** So do `CredentialValue.query`, `withQuery`, and `send`'s branch that adds a credential's query to a URL. Its one user is Bing's metadata request (`globe/ionImagery.ts`), which puts ion's Bing key in the metadata URL it builds, as its endpoint gave it. That request is a scope-less endpoint request, like ion's own. The tile template its response gives has no parent, like a template a host passes directly, so Bing's tiles inherit nothing and carry no key, as today, though their `{subdomain}` hosts are `{s}`-style. One consequence of the owner's choice: the host's `onRequest` hook now sees Bing's key in the metadata URL, where today the credential's query was added after the hook ran. `ImageryProvider.tileUrl`'s and `UrlTemplateImagery`'s comments say the opposite of today: a key a service wants in the query is part of the address as given, and authority that renews belongs in a `Credential`'s headers. `test/fetchProvider.test.ts` and `test/imageryProviderSeam.test.ts` replace their `query` credentials with a key in the URL: it is sent as given, displayed elided, and stripped at a bare proxy.

**The proxy strip stays, for that hop alone.** Through a proxy that no origin rule allows credentials (`OriginRule.allowCredentials`), the provider sends a bare request, and `withoutTokens` removes `CREDENTIAL_PARAMETERS` and the `x-amz-` and `x-goog-` prefixes from the target URL it forwards. It is a rule about what a third party on the path receives, not about what the engine shows, so the display rule doesn't replace it, and eliding every value there would break services addressed by their query. Two things change:

- It loses its credential argument (`isCredentialParameter(name)` alone), since no credential has a query.
- It strips the composed URL, so inherited keys under a listed name don't reach a bare proxy. That is what it does today, when inherited keys were baked into the URL.

Its limit is the name list's: a key under another name reaches the proxy. A host whose proxied content needs a key, or must not leak one, writes an origin rule for its proxy. A Bing key is under `key`, so a bare proxy strips it, as it strips today's credential query.

**The public surface.** What `npm run surface` will show (`api/surface.txt`):

- **Removed:** `Credential.query` and `CredentialValue.query`.
- **Added, experimental (CS-1546 A):** `OriginRule.referrerPolicy`; `AssetResolver.onAuthFailure`, with `AuthFailure` and `AuthAnswer`.
- **A scope-bound fetch for `fetchTile`.** `ImageryProvider.fetchTile` and `TerrainProvider.fetchTile` are seams hosts implement, and the scope is internal. So each gains a last argument, a fetch function bound to its provider's scope (`(url, init) => Promise<Response>`, working name `ScopedFetch`), and a provider's own requests go through it. A `fetchTile` that ignores it and calls `FetchProvider.default` still works, scope-less.
- **`SourceHost.fetch`'s type** changes from `FetchProvider` to the same `ScopedFetch`, bound to the opened content's scope.
- **The tileset's `"request"` event's `url`** becomes `displayUrl`'s text, not a fetchable URL.
- **`Tileset3D.url`, `QuantizedMeshTerrain.url` and `TerrainSource.url`** hold the root without its query.
- **`@cesium/crs`:** a georeferenced tileset's fallback reference frame name, made from its URL, becomes `displayUrl`'s text.

The changeset names each.

## Every fetch site

Each goes through `fetchResource`, with the scope and the parent listed. "Shows a URL" means its messages move to `displayUrl`.

| Subsystem | Site | Today | In the request path |
| --- | --- | --- | --- |
| 3D Tiles | `streaming/Tileset3D.ts` (`load`), `streaming/Tile.ts` (`fetchTilesetBytes`, CS-1437), `streaming/tilesetLoad.ts` (an external tileset) | `fetchTimed` with a URL from `resolveUri`, headers bound to the root | The content's scope; each JSON a `ResourceRef` whose parent is the JSON that named it |
| 3D Tiles | `streaming/Tile.ts` (`contentUrl`, `findOrigin`), `streaming/tilesetUpdate.ts` (`treeFromJson` takes `contentUrl` as its children's base) | `resolveUri(contentUri, baseUrl)`, so keys chain down through baked bases | `ResourceRef(contentUri, the JSON's ref)`; `baseUrl` goes |
| 3D Tiles | `streaming/tilesetLoad.ts` (the `"request"` event) | The full content URL, query included, to listeners | `displayUrl` of the own address |
| 3D Tiles | `tiles/fullDetail.ts` | `engineFetch`, `resolveUri(uri, url)` per tile while it walks | `ResourceRef`s under the root's |
| glTF | `io/gltfParse.ts` (buffers, images, an i3dm's external glTF), in a worker; `gltf/gltfDecoder.ts` | `resolveUri(uri, base)`, then `workerFetch` by the job's scope | `new URL(uri, base)`; the request names its parent when it isn't the job's resource |
| glTF | `Engine.loadGltf` (`scene/engineContent.ts`) | A job with headers bound to the model URL | A scope from the model URL and its headers, no hook |
| glTF | `gltf/GltfSource.ts` | A job with the asset's URL and no headers | The opened content's scope, its credential included |
| Terrain | `scene/engineContent.ts` (`addTerrain`) | `new URL("layer.json", base)`, dropping the base's query | `layer.json` as the base's child, inheriting on its origin |
| Terrain | `globe/TerrainProvider.ts` (`QuantizedMeshTerrain.fromUrl`, `tileUrl`) | `engineFetch` for `layer.json`; `new URL(path, this.url)` per tile; headers bound to `layer.json` | The content's scope; tiles inherit on the `tiles` list's hosts |
| Terrain | `globe/TerrainSource.ts` (`url`, `addChild`, `loadTile`, `fetchOwn`) | `layer.json`'s URL as each tile's `baseUrl`; a decode job with the provider's headers | The root's `ResourceRef` as each tile's parent; the job keeps the tile's ref; `fetchTile` gets a `ScopedFetch` |
| Imagery | `globe/ImageryProvider.ts` (`UrlTemplateImagery`), `globe/GlobeImagery.ts` (a tile's job, `fetchOwn`), `globe/cityLight.ts` | The expanded template; the provider's headers, unbound; the night lights' fetch with no window or cancel | The provider's scope, headers bound to the template's hosts; `inheritsOn` from its `{s}` hosts when it has a parent |
| Imagery | `fetchTile` providers | Their own `FetchProvider.default` requests with their `headers` | A `ScopedFetch` bound to the provider's scope, given to `fetchTile` |
| Imagery | `globe/ionImagery.ts` (ion's TMS and `tilemapresource.xml`; Bing's metadata and tiles) | `new URL(…, base)`; Bing's key as a credential query | ion's scope, TMS tiles under its root; Bing's metadata scope-less, with the key in its URL; Bing's template with no parent, so its tiles carry none |
| ion and iTwin | `io/ion.ts` (`ionEndpoint`, `resolveIonAsset`), `io/itwin.ts` (`resolveITwinIModel`) | `engineFetch` with an unbound bearer header; ion's external assets and iTwin's signed link keep their keys in the URL, baked into every child | Scope-less endpoint requests; each asset's scope holds its root, keys as given, and its credential |
| The night lights and the Moon map | `io/moonMapLoad.ts`, `io/moonMap.ts` (`resolveMoonName`), `io/moonMapWorker.ts` | `resolveIonAsset`, `resolveUri`, `workerFetch` | ion's scope; the worker's requests under the job's `ResourceRef` |
| Decoders | `io/decoderWasm.ts` | With no decoder data provider, `engineFetch` **inside the content worker**, so the worker's own default provider and global `fetch`: the page's rules and hooks never see it | Through the page, as every worker request: the worker relay, kind `"engine"`, scope-less |
| Decoders | `io/worker.ts` (a registered decoder's requests), `io/stylingRuntime.ts` | `workerFetch` by the job's scope | Under the job's `ResourceRef` |
| Reference data | `io/dataResources.ts` (`HttpDataProvider`), `crs/engineering/proj.ts`, `frames` loads, `Engine.setSkyPack` | `engineFetch`, kind `"data"` or `"asset"`; the worker data relay by name | Scope-less |
| Star map | `Engine.setStarMap` | `workerFetch`, kind `"asset"`, no headers | Scope-less, through the relay |
| Shaders | `scene/ShaderBindings.ts` (a texture a shader names) | `engineFetch`, kind `"asset"` | Scope-less; CS-1587 decides its trust |
| Source runtime | `source/runtime.ts`, `scene/engineSources.ts` (`SourceHost.fetch`) | `FetchProvider.default`, called by nothing yet | A `ScopedFetch` bound to the opened content's scope |
| ui | `ui/src/viewerGlobe.ts`, `ui/src/Viewer.ts` (the bridge; ion's imagery, night lights and terrain) | `resolveIonAsset`, then a URL and headers to the loaders | `requestScope(asset, resolver)`, passed to the loaders |
| ui | `ui/src/Viewer.ts` (the bundled small Moon map; the dev sky pack's manifest) | The global `fetch` | Scope-less, kind `"engine"` and `"data"` |
| URLs in text | `io/redirects.ts` (`display`), `scene/heightCaptures.ts`, `crs/engineering/georeferenceTileset.ts` (messages and a reference frame's fallback name), `io/moonMap.ts` (no tiles at a level) | Raw, or the query dropped | `displayUrl` |

**Outside the request path, on purpose:**

- **Code, not content.** Module imports (`import(url)` for decoder and kind modules, the Slang factory, the b-rep kernels), the Emscripten loaders' own wasm fetches, and `new Worker(…)` go through the browser's module loader. They load the engine's and the host's code, which the page's content security policy governs. They carry no content credential, and the provider's rules don't apply to them. A host that must proxy them configures its bundler or server.
- **Development tools.** `ui/src/recorder.ts` posts the inspector's recordings to the local dev server. It is development-only, never in a build, and carries no content. The seam test lists it by name.
- **Images the browser loads.** A credit's logo is an `<img>` the browser fetches, as a page's own image is.

The implementation item's first step checks this table against the code at its base commit. `test/fetchSeam.test.ts` already fails on a direct `fetch` outside the provider. It gains a second rule, on the seam that caused the patch chains: a loader fetching its own URL. It fails, naming the line, on a call to `engineFetch`, `FetchProvider#fetch`, `fetchTimed`, `fetchBytes` or `fetchResponse` anywhere in `packages/*/src` outside `io/requestPath.ts`, except at the scope-less sites it lists by name, each with its reason: the "Scope-less" rows above and the endpoint requests of ion, iTwin and Bing. A new scope-less site can't join without a reason there, as the test's `PENDING` list works today.

## How the appendix's findings are met

| Finding (CS-1517) | Met by |
| --- | --- |
| Round 3: template content can't carry a query key once `Credential.query` goes | A template's tiles inherit their parent's keys on the template's own hosts |
| Round 3: display edge cases; three raw prints; keys reaching workers | `displayUrl`'s table; the raw prints move to it; workers get own addresses only |
| Round 4: re-resolving the root can't be built for loaders and host-built providers | The engine never re-resolves. A hook's new root, or a host that reopens its content, replaces it |
| Round 4: a 403 or 400 trigger has no bound; a 401 fired both renewals | 401 and 403 only; a renewal first, the hook only if it didn't renew; one retry in all |
| Round 4: `referrerPolicy` through a proxy and on hops | The rule of the origin actually sent to, and each hop's rule |
| Round 5: terrain bakes the root into each tile; a renewal never reaches it | Nothing is baked: tiles keep own addresses, and the root is composed at send |
| Round 5: a reload on a moved root has no actor and no bound | No reload: a new root keeps its origin and path, and only changes what is inherited |
| Round 6: no holder for a content's root and hook; format-given keys | The request scope; format-given keys are the content's own addresses |
| Round 6: the hook's headers had no origin scope; stragglers | An answer is a `Credential`, scoped by CS-966; older-state requests retry without a call |
| Round 7: one answer per content fails across origins and against a renewable credential | Answers by origin; a refusal goes to the credential whose header was sent |
| Round 7: a record's lifetime; a second way in; no resolver before CS-269 | The scope's signal and release; `requestScope` stays internal; hookless scopes before CS-269 |
| Round 7: requests with no record; "nothing" ends a generation; caches key on the record | Scope-less requests; "nothing" holds for its state; caches key on scope and parent |

**What this design doesn't recover.** Content-given addresses that expire, such as a presigned child's own signature or a session in a child tileset's address, can't be renewed by a credential or a new root's query: only the parent's content can sign them again. The step back the owner approved said `onAuthFailure` covers them; in this design it doesn't. That goes to the owner, under "For the owner".

## Settled here

Each is cheap to change, and the owner can overrule it from the digest:

- A terrain `layer.json` whose `tiles` list names several hosts inherits on each of them, as a template's `{s}` hosts do. `hitld rights who` gives this to the system.
- The hook lives only on the resolver. There is no host-level `onAuthFailure` on `FetchProviderOptions`; a host's policy for plain URLs is a resolver that claims them.
- The hook is called for a 401 that no renewal fixed and for a 403, never for a 400.
- A new root must keep the current root's origin and path; only its query is used.
- On the origins an answer covers, it replaces the content's headers whole, and only it renews there.
- A shared hook call takes the scope's signal alone; a waiter's cancel ends only its own wait, and an aborted call records no answer.
- A refusal through a bare proxy calls neither a renewal nor the hook.
- `AuthFailure.url` is the composed URL before the host's `onRequest` hook.
- The root's own address is the root without its query, in every loader-held field.
- Bing's metadata request is scope-less, and its template has no parent.
- `fetchTile` and `SourceHost.fetch` get a fetch bound to their scope (`ScopedFetch`).
- After the hook answers nothing, later refusals in the same state fail without a call.
- The request scope and `ResourceRef` are engine-internal; the Viewer's bridge reaches them through `@cesium/core/internal`.
- `displayUrl` keeps query names up to 32 characters and the path; it elides every value.
- The proxy strip keeps its name list, for the bare proxy hop alone, applied to the composed URL.
- A worker may name a parent only among the addresses the page served in its job.
- The decoders' wasm is fetched through the page's provider, like every other worker request.
- The tileset's `"request"` event and a URL-derived reference frame name carry `displayUrl`'s output.
- Module imports, Emscripten's own wasm loads, credit images and the development recorder stay outside the request path, each named.
- `packages/ui/src` joins the fetch seam test's scan.

## For the owner

- **Expired child addresses** (the step back said `onAuthFailure` covers them; here it doesn't). A presigned child's own signature, or a session in a child tileset's address, expires, and no credential or root query can renew it. Only re-reading the parent's content signs it again.
  - **The owner chose A (2026-11-29, in orch-11's session, through the question tool: "Stated limit (Recommended)").** B was passed over.
  - **A. (Recommended) A stated limit.** The refusal stands, the tile shows as failed, and a host whose service does this reopens the content. CesiumJS doesn't recover them either. It adds nothing to the design. iTwin's export, whose signature children inherit from the root, is covered by a new root's query, so no service the engine ships needs more today.
  - **B. The smallest rule that covers them: a fourth answer, `"reopen"`.** The scope's opener (`SourceRuntime.open`, or the Viewer's bridge) releases the content and opens its reference again, at most once per scope, and the new content gets new identities for its children, by the owner's "own address". It needs an opener for every content kind, and a public loader called directly has none, so it is the one piece of added policy here.

## Decisions the owner made

- **A tile's identity (2026-11-29: "Own address (Recommended)").** A tile's identity is its own address before inheritance. Inherited keys and a new root's query never enter it; a query the tile's own address carries does, a child's own session and a key in a template's own text included. The option not taken: every query ignored, as "imagery identity ignores the query" reads literally, which would merge tiles that differ only in their query.

## The implementation item

**"One request path: every engine fetch goes through one function that applies the owner's credential choices"** (CS-191; needs CS-1617). It replaces every earlier request-path item text. CS-279, CS-1565 and CS-1618 need it.

- **Touches:**
  - every fetch site in "Every fetch site";
  - `packages/core/src/io/`: `fetchProvider.ts`, `fetchBytes.ts`, `fetchFailure.ts`, `workerFetch.ts`, `resolveUri.ts`, `redirects.ts`, `WorkerPool.ts`, `decoderWasm.ts`, and a new `requestPath.ts` and `displayUrl.ts`;
  - `packages/core/src/globe/ImageryProvider.ts` and `TerrainProvider.ts` (`fetchTile`'s `ScopedFetch`, the comments on keys);
  - `packages/core/src/source/types.ts` and `runtime.ts` (`onAuthFailure`, `SourceHost.fetch`);
  - `packages/core/src/streaming/tilesetUpload.ts` and `scene/HeightClamping.ts` and `scene/SceneItem.ts` (identity, cache keys and an item's default key without the root's query);
  - `packages/crs/src/engineering/georeferenceTileset.ts`;
  - `packages/ui/src/viewerGlobe.ts` and `Viewer.ts`;
  - the tests named below, `api/surface.txt`, and the handbook's architecture tab.
- **Done when:**
  - Every site in the table goes through `fetchResource`. `test/fetchSeam.test.ts` scans `packages/ui/src` as well as the others, and fails, naming the line, on a call to `engineFetch`, `FetchProvider#fetch`, `fetchTimed`, `fetchBytes` or `fetchResponse` outside `io/requestPath.ts`, except at the scope-less sites it lists by name with their reasons. A planted bypass (a loader calling `engineFetch` with its own URL) fails it.
  - The decoders' wasm is fetched through the page, not from inside the worker, and a source kind's decode job carries its resolver's credential through its scope.
  - **A planted test per path,** each with a canary key in the root's query and a canary header value: 3D Tiles (root, an external tileset, a tile's content, and `tiles/fullDetail.ts`'s full-detail load), glTF in a worker (a buffer, and an i3dm's external glTF's buffer), terrain (`layer.json` and a tile on a second `tiles` host), imagery (a `{s}` template under a root, a `fetchTile` provider through its `ScopedFetch`, ion's TMS, Bing's metadata and a Bing tile), the night lights and the Moon map, a decoder job and the decoders' wasm, a `GltfSource` opened through a resolver with a credential, reference data, a shader asset, a source's `SourceHost.fetch`, and a resolver's endpoint. Each test checks that the key reaches only the hosts the owner's rule allows; that no loader-held URL (`Tileset3D.url`, `QuantizedMeshTerrain.url` and `TerrainSource.url` included) and no worker message holds the canary; and that a failure's message, `cause` and `stack`, and the `"request"` event, show it only elided.
  - **The hook's kit row**, with the per-origin answers:
    - Requests refused together share one call per origin, and a content across two origins keeps both answers.
    - The first waiter is canceled, or its time to first byte fires, during the shared call: the other waiters get the answer, and the call isn't recorded as nothing. Releasing the content ends every waiter and leaves no call pending.
    - A renewable content credential's 401 renews it, and the hook isn't called. On an origin an answer covers, the content's headers aren't sent; the answer's 401 renews only the answer if it is renewable, and otherwise goes to the hook.
    - Each request is sent at most twice.
    - A new root's query reaches a nested grandchild and a terrain tile on their next request. A root with another origin or path is refused and reported.
    - Nothing fails the request, and a later refusal in the same state makes no call.
    - A refusal through a bare proxy makes no call.
  - `Credential.query` is gone, Bing's key is in its metadata URL, and the proxy strip takes no credential, with `test/fetchProvider.test.ts` and `test/imageryProviderSeam.test.ts` rewritten.
  - Every request sends `referrerPolicy: "no-referrer"`, and an origin rule's `referrerPolicy` applies from the rule of the origin actually sent to and on each hop the provider follows.
  - `displayUrl` passes its table, `test/displaySeam.test.ts` guards it, and its mutation (a message that interpolates a URL raw) fails the seam test.
  - A tile's identity is unchanged by a new root's query and by the root's keys, and a tileset's source identity, and an item's default key from `SceneItem.ts`, keep ion's `v`.
  - A mutation of the fix for each engine rule: inheritance across origins, the retry's bound, the per-origin answers, and the shared call's waiters.
  - `npm run surface` with `api/surface.txt` committed, matching "The public surface"; a changeset naming `@cesium/core`, `@cesium/ui` and `@cesium/crs`; the architecture tab says what is built.
- **Not decided there:** the folder provider's `parent` check (CS-1565), ion's adapter (CS-1618), shader trust (CS-1587), and a content reload for expiring child addresses (the owner's question above).
