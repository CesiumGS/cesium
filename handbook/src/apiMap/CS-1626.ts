import type { ApiRow } from "../apiMap.ts";

// The request path (CS-1626): a resolver's answer to a refused request, and
// the fetch a provider or a source gets for its content.
export default [
  {
    group: "network",
    next: ["AuthFailure", "AuthAnswer", "ScopedFetch"],
    supporting: [],
    status: "new",
    note: "A resolver may answer a refused request (`AssetResolver.onAuthFailure`): it gets the request's URL, status and kind and answers with a new `Credential` for some origins, a new root's query, or nothing. A provider's `fetchTile` and a source's `SourceHost.fetch` get a `ScopedFetch`, bound to their content's credentials, so a host's own requests for it carry them too. A key a service wants in the query is part of the address as given: `Credential.query` is gone, and a credential is headers only.",
  },
] satisfies readonly ApiRow[];
