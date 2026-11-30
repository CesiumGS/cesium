import type { ApiRow } from "../apiMap.ts";

export default [
  // ------------------------------------------------------- Requests and ion
  {
    group: "network",
    old: ["Ion", "IonResource"],
    next: [
      "ion:resolveIonAsset",
      "ion:ionDefaults",
      "ion:IonAsset",
      "ion:IonOptions",
      "ion:ionResolver",
      "ion:IonResolverOptions",
    ],
    status: "changed",
    note: "ion is a module, `@cesium/next/ion`, which the engine doesn't import. Set `ionDefaults` or pass a token per call, as `accessToken`; `Ion.defaultAccessToken` doesn't exist. `ionResolver` opens ion assets through the content-source seam.",
    snippet: "viewer",
  },
  {
    group: "network",
    old: ["IonAssetElementService"],
    status: "absent",
    gap: "later",
    note: "Wrappers around ion's REST calls, such as element metadata, are noted for later in the ion module's plan.",
    source: "The design note docs/design/ion-as-a-module.md",
  },
  {
    group: "network",
    old: ["Resource", "Proxy", "DefaultProxy", "TrustedServers"],
    next: [
      "FetchProvider",
      "Credential",
      "DefaultProxy",
      "ForwardingProxy",
      "RequestProxy",
    ],
    supporting: [
      "FetchProviderOptions",
      "OriginRule",
      "CredentialOptions",
      "CredentialValue",
      "OutgoingRequest",
      "IncomingResponse",
      "FetchTransport",
      "ProviderRequestInit",
      "RequestKind",
    ],
    status: "changed",
    note: "Every request the engine makes goes through one `FetchProvider`, which the host sets as `FetchProvider.default`. Its origin rules replace `TrustedServers` (headers and the `credentials` mode per origin), and `DefaultProxy` rewrites URLs as in 1.x. Unlike 1.x, a proxy gets no credentials (tokens, auth headers, cookies) unless an origin rule for the proxy allows them with `allowCredentials`. A `Credential` holds a token that can change: a 401 renews it and the request is made once more, as `IonResource` does.",
  },
  {
    group: "network",
    old: [
      "RequestErrorEvent",
      "ElementService",
      "ResourceCache",
      "ResourceCacheStatistics",
    ],
    next: ["readWithProgress"],
    status: "changed",
    note: "No `Resource` class: URLs are strings or `URL`s, with `headers` passed where they're needed.",
  },
  {
    group: "network",
    old: ["Request", "RequestScheduler", "RequestState", "RequestType"],
    nextLabel:
      "One scheduler inside the engine, with `maximumRequests` on a tileset",
    status: "changed",
    note: "One scheduler serves the globe and tilesets, with limits such as `maximumRequests` on the tileset. It's not a public object to configure.",
    source: "The design note docs/design/architecture.md",
  },
] satisfies readonly ApiRow[];
