# Content profiles and resolvers for every provider (design, 2026-11-28)

**What this holds:** how content reaches the Viewer and the engine from every kind of provider, for CS-1517: ion, a host application's own content service, servers a host registers in its own code, and local disk. It extends the content-source seam's note ([content-source-seam.md](content-source-seam.md), "How ion and other hosts supply content"), whose `AssetRef`, `AssetResolver` and `ResolvedAsset` it keeps, and it stays inside the trust boundary's model ([trust-boundary.md](trust-boundary.md)). It is design only: nothing here is built. The owner answered its decisions on 2026-11-29, each as recommended (CS-1544 to CS-1547), and "Decisions the owner made" records them where they were asked.

**Why now.** The owner chose "Design it first" on CS-1516, after asking what 2.0's many content providers imply "for both making ion easy to use and making other tile sources easy to use (including loading them from local disk)". CS-269's first round composed ion into the Viewer by subclassing it. A subclass needs its parent's constructor, so `@cesium/ui`'s private constructor became protected; it kept its `@internal` tag, the declaration build strips `@internal` (`stripInternal`, `scripts/build/declarations.mjs`), and a class with no declared constructor gets an implicit public one. So the published `Viewer` advertised `new Viewer()`, which compiles for a host and fails at run time (CS-269's second review, N1). Each step was reasonable alone. The cause is structural: ion was added by making a new kind of Viewer, when what it adds is content.

**What it read.** Main at `059ed96187`; CS-269's branch at `ad4624edc5` (`packages/ui/src/viewerDefaults.ts`, `packages/cesium/src/ui.ts` and `viewerDefaults.ts`, `packages/ion/`); its two reviews; the owner's answers CS-1377 A (lockstep) and CS-1378 A (only `./ion` on the umbrella), which stand; `packages/core/src/source/` (`AssetResolver`, `UrlResolver`, `SourceRuntime.open`); `packages/core/src/io/fetchProvider.ts` and `workerFetch.ts`; and `test/internalMembers.test.ts`.

**What to read first.** "The shape in one page", then "What CS-269's second round then does". The rest is detail.

## The shape in one page

Three rules carry the design:

1. **One Viewer, built one way.** `@cesium/ui` has one `Viewer` class, built only by `Viewer.create`, with no constructor in its published API. Nothing subclasses it and nothing wraps it.
2. **A Viewer's default content is data.** A content profile is a list of asset references, by role (the globe's terrain and imagery, the night lights, the Moon's map), plus the resolvers those references need. ion is one profile, `ionProfile({ token })`. A host's own service is another. A folder on disk is a third. The Viewer knows no provider.
3. **Every byte of a content goes through one request path.** Its first request and every relative reference inside it go through the same function, with the same provider, so inheritance, credentials, proxies and a local folder all apply to the whole content and to nothing else ("Credentials and requests").

| Provider                             | What it supplies                                                 | How it reaches the Viewer                                 |
| ------------------------------------ | ---------------------------------------------------------------- | --------------------------------------------------------- |
| ion                                  | `ionResolver`, ion's imagery, its credits and renewable tokens   | `content: ionProfile({ token })`, from `cesium/ion`       |
| A host application's content service | A resolver of its own, written with `defineResolver`             | A profile the host writes: its resolver and references    |
| A server the host registers in code  | Plain URLs, or a resolver that signs or rewrites them            | `{ url }` references, or a small resolver                 |
| A folder served by a dev server      | Plain URLs                                                       | `{ url }` references; nothing new                         |
| A folder the user picks or drops     | A folder provider: a resolver and a fetch provider over it       | `localFolder(handle)`, or a profile over it               |
| A folder on a Node or Electron host  | The same folder provider over a file-system reader               | `localFolder(fileSystemReader(root))`                     |

```ts
// Working names: the public API review (CS-102) names them.

/** A Viewer's default content: references by role, and the resolvers they need. */
interface ContentProfile {
  /** "ion", "offline", or a host's own. */
  readonly id: string;
  /** Asked before the engine's, for this profile's references and for references the application adds. */
  readonly resolvers: readonly AssetResolver[];
  readonly globe?: {
    /** `ViewerOptions.globe: "terrain"`. Absent: the ellipsoid. */
    readonly terrain?: ContentEntry;
    /** Base imagery layers, bottom first. Absent: none. */
    readonly imagery?: readonly ContentEntry[];
  };
  /** `ViewerOptions.cityLights: true`. Absent: none. */
  readonly nightLights?: ContentEntry;
  /** The Moon's map. Absent: the map the ui package ships. */
  readonly moonMap?: ContentEntry;
  /** Notices the profile itself needs on screen, such as an evaluation token's. */
  readonly credits?: CreditList;
}

/**
 * A reference, or a loader for a piece that has no source kind yet (imagery
 * and the Moon's map until CS-555). A loader is called only when its piece
 * is wanted, and is replaced by a reference when its kind lands.
 */
type ContentEntry = AssetRef | ContentLoader;
type ContentLoader = (init: { readonly signal: AbortSignal }) => Promise<unknown>;

// @cesium/ui
interface ViewerOptions {
  /** The default content. Absent: the offline profile (CS-1547 A). */
  content?: ContentProfile;
  // `defaults` and `accessToken` leave: a token belongs to its profile.
}
type TilesetSource = string | URL | AssetRef; // `addTileset({ ion: 96188 })` resolves through the profile
```

## Content profiles

**A profile is the Viewer's default content, and nothing else.** It holds no engine, no Viewer and no global state, so importing a profile's module changes nothing, and two Viewers on one page can use two profiles. Three come first:

- **`ionProfile({ token?, server? })`,** in `@cesium/ion` and exported through `cesium/ion` (CS-1378 A). Its resolver is ion's; its terrain is `{ ion: 1 }`; its imagery and night lights are ion's, as loaders until CS-555 gives imagery a kind; its Moon map is ion's Moon terrain's. Its pieces import ion's imagery code the first time each is wanted, as CS-269's `lazyIonDefaults` does today. Without a token it uses 2.0's evaluation token (CS-1343), and its `credits` carry that token's on-screen notice; with the application's own token, neither.
- **`offlineProfile()`,** in `@cesium/ui`: no resolvers and no entries. The Viewer shows the ellipsoid, the star map and the small Moon map the ui package ships, and makes no network request for content. It is what a Viewer with no `content` gets (CS-1547 A, the owner's answer): a Viewer with no provider is valid, it makes no content request, and it warns of nothing.
- **A host's own profile,** written by the host in its own code. Its resolver is one `defineResolver` call, and its references name its own IDs:

```ts
const assets = defineResolver({
  id: "assets",
  accepts: "assets", // { resolver: "assets", id }
  async resolve(ref, { signal, fetch }) {
    const r = await fetch.fetch(`/api/assets/${encodeURIComponent(ref.id)}`, { kind: "endpoint", signal });
    const a = await r.json();
    return {
      kind: a.kind,
      url: new URL(a.url),
      credentials: new Credential({ headers: { authorization: `Bearer ${a.token}` } }, { refresh: renew }),
      credits: a.credits,
      name: `assets:${a.id}:v${a.version}`,
    };
  },
});

const profile: ContentProfile = {
  id: "host",
  resolvers: [assets],
  globe: { terrain: { resolver: "assets", id: "terrain" }, imagery: [{ resolver: "assets", id: "base-imagery" }] },
};
const viewer = await Viewer.create(element, { content: profile });
await viewer.addTileset({ resolver: "assets", id: "campus" });
```

**Tokens never sit in references.** A reference is data that a host saves, logs and sends between threads, so a token belongs to the resolver that uses it. A tileset that needs another ion token gets a second ion resolver with an ID of its own (`ionResolver({ id: "ion-team", token })`), named by `{ resolver: "ion-team", id: "96188" }`. So `TilesetRef.accessToken` and `ViewerOptions.accessToken` leave CS-269's API. Inside a resolver or a profile, the token sits in a closure, or in a module-private `WeakMap` keyed by the resolver, never in a property. A `#` private field isn't enough: a browser's developer tools show an object's private fields when it is logged, though Node's `util.inspect` doesn't, so a test in Node would pass while the claim failed in a browser. So logging `ViewerOptions`, a profile or a resolver (`console.log`, `JSON.stringify`) prints no token. Structured cloning a profile throws, since it holds functions, and the error names a function's source text but no value it captured. A test plants a canary token in `ionResolver` and `ionProfile`, and checks the logged and stringified forms and the clone error's message for it.

**How the Viewer opens a profile's references.** Through the engine's one entry, `engine.open(ref, { resolvers })`: the open asks the profile's resolvers first, then the engine's own, then plain URLs. The profile's resolvers are not added to the engine, so a shared engine (`ViewerOptions.engine` given an `Engine`) serves Viewers with different profiles, and `addResolver`'s refusal of a second resolver with the same ID never fires between them. `OpenOptions.resolvers` is new: one field, experimental. Until CS-554 and CS-555 move 3D Tiles and the globe behind the seam, the Viewer resolves a tileset's or terrain's reference itself, with the same resolvers, and passes the resolved URL, its credential's `headers` and its name to today's loaders, as CS-269's `ViewerAsset` does (a `Credential`'s `headers` record is updated in place, so its renewals reach those loaders). How those loaders' requests join the request path is that item's design. When the kinds land, that bridge goes.

**What a missing piece does.** A profile that has no terrain, imagery, night lights or Moon map leaves that piece out, with no warning: it is the profile's choice. A piece whose resolve or load fails shows a `ViewerWarning` of kind `"contentFailed"`, naming the role (never the reference, the URL or the error's text), and the Viewer goes on without it. This replaces CS-269's rejection for a Viewer with no defaults.

## One Viewer, and what the umbrella adds

**The ui `Viewer` stays one class.** Its constructor returns to `private`, with no `@internal` tag, so the published declarations keep a private constructor and no implicit public one. `Viewer.create(container, options)` is the only way to build one, and the published-types test below keeps it that way.

**The umbrella adds nothing ion-specific to the Viewer (CS-1544 A, the owner's answer).** `cesium/ui` re-exports `@cesium/ui` unchanged, and `ionProfile` comes from `cesium/ion` (CS-1378 A: ion is reached only through `./ion` on the umbrella):

```ts
import { Viewer } from "cesium/ui";
import { ionProfile } from "cesium/ion";

const viewer = await Viewer.create(element, { content: ionProfile({ token }) });
```

ion is one line away, and a host that never imports `./ion` loads nothing of it. A Viewer given no `content` gets the offline profile, not ion's: ion is never the silent default. The two options the owner didn't take were a `createViewer` helper on `cesium/ui` that uses `ionProfile()` when no `content` is given (two ways to build a Viewer, and a lazy import that puts ion's chunk in every bundle that uses the umbrella's ui entry) and the structural note's delegating facade (two classes named `Viewer`, which `instanceof` and the API reference would have to reconcile). Neither adds a capability the one line lacks.

## Registering providers: `defineResolver`

`AssetResolver` stays the interface. `defineResolver({ id, accepts, resolve })` is the small helper a provider writes it with, in `@cesium/core` beside the seam. It adds four things an object literal lacks:

- **`accepts` by ID.** A string accepts `{ resolver: <that string>, id }`; a function keeps the full form, for a provider that claims URLs on its own host.
- **The engine's provider.** `resolve` gets `init.fetch`, the provider its content will use, so the resolver's own endpoint requests take the host's proxies, origin rules and hooks. A resolver that calls the global `fetch` bypasses them; the conformance kit fails on it.
- **One way in.** What `resolve` returns is copied through the trust boundary (`copyIn`) by a `ResolvedAsset` schema, as a source's pushes are: an absolute, hierarchical URL; credits as plain data; a name in the grammar `open` already checks, or none. A refusal is fixed text naming the inlet and the field (`AssetResolver.resolve: asset.url has the wrong type.`), never a value.
- **A credential by its brand.** `credentials` is the one field kept by reference, because a `Credential` must stay live (a 401's renewal and `rotate` change it in place). `instanceof` is no brand, since a forged prototype passes it, so `Credential`'s constructor adds each instance to a module-private `WeakSet` and the schema's brand check is membership in it, as the decoded model asset's is (CS-556). It adds only when `new.target === Credential`, so a subclass's instance is never branded, and it freezes the instance (its generation and pending renewal move to module-private state), so no own property can replace a method after the brand is given. An object posing as one is refused, never read as a record. [trust-boundary.md](trust-boundary.md) lists it as the third stated exception to reading once, with this reason.
- **The URL as given.** The schema checks that `url` is absolute and hierarchical, and refuses userinfo (`user:password@`), which `fetch` refuses anyway. It doesn't read, move or refuse query parameters: a resolved asset's URL is an address, and goes out as its resolver gave it ("Credentials and requests", below). Round 2 builds this schema with `defineResolver` (its step 2), and CS-1189 (the other seams adopting the boundary) lists the inlet as done: the resolver is the next seam after the content source's to adopt it.
- **Cancellation, checked.** The signal is checked before `resolve` runs and after it settles, so a resolver that ignores its signal still can't open content after an abort.

The ID is checked once, at `defineResolver`: 1 to 64 characters from ASCII letters, digits and `-`, so it fits a reference and a log line. `url` and `ion` stay reserved for the engine's and ion's resolvers.

## Credentials and requests

These are the owner's decided choices: CS-1585 A, as the owner amended it on 2026-11-29 with "Same-origin default", "Owner first, less policy" and "Template's own hosts".

- **One request path owns every engine fetch.** Every request the engine makes, for any kind of content, goes through one function.
- **Addresses as given.** A content URL goes out as the content or its service gave it. The engine never moves, strips or refuses a parameter in it, except at a proxy that isn't allowed credentials, whose strip of known key parameters stays as today.
- **Inheritance on the same origin, plus a template's own hosts.** A child takes its parent's query keys it lacks, and its own keys win, on the parent's origin only. A template's tiles are the root's children, and they also inherit on the hosts the template names through its `{s}` subdomains, and nowhere else.
- **Authority in headers, scoped by origin.** A `Credential` is headers, the origins they go to, and a renew function (CS-809 and CS-966, built), with the brand above. `Credential.query` goes. Removing it from the built class, with `withoutTokens`' proxy strip keyed on what replaces it, is the request-path implementation item's work, not CS-269's. A service that needs a key in the query puts it in the root URL its resolver returns.
- **Cookies and Referer.** Engine fetches keep the browser's `"same-origin"` cookie default, so cookies go only to the page's own origin, which the host already trusts. They send no Referer. An origin rule can say otherwise for a server.
- **One display rule.** Every URL the engine shows (in an error, a warning, an event, the inspector, a log or a worker's message) goes through one function, which elides every query value. No header value is ever shown.
- **Service policy in adapters, through one hook.** How a service renews, expires or signs is an adapter's: an optional module that answers one hook when a request is refused, after which the engine retries once. The core holds no service policy. ion's adapter is one such module, and CS-279's providers' adapters are others.

**How requests apply these is the request-path design's.** The item "One request path…" designs, against the code: what a content's requests share (a per-content record or otherwise), where the hook lives and what its answers may be, the retry's bound, what loaders and workers keep, and the display function's exact output. The appendix ("Inputs to the request-path design") holds what this note's rounds 3 to 7 proposed for those, and what each check found. They are inputs, not commitments.

## The conformance kit

**A provider proves its resolver with the kit, not with a reviewer.** `checkResolver(resolver, fixture)` runs a fixed list of checks and returns a report; it imports no test framework, so a host asserts `report.failures` is empty in whatever runner it uses. The fixture says how the provider's service answers: a transport the provider writes over recorded responses, and the references to try. The kit wraps that transport and perturbs it. It runs on fake timers, with the global `fetch` replaced by a trap for the run, so it is hermetic and a resolver that reaches the network fails.

| Check | What the kit does | What passes |
| --- | --- | --- |
| References | Offers the fixture's references, plain URLs, ion references and another resolver's | `accepts` claims its own and no others; `resolve` of one it doesn't claim rejects before any request |
| The result | Resolves each reference | The result passes the `ResolvedAsset` schema; a credential is a real `Credential`, and a forged one is refused |
| Addresses as given | Resolves references whose fixture URLs carry a key, a session and a presigned child, and a template source whose root carries a key, with `{s}` hosts and a host the template doesn't name | Each URL is sent byte for byte as given; a same-origin child, or a template's tile on the root's origin or its `{s}` hosts, takes only the root's keys it lacks, with its own query kept; any other host inherits none |
| What is shown | Puts canary tokens in the fixture's query values, in a query part with no `=`, in headers and in the credential, then fails each kind of request | No canary appears in any error, warning, event or report: every URL there has its query values elided, and no header value is shown |
| Relative references | Resolves `child/tile.glb`, `../sibling/tileset.json` and an absolute URL on another origin against the asset's URL | The first two stay on the asset's origin and get its credential; the third gets none |
| Credentials renewing on a 401 | Answers the first content requests with 401, several at once, for one credential, for two credentials on one origin, and for one credential that lists two origins | `refresh` runs once per credential, per generation (a credential's generation moves each time it renews, so requests refused under one renewal share it): once for the first case, once for each credential in the second, once in all for the third; each request is sent once more with the new values; a second 401 stands, with no loop; a `refresh` that returns nothing lets the 401 stand as a `FetchError` |
| Credits | Resolves, renews, resolves again | Credits are present where the fixture says, plain data, and the same after a renewal |
| Cancellation | Aborts before `resolve`, during the endpoint request, and after it | An `AbortError` each time; no request starts after the abort, and the one in flight sees its signal |
| Errors | Answers the endpoint with 403, 404, 500, a network failure and a stalled body | A rejection whose message, `cause` and `stack` hold no canary: not the token, a credential's values or the fixture's secret strings (the boundary's I3) |
| Names | Resolves one reference twice and two references once | The same name for the same reference, different names for different ones, or none at all |

Two rows need the request path: "What is shown" (the display rule) and the template cases of "Addresses as given". They join the kit when it lands; the other rows test what is built today. Whether the kit also checks a provider's adapter depends on where the request-path design puts the hook. The kit runs in this repository against every resolver the engine ships: the URL resolver, ion's (over recorded ion responses, as `docs/design/ion-as-a-module.md` asks) and the folder provider's. A test-only resolver for "a host application's own content service" runs it too, which is CS-269's done-when "a second implementation fits the interface unchanged", checked by the same list a host runs.

## Local disk

Every relative URL inside a tileset resolves through the provider that fetched the tileset, because a URL inside content is resolved against its parent's URL by the URL standard and fetched by the same content's provider. So each local-disk case is a question of which URL a content gets and which provider serves it.

**A folder served by a dev server.** Plain URLs: `viewer.addTileset("/data/city/tileset.json")`. Relative references resolve on the server, as for any server. Nothing new is needed, and it is the recommended path for development. A page opened from `file://` can't fetch its neighbors in a browser; the handbook says to serve the folder instead.

**A folder the user picks or drops.** `localFolder(source)` returns a folder provider: a resolver and a fetch provider over that folder alone.

- **Sources:** a directory handle from the File System Access API's picker, where the browser has it; a dropped directory (the file-system entry drag and drop gives); or the file list of a directory input. Each is an adapter to one reader, `read(path, signal)`, which gives a `Blob` or nothing.
- **Its origin:** `https://<label>.folder.invalid`, where the label is 32 hexadecimal digits from 16 random bytes, new for each folder. `.invalid` is reserved and never resolves (RFC 6761), so a URL that escaped the folder's provider would fail at the name lookup rather than reach a server. The label is random, so no content from elsewhere can guess the folder's URLs; the parent rule below is what keeps it out even if one learned them.
- **Its resolver:** `{ resolver: folder.id, id: "city/tileset.json" }` resolves to `https://<label>.folder.invalid/city/tileset.json`, with no credentials and no credits, and with the folder's fetch provider, carried on the resolved asset (`ResolvedAsset.fetch`, CS-1545 A). A host can declare a name at `open`; a picked folder has no identity of its own across picks, so what it opens otherwise gets session names (CS-1149 A).
- **Its fetch provider** serves the folder's origin from the reader and never forwards it. It serves that origin only to a request whose parent, the resource that named the URL (the tileset JSON, the subtree, the glTF), is itself on the folder's origin. The one request served without a parent is the resolver's own request for the root it returned, which the runtime marks with a flag it alone sets (`ProviderRequestInit.rootRequest`, on the first request `open` makes for that content), never by matching its URL: a parentless request for the root's URL from anywhere else is refused. A request with no parent is refused, and so is one whose parent is off the folder's origin, for every path, the root included. So a remote child tileset that a folder's tileset names, whose requests go through the same provider, gets nothing from the folder even if it learned the label: its requests for the folder's origin are refused as a 404. This needs the request to say its parent, a new `ProviderRequestInit.parent` the tile, subtree and glTF loaders set when they resolve a child URI; the folder item adds it, with a test that plants a remote child naming the folder's files, and the request path has to carry `parent` to every request, a worker's included (`WorkerFetchRequest` has none today): a requirement on its design. Any cache or request deduplication keyed by URL above the provider keys on the parent too, so a refused request can't be answered from another's result. Beyond that: a path that isn't in the folder is a 404, and so is a path that would leave it (the URL parser has already removed dot segments, `%2e%2e` included, and a segment that decodes to a slash or backslash is refused). Requests to any other origin, which a local tileset may name (online imagery, say), go to the engine's provider, with the host's proxies and rules. The folder's origin never goes through a proxy, since its requests never leave the folder's provider.
- **What a server would have said:** the media type comes from the file's extension, from a short table (`.json`, `.glb`, `.b3dm`, `.i3dm`, `.cmpt`, `.pnts`, `.subtree`, `.terrain`, `.png`, `.jpg`, `.webp`, `.ktx2`), since kinds pick by media type or URL. A file that begins with gzip's two magic bytes is decompressed as it streams (`DecompressionStream`), since tilers often write terrain tiles compressed and expect a server to send `Content-Encoding`.
- **Large files** stream from the `Blob`, so a 2 GB point cloud isn't read whole.
- **A permission the user withdraws** makes reads fail as a `FetchError` of the network kind, as a server that went away would; the content shows its tiles as failed, and nothing is retried.

**A folder on a Node or Electron host.** The same folder provider, over a file-system reader: `localFolder(fileSystemReader(root))`. The reader resolves each path under `root` with `node:fs/promises`, takes the real path, and refuses one outside `root`, so a symbolic link can't lead out. It is in an entry of its own, `@cesium/core/node` (CS-1546 A), so no browser bundle sees a `node:` import. An Electron application uses it in its main process, or wherever Node is available. A sandboxed renderer has two choices, neither new code: register a scheme in the main process and load plain URLs (the dev-server case), or bridge a `read(path)` from its preload script into `localFolder({ read })`.

One provider shape for every local case means one set of tests: the conformance kit runs against the folder provider over an in-memory reader, and the reader adapters each get a small test of their own.

## The published-types test

**It closes the class of bug CS-269 met, for every public class.** A new test beside `test/internalMembers.test.ts`, `test/publishedConstructors.test.ts`, emits every package's declarations in memory as that test does and checks three rules for each class an entry point exports:

1. **The same constructor.** Where the source declares a `private` or `protected` constructor, the published declaration declares one with the same modifier.
2. **No `@internal` on a constructor.** Stripping one always leaves an implicit public constructor, so the tag is refused there, naming the class and line. A constructor meant for the engine alone is `private`, and the engine's own modules reach it through a static or a module-level function, as `Engine` does.
3. **A consumer's compiler agrees.** A probe file compiled against the published declarations writes `new X()` and `class Y extends X {}` for each class with a private constructor, and expects the compiler's errors for both (TS2673 and TS2675; TS2674 for a protected one). So a change in how the build emits shows here, whatever its cause.

Its mutation: CS-269 round 1's `protected` constructor with `@internal` on ui's `Viewer` fails rules 1, 2 and 3, each naming the class. About 27 source files declare a private or protected constructor today; the first run lists any that already break a rule, and CS-269's round 2 fixes those it finds.

## What CS-269's second round then does

CS-1377 A (lockstep) and CS-1378 A (only `./ion` on the umbrella) stand as answered, and so do CS-1544 A, CS-1546 A and CS-1547 A below. Round 2 first merges main into CS-269's branch, which predates `packages/core/src/boundary/`, `packages/core/src/source/models.ts` and `test/trustBoundary.test.ts`. Then it is one commit per step on its own branch, in this order, and each step builds alone: it type-checks and its focused tests pass before the next starts. Nothing is removed before the step that removes every user of it, so the old ui path keeps working until step 4 replaces it whole. Each step names its files, its type check and its focused tests, so the brief can scope it. Type checks run under `nice -n 5`, and `vitest` with `--maxWorkers=2`.

1. **`@cesium/core`: the profile types and the open option** (experimental, in the root entry, CS-1546 A). `ContentProfile`, `ContentEntry` and `ContentLoader` beside the seam's types in `packages/core/src/source/`; `OpenOptions.resolvers` and its handling in `SourceRuntime.open` (the profile's resolvers asked first, never added to the engine). Additive: nothing else changes.
   - Tests first, in a new `test/contentProfiles.test.ts` on an in-memory engine: two profiles with the same resolver ID on one shared engine don't collide, and a profile's resolver answers only the opens it is given to.
   - Check: `npx tsc --noEmit -p packages/core`; `npx vitest run test/contentProfiles.test.ts test/sourceSeam.test.ts`, plus `vitest related` on the changed files.
2. **`@cesium/core`: `defineResolver` and `checkResolver`** (root entry, experimental, CS-1546 A; the kit isn't in its own entry). `defineResolver` gives `resolve` the engine's `fetch` provider as `init.fetch`, copies its result through the trust boundary with the `ResolvedAsset` schema (an absolute, hierarchical URL with no userinfo; the query is never read), and checks the signal after `resolve` settles. `Credential`'s constructor fills its module-private brand set when `new.target === Credential` and freezes the instance (`packages/core/src/io/fetchProvider.ts`), and the boundary gains its brand (`packages/core/src/boundary/schema.ts`). The kit runs against the URL resolver and a test-only "host's own content service" resolver; ion's joins in step 3.
   - Tests first, in new `test/defineResolver.test.ts` and `test/resolverConformance.test.ts`: planted cases for a forged `Credential` (`Object.create(Credential.prototype)`, a record with a `headers` field, and a subclass's instance) and a URL with userinfo; a presigned root and a presigned child on one origin, where the child's own signature is the one sent; a key in a root URL that reaches its same-origin children and not a child on another origin; and canaries in the fixture that appear in no error or report. A mutation for each kit check shows the check fails when its behavior is broken. The trust boundary's generator (`test/trustBoundary.test.ts`) learns the new brand.
   - Check: `npx tsc --noEmit -p packages/core`; `npx vitest run test/defineResolver.test.ts test/resolverConformance.test.ts test/trustBoundary.test.ts test/fetchProvider.test.ts test/fetchSeam.test.ts test/sourceSeam.test.ts`. This step needs only this design: `init.fetch` is the engine's `FetchProvider` as built, and the presigned-child and same-origin cases run on today's `resolveUri`. The kit's rows that need the request path join it when that lands.
3. **`@cesium/ion`: `ionProfile({ token, server })`, beside the old code.** Additive: `packages/cesium/src/ionViewerDefaults.ts` and the umbrella's subclass still work until step 4. `ionProfile` takes over what `ionViewerDefaults.ts` does: its terrain is `{ ion: 1 }`; its imagery, night lights and Moon map are loaders that import ion's code on first use, as `lazyIonDefaults` does, and a failed import is retried on the next ask instead of cached (CS-269 review 2's second Minor). Without a token it uses the evaluation token (CS-1343), and its `credits` carry the notice. `IonResolver` is rewritten with `defineResolver` (step 2), holding its token in a closure, and a second token is a second resolver with its own ID. ion's token keeps CS-966's built renewal after a 401; ion's credential adapter is step 7. An asset that another service serves through ion keeps its URL as ion gives it, that service's key included, and its children inherit the key on that origin. Exported from `@cesium/ion` and through `cesium/ion`.
   - Tests: `test/ionModule.test.ts` gains `ionProfile` cases (lazy loading, the retried import, two tokens at the fake server, the canary token absent from `console.log` and `JSON.stringify` of a profile and a resolver and from a structured clone's error message), and the kit runs against ion's resolver over recorded responses, which include an asset another service serves, with its key in the URL. The old cases still pass.
   - Check: `npx tsc --noEmit -p packages/ion` and `-p packages/cesium`; `npx vitest run test/ionModule.test.ts test/resolverConformance.test.ts test/importBoundary.test.ts`.
4. **`@cesium/ui` and the umbrella together: one Viewer, built one way** (CS-1544 A, CS-1547 A). One commit, because the private constructor and the subclass can't both compile.
   - ui: the constructor goes back to `private` with no `@internal`. `create` builds with `new Viewer(…)` inside the class, never through `this`, so a detached `create` (`const { create } = Viewer`) works, and it destroys the engine it made when it fails (CS-269 review 2's first Minor). `ViewerOptions.content` replaces `defaults` and `accessToken`. `TilesetSource` becomes `string | URL | AssetRef`, and `TilesetRef` goes with its `accessToken`. `offlineProfile()` is the default when `content` is absent: no rejection, no warning, no content request, the ellipsoid and the shipped star map and Moon map. A piece that fails to resolve or load shows `ViewerWarning` `"contentFailed"` naming the role only, and the Viewer goes on.
   - Every `ViewerDefaults` user goes or changes in this commit: `packages/ui/src/viewerDefaults.ts` goes; `packages/ui/src/Viewer.ts`, `index.ts`, `viewerGlobe.ts` and `viewerState.ts` move to `content`; `packages/cesium/src/ui.ts` becomes the plain `export * from "@cesium/ui"`; `packages/cesium/src/viewerDefaults.ts` and `packages/cesium/src/ionViewerDefaults.ts` go, the second's code now living in `ionProfile`; the protocol table's rows for them (`packages/core/src/thread/protocol.ts`), `handbook/src/apiMap.ts`, and the paths and names `handbook/src/tabs/ion.tsx` gives for them (`packages/ui/src/viewerDefaults.ts`, `ViewerDefaults`) follow, so `test/handbookData.test.ts`'s check that the handbook names only paths that exist passes at this step. No `createViewer`, no facade.
   - Tests: a new `test/viewerContent.test.ts` (the offline default makes no content request; a failed piece warns once with its role and no URL; a detached `create` builds a Viewer; a failing `create` destroys its engine; two Viewers with two profiles on one shared engine); `test/ionModule.test.ts`'s umbrella cases rewritten for `content: ionProfile(…)`.
   - Check: `nice -n 5 npx tsc --build` and `npx tsc --noEmit -p .`; `npx vitest run test/viewerContent.test.ts test/ionModule.test.ts test/viewerCredits.test.ts test/viewerFrameData.test.ts test/viewerFrameLoop.test.ts test/viewerSkyPack.test.ts test/threadProtocol.test.ts test/importBoundary.test.ts test/apiReference.test.ts test/handbookData.test.ts`.
5. **`test/publishedConstructors.test.ts`** with its three rules, and the mutation shown (round 1's `protected @internal` constructor on ui's `Viewer`). Any class the first run lists that already breaks a rule is fixed in this step, each named in the report.
   - Check: `npx vitest run test/publishedConstructors.test.ts test/internalMembers.test.ts`, then `npx tsc --noEmit -p .` if a class changed.
6. **The surface, the changeset and the handbook.** `npm run surface`, with `api/surface.txt` committed. The changeset names `@cesium/core`, `@cesium/ui` and `@cesium/ion` (lockstep, CS-1377 A) in words for users. The architecture tab's content-sources bullet and the ion tab change from "designed" to what is built, and the ion tab's "Still to write" is left to CS-145.
   - Check: `npx vitest run test/surfaceMap.test.ts test/surface.test.ts test/handbookData.test.ts`; `heavy-job-gate.sh && nice -n 5 npm run handbook`; `npx tsc --noEmit -p handbook`; `npx hitld publish check` on the changeset.

7. **ion's credential adapter, after the request path.** ion's adapter answers the request path's hook (for example by re-resolving the asset; the appendix keeps the proposals), in the form that item's design gives. It is the one step that needs the request-path item, so it is an item of its own rather than part of round 2, and CS-269 doesn't wait on the request path.

**Then**, for steps 1 to 6, the scoped check, the cold start on its replay (`dyno suite coldstart`, owner OK), and the train, as the structural note planned.

**Not in round 2.** `ResolvedAsset.fetch` (CS-1545 A) and the folder provider, the file-system reader and the worker relay's per-content provider. A field the engine accepted but didn't honor in a worker would be a false promise on a security boundary, so the field lands with the relay and the folder provider's first user, in the items listed at the end. The note's `defineResolver` and `init.fetch` (the engine's provider, for the resolver's own endpoint requests) don't depend on it. Round 2 leaves `ResolvedAsset` without the field, and its schema refuses an unknown one. The field landed afterward (CS-1564): `ResolvedAsset.fetch` comes in through the trust boundary by a brand (a `FetchProvider` its own constructor made, kept by reference), the content's request scope takes it as its provider, and the worker relay serves each job's requests under that scope, so a worker's request goes through the provider of the content it belongs to and no other. The profile's pieces with no source kind (imagery, the night lights, the Moon map) take no reference, so they have no resolved asset and no provider of their own: they use the engine's until CS-555 gives them kinds.

## Settled here

Each is cheap to change, and the owner can overrule it from the digest:

- A profile is data plus resolvers, and holds no engine or global state.
- Tokens live in resolvers, never in references.
- A profile's resolvers are asked first at its Viewer's opens and are not added to a shared engine.
- A missing piece is the profile's choice; a failed piece is a warning naming its role.
- `defineResolver`'s result goes through the trust boundary, and `resolve` gets the engine's fetch provider.
- A `Credential` passes the boundary by reference, branded by a module-private set its constructor fills.
- A token in a resolver or profile is in a closure or a module-private `WeakMap`, never a property or a `#` field.
- A branded `Credential` is one the engine's own class made (`new.target`), frozen.
- The proxy hop keeps `withoutTokens`'s strip of known credential parameters, for that hop alone.
- How requests apply the credential rules is the request-path design's; this note's proposals for it are inputs (appendix).
- `Viewer.create` builds with `new Viewer(…)`, never through `this`.
- The conformance kit is framework-neutral, hermetic, and runs in this repository against every shipped resolver.
- One folder provider over a reader serves every local-disk case except the dev server's; its origin is random under `.invalid`, it never forwards its own origin, it serves that origin only to requests whose parent is on it (and to its resolver's root request), and other origins go to the engine's provider.
- The published-types test refuses `@internal` on a constructor.

## Decisions the owner made

The owner answered these on 2026-11-29, each as recommended. The options not taken stay, so a later reader can see what was weighed.

1. **What makes ion one line away for the Viewer? (CS-1544: A, "Pass ionProfile").**
   - A. Nothing ion-specific in `cesium/ui`, a plain re-export; `ionProfile` in `cesium/ion`, passed as `content`. _Taken._ One Viewer built one way, and a page without ion loads none of it.
   - B. A `createViewer(container, options)` on `cesium/ui` that uses `ionProfile()` when `content` is absent.
   - C. The structural note's delegating facade: an umbrella `Viewer` with a private constructor and a static `create` that fills in ion's profile.
2. **Does a resolved asset carry the fetch provider its content uses? (CS-1545: A, "Per asset").** A picked folder must be served by its own provider, for its content alone. This is a security boundary and a public commitment.
   - A. Yes: an optional `ResolvedAsset.fetch`, used for every request of that content, the worker relay's included (`workerFetch.ts` keys requests by their job's scope already). The folder's origin is reachable only from content its resolver opened. _Taken._
   - B. No: the host composes one page-wide provider (`FetchProvider.default`) whose transport serves every folder's origin. No API change, but any content on the page, a remote tileset's included, could fetch a folder's files if it learned the label, and setting the page's provider is global state.
   - C. A provider per engine (`EngineOptions.fetch`), with folders composed into it. Narrower than B, wider than A.
3. **Where do the new pieces live, and what are the new entries called? (CS-1546: A, "Core root, experimental").**
   - A. `ContentProfile`, `defineResolver`, `checkResolver` and `localFolder` in `@cesium/core`'s root, all experimental; the file-system reader in a new `@cesium/core/node` entry; `offlineProfile` in `@cesium/ui`; `ionProfile` in `@cesium/ion`. _Taken:_ each is small and tree-shakes, and only the reader needs an entry of its own. CS-102 keeps the right to rename them in the API review, as for any experimental name.
   - B. The kit in its own entry (`@cesium/core/testing`), so production bundles never list it, and the rest as A.
   - C. Leave the names to CS-102, and build round 2 under working names in `./internal`.
4. **What does `@cesium/ui`'s Viewer show with no `content`? (CS-1547: A, "Offline profile").**
   - A. The offline profile: the ellipsoid, the shipped star map and Moon map, and no network request for content. _Taken:_ a Viewer with no provider is valid, and fails no one.
   - B. A rejection that says how to pass a profile, as CS-269's round 1 does.
   - C. The offline profile plus a one-time `ViewerWarning` that no content was given.

5. **How should content credentials work? (CS-1585: A, "Addresses as given", with inheritance on the same origin only).**
   - A. Addresses as given, authority in scoped headers, redaction by construction: "Credentials and requests" above. _Taken._
   - B. Keep the query credential, and add its parameters only where a URL lacks the name.
   - C. One host request hook as the only seam, plus redaction.
   - The owner answered follow-up questions the same day: "Tiles inherit the root", "Same-origin default", then, after a second step back, "Owner first, less policy" (one request path owns every fetch, and service policy goes to one host hook, which replaced "Renewable root") and "Template's own hosts" (a template's tiles inherit on its `{s}` hosts too). The owner's words "imagery identity ignores the query" are recorded with the executor's narrower reading (appendix, "A tile's identity"), for the owner to confirm, by the request-path design.

## Risks and what later items need

- **Worker requests and per-content providers.** _Settled by CS-1564._ A worker's request names its job, and the page sends it under that job's resource, whose scope holds the content's provider (`ResolvedAsset.fetch`, CS-1545 A) when its resolver gave one; the folder item adds the field's first user.
- **The request scheduler's windows** are per origin. Every picked folder has an origin of its own, so its window adapts as a server's would; disk reads are much faster than a link, and the adaptive window should open wide. The folder item checks it with a Dyno run over a local tileset, against the same tileset served.
- **Imagery and the Moon map are loaders until CS-555.** A `ContentEntry` that is a function is a bridge with a public type. It is experimental (CS-1546 A), and it goes when imagery has a kind.
- **Browser support for the directory picker differs.** The design depends only on drag and drop and the directory input being everywhere, with the picker used where it exists; the folder item reads each browser's current support and records it with its date in `handbook/src/sources.ts`.

The credential choices are the owner's; the details here are cheap to change.

New items for the main session to file, each under CS-191 unless it says otherwise:

- work: "One request path: the design" (CS-191, where the fetch seam's CS-809 and CS-966 are; needs nothing). Its first done-when: a design note, made against the code, using this note's appendix as inputs. It then files the implementation item, "One request path: every engine fetch goes through one function that applies the owner's credential choices", whose touches are every fetch site the appendix lists. CS-279 (more imagery providers) needs that implementation, so its providers' renewable credentials are adapters on the hook.
- work: "ion's credential adapter on the request path's hook" (round 2's step 7; needs CS-269 and the request-path implementation).

CS-269 needs no request-path item: every step of its round 2 needs only this design.

- work: "A local folder as a content provider: `localFolder` over a directory handle, a dropped directory and a directory input, the parent rule (`ProviderRequestInit.parent`) with a planted remote child, and the conformance kit against it" (needs CS-269 and the request-path implementation; it is the first user of `ResolvedAsset.fetch`, which CS-1564 added).
- work: "A file-system reader for Node and Electron hosts, in its own entry" (needs the folder item; its `@cesium/core/node` entry is CS-1546 A).
- No item for the resolver's trust boundary: round 2's step 2 builds the `ResolvedAsset` schema with `defineResolver`, and CS-1189 lists the inlet as adopted.

## Appendix: inputs to the request-path design

**These are inputs, not commitments.** Rounds 3 to 7 of this note designed the request path's internals, and each check found the next question. That design belongs to the request-path item, made against the code. This appendix keeps what the rounds proposed and what the checks found, for that item to read. Nothing here binds it.

### What round 7 proposed

**Round 7's rules, as written.**

1. **A content URL goes out as the content or its service gave it.** The engine never moves, strips or refuses a parameter in a content URL, except through a proxy that isn't allowed credentials (below). Its one change is the format's inheritance: a child takes its parent's query keys it lacks, and its own keys win, on the parent's origin only (CS-1585 A), as `resolveUri` does today. A template's tiles are the root's children. They inherit on the root's origin and on the hosts the template itself names through its `{s}` subdomains, and nowhere else (the owner's answer, "Template's own hosts"). So a key reaches no host other than the parent's origin, or, for a template, the hosts it names. Two readings follow, the second the executor's, for the owner to confirm: a template without `{s}` whose host isn't the root's inherits nothing, by the owner's words; and a terrain `layer.json` whose `tiles` list names several hosts names them as a template's `{s}` does, so each of those hosts inherits.
   - **Limit: a whole-query signature.** Keeping a child's own query byte for byte doesn't make it valid. When the parent's URL has a key the presigned child lacks, inheritance appends it, and a signature that covers the whole query (version 4 signing in the cloud storage services, a CDN's signed-URL policy) refuses the request. This is today's behavior in 2.0 and in CesiumJS.
   - **Limit: a shared origin.** The boundary is the origin, not the path, so where tenants share one origin (path-style buckets), a child on another tenant's path inherits the root's key, as `resolveUri`'s comment says.
2. **One request path owns every engine fetch.** 3D Tiles and glTF content, terrain, imagery templates and `fetchTile` providers, the night lights, the Moon map, the decoders and the worker bridge all ask one function for bytes. So do the requests that have no content to inherit from: a registered source's `ctx.fetch`, a resolver's endpoint requests (`init.fetch`), outside data (`dataResources.ts`), shader assets, and the engine's own files (which skip the proxy, as today). Those go with no record, so no inheritance applies, but the credentials, the bound and the display rule do. It alone applies four things:
   - the format's inheritance, above;
   - origin-scoped header credentials with renew (CS-809 and CS-966, built);
   - one retry per request, in all, after a credential's renewal or the hook's answer below;
   - the display rule, below.

   **One record per opened content, kept by the request path.** It holds the content's current root (its URL, keys included), its provider (`ResolvedAsset.fetch`, CS-1545 A), its hook (its resolver's, below), the hook's last answer, and a generation that moves with each answer. A request's context names its content's record and its parent resource, never a copy of a URL. At each request, the function composes the inherited query from the record's current root down the parent chain, so a grandchild inherits what the root holds now, and a new root reaches the next request on every path, a nested tileset's grandchild and a terrain tile included.

   **What a loader keeps.** A content's root, with its keys, is held once, in its record. Loaders keep each resource's own address as the content gave it, and never a URL with inherited keys or a header value added to it. Where the format itself puts a key in an address (a presigned child's signature, a template whose own text carries a key), that address goes out as given, and the loader holds it as the content does. A worker that parses JSON holds those same addresses, and nothing more: it asks the page's request path for bytes, and gets neither the root's inherited keys nor any header.

   **How content that isn't opened through `engine.open` gets a record.** The Viewer's bridge (terrain and tilesets until CS-554 and CS-555), ion's imagery, the night lights and the Moon map are loaders, not opened content. Each resolves its reference through its resolver, then asks the request path for a record with the resolved asset and that resolver (`ContentLoader`'s `init` gains `record(asset, resolver)`, and the bridge calls the same), and fetches with the record from then on.

3. **Authority rides in headers.** A `Credential` is headers, the origins they go to, and a renew function, with the brand above. `Credential.query` goes. A service that needs a key in the query puts it in the root URL its resolver returns, and inheritance carries it; the engine learns no service's scheme.
4. **Service policy belongs to one hook, on the resolver.** When a request is refused (a 401 that no renewable `Credential` of the request covered, or a 403), the request path asks its record's hook once, through `onAuthFailure(failure)`. A 401 that a renewable `Credential` covered renews that credential, as built, and its retry is the request's one retry: a second 401 stands, and doesn't go to the hook. The failure carries the request's URL, its status, its kind and its content.
   - **The answer.** New headers with the origins they go to, or a new root for the content, or nothing. With an answer, the engine retries the request once; with nothing, or on a second refusal, the request fails, and no second call is made for it.
   - **Its scope.** The answer's headers go only to the origins it names, normalized and checked as a `Credential`'s are. With none named, they are bound to the refused request's origin, as a source's headers are bound to its URL, and never reach another origin the content names. On those origins they replace the content's headers of the same name; a renewable `Credential` keeps renewing its own.
   - **Per generation.** Answers move the record's generation, as a `Credential`'s renewals do: requests refused at one generation share one call, and a request refused at an older generation retries with the current answer and doesn't ask again.
   - **A new root** replaces the record's root, and every later request inherits from it. Children keep their own addresses. A new root on another origin is refused: the failure stands, and the content reports it, through the display rule, as a root that moved. Its builder (the loader or the host) makes new content from it.
   - **The schema.** What the hook returns is copied in: headers as strings with the origins they go to, and a root as an absolute, hierarchical URL with no userinfo.
   - **Where the hook lives: on the resolver.** `AssetResolver.onAuthFailure` answers for every record its resolver's assets made. So a profile's policy is its resolvers' policy: `ionProfile` carries ion's resolver, and a second ion resolver an application adds outside the profile brings its adapter with it. The host's own hook, on `FetchProviderOptions`, answers for records whose resolver has none, and for requests with no record. The resolver was chosen over `OpenOptions.onAuthFailure` for three reasons: the hook then follows the token, as the second-token case needs; `checkResolver` can check a provider's adapter with the same list; and the bridge and the loaders need no new inlet, since they already pass the resolver.
   - **Adapters are optional modules.** How a service renews, expires or signs (ion's asset tokens, a map service's session, a cloud store's presigned children) is an adapter that answers the hook, as 3DTilesRendererJS's authentication plugins do. The core holds no service policy. ion's adapter (`ionResolver`'s `onAuthFailure`, which resolves the asset again and returns the new root) and the adapters of CS-279's providers (more imagery services, each with renewable credentials) are optional modules that answer the hook.
   - **What the engine no longer decides.** It has no renewable root of its own, no rules per path for when a key renews, and no climb up a tileset when a presigned child expires. A refused child goes to the hook like any request, and a resolver whose service presigns children answers with a new root, which signs them again from the top.
5. **One display rule for every URL the engine shows.** Errors, warnings, events, the inspector, logs and worker messages print a URL through one function. It gives the origin and path, with every query value elided and the names kept (`?key=…&session=…`); a query part with no `=` is elided whole, that part only (`?a=…&…`), and so is a name over 32 characters. It drops the fragment and userinfo. A `data:` URL shows its media type, a `blob:` URL its origin, a `file:` URL `file:///…/` and its last segment, and a URL that doesn't parse a fixed phrase. Header values are never shown. It replaces `redirects.ts`'s own `display` and the three places outside `packages/core/src/io/` that print a URL raw today (`heightCaptures.ts`, `georeferenceTileset.ts`, `moonMap.ts`), with a seam test that fails on a URL put into a message any other way. Its limits: the path is shown, and the page's own Resource Timing entries show every raw URL to any script on the page.

**A tile's identity.** The owner wrote "imagery identity ignores the query". The executor's reading, for the owner to confirm: a tile's identity, its cache key, is the tile's own address before inheritance, so the root's inherited keys, and any new root the hook returns, never enter it, while a query that addresses the tile (a map service's extent and size) does. Ignoring every query would merge distinct tiles.

**The fetch defaults (the owner's answer, 2026-11-29: "Same-origin default").** Engine fetches keep the browser's `credentials: "same-origin"` default, so cookies go only to the page's own origin, which the host already trusts, and a host's own endpoint behind its login works with no rule. They send `referrerPolicy: "no-referrer"`, a change from today. A fetch's Referer is the page's URL, never a content URL, so this keeps the page's address, and any host state in it, from every server the engine reaches. Its cost: a server that checks Referer gets none. An origin rule can still say `"include"` or `"omit"` for cookies, and gains a `referrerPolicy` for such a server. Both apply from the rule of the origin the request is actually sent to (the proxy's when there is one), and on the redirect hops the provider follows itself, each hop's own rule.

**The proxy hop keeps its strip.** Through a proxy that no origin rule allows credentials (`OriginRule.allowCredentials`), the provider sends a bare request, and `withoutTokens` removes the known credential parameters (`CREDENTIAL_PARAMETERS` and the `x-amz-`, `x-goog-` prefixes) from the target URL it forwards. That stays, for that hop alone: it is a rule about what a third party on the request's path receives. Eliding every value there would break services addressed by their query. Its limit is the name list's: a key under another name reaches the proxy, so a host whose proxied content needs a key, or must not leak one, writes an origin rule for its proxy. Without `Credential.query`, it no longer takes a credential argument.

Round 7's kit row, for the item's tests:

| Check | What the kit does | What passes |
| --- | --- | --- |
| A refused request | Answers content requests with 403, and with a 401 no renewable credential covers, several at once; the resolver's own `onAuthFailure` answers with new headers (with and without the origins they go to), then with a new root, then with a root on another origin, then with nothing | The hook is called once per generation for the requests refused together, and a request refused at an older generation doesn't call it; each is retried once in all; the headers reach no origin the answer doesn't name, and without names only the refused request's; a new root reaches a nested grandchild and a terrain tile on their next request; a root on another origin is refused and reported; a second refusal fails with no second call; nothing returned fails the request; a canary in the root is in no loader-held URL and no worker message; no tile's identity changes |

### A candidate fix, from round 7's check

Round 7 kept the hook's answer as one value with one generation per content. Its check found two failures. Content that spans origins swaps one origin's answer for the other's, failing the requests in flight each time. And an answer that replaces a renewable `Credential`'s header leaves the content dead, because the next 401 renews the credential and the answer's header is still sent. The check's candidate fix uses the built semantics:

- The hook returns either a CS-966 `Credential` of the content (headers, the origins they go to, named or else the refused request's own, no renew, its own generation) or a new root.
- A later answer replaces an earlier one only on the origins it names.
- A refusal goes to whoever supplied the header that was sent: a renewable `Credential`'s own header renews that credential, and an answer's header, or none, goes to the hook.
- Requests refused together share one call per origin. A request refused at an older generation retries with the current state only where that state changed for its origin.

### What each check found

- **Round 3's check** (`review-CS-1517-r3.md`). Important: once `Credential.query` goes, template-addressed content (terrain, imagery) has no way to carry a query key, since templates never inherit. Minors: the display function's edge cases (a query part with no `=`, `file:`, a URL that doesn't parse); renewal is once per credential, per generation, as `fetchProvider.ts` does, not per origin; three places print URLs raw outside `packages/core/src/io/` (`heightCaptures.ts`, `georeferenceTileset.ts`, `moonMap.ts`); keys left in URLs reach workers; inherited keys break whole-query signatures, and path-style buckets share an origin; the cookie and Referer defaults are changes; the expired child's trigger is a 403 or 400; the proxy hop's strip is an exception to "as given".
- **Round 4's check** (`review-CS-1517-r4.md`). Important: renewing a key by resolving the root again can't be built: imagery is a loader until CS-555, the bridge passes a resolved URL, and host-built providers have no reference; a 403 or 400 trigger has no bound (a map service answers out-of-matrix tiles with 400); and a 401 with a renewable credential fired both renewals. Minors: terrain's root belongs on the `TerrainProvider` seam and `TerrainSource`'s base; `fetchTile` and the night lights' fetch are separate paths; a `{s}`-sharded template's other hosts; the root's query should hold only keys and sessions, before a provider's own parameters; which rule's `referrerPolicy` applies through a proxy and on hops; the owner's words "imagery identity ignores the query".
- **Round 5's check** (`review-CS-1517-r5.md`). Important: terrain bakes the root into each tile (`TerrainSource.url` and `Tile.baseUrl` are fixed strings), so a renewal never reaches its requests; and reloading a layer on a moved root has no actor and no bound. Minors: a renewal that returns the same URL must still move the generation; template tiles' 403 and 400 against the expired-child rule; a tileset's inherited query key doesn't renew on a 401; where "renew the credential or the root, never both" is decided; checks on a renewed root's URL; `UrlTemplateImagery`'s constructor is `(name, template, options)`; terrain's stable IDs if `TerrainSource.url` moves.
- **Round 6's check** (`review-CS-1517-r6.md`). Important: no stated holder for a content's current root and hook, and "never keep a URL with a key" contradicted format-given keys; a profile's hook had no route to the request path; what a new root replaces was unstated. And the hook's headers had no origin scope. Minors: stragglers after an answer; one retry per request in all; the fetch sites a seam test would name (`io/ion.ts`, `io/itwin.ts`, `scene/ShaderBindings.ts`, `scene/engineContent.ts`, `streaming/Tileset3D.ts`, `tiles/fullDetail.ts`, `io/decoderWasm.ts`, `io/dataResources.ts`, `source/runtime.ts`, `ui/src/viewerGlobe.ts`); CS-279's providers' credentials are adapters; a template without `{s}` on another host, and a `layer.json` whose `tiles` list names several hosts.
- **Round 7's check** (`review-CS-1517-r7.md`). Important: one answer and one generation per content fails across origins and against a renewable `Credential` (the candidate fix above). Notes: a record's lifetime (released with its content, its loader's abort, or its Viewer or engine); `record(asset, resolver)` is a second way in, needing the `ResolvedAsset` schema and a named package entry; before CS-269, ion's imagery, the night lights, the Moon map and the bridge call `resolveIonAsset` directly (`io/ion.ts`, `io/moonMapLoad.ts`, `ui/src/viewerGlobe.ts`), so there is no resolver to carry a hook; requests with no record need their own rule for the hook's answer, and "nothing" ends a generation; request deduplication and caches key on the record as well as the parent, and a worker's record handle comes from its job's scope.
