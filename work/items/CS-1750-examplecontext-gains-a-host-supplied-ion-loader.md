---
id: CS-1750
title: "ExampleContext gains a host-supplied ion loader: Dyno's retries account-first and warns, and no token passes through the context"
kind: work
state: done
created: 2026-12-04
project: CS-199
claimed_by: orch-11-CS-1750
---

## Done when

- Examples get a host-supplied ion loader through `ExampleContext`. Dyno's does the account-first retry with the evaluation token on a 401 or 404, as its default content does (CS-1703, the owner's "Account first for defaults"), and warns through the Viewer with role and reason (CS-1704) on a final failure.
- No token passes through the context: the loader holds its credentials on the host's side, and the example gets only resolved assets.
- clip-effects' terrain (asset 1) and Bing imagery (asset 2) go through it, along with any other example's direct ion calls, which the item lists.
- Examples reaching past the public API is recorded for the API review (AGENTS.md, "Examples use the public API only").
- Checked with a deliberately invalid token (401 on every asset, so no secret is needed), on the executor's own server, never 5190.

## Notes

The owner answered the clip-effects decision (filed beside this item) on 2026-12-04: "Host-supplied ion loader".

## Done

`ExampleContext.ion` (examples/types.ts) is the host-supplied loader: `terrain(asset)` and `imagery(asset)`. Dyno's (bench/suite/exampleIon.ts) asks through `askIon` (ionPublic.ts, CS-1713's retry): the account's token first, the evaluation token after a 401 or a 404, and `contentFailed` through the Viewer, with role and reason, when a load fails for good. The example gets resolved assets only.

No token passes through the context. `ExampleContext.accessToken` is gone; in its place are `hasIonToken` (whether the person has a token of their own, never the token) and `scrubIonText(message)` (the host removes its tokens from a message before an example shows it). Both hosts fill the three ion fields from one helper, `exampleIonContext` (bench/suite/exampleIon.ts), which keeps the tokens in its closures. The five examples that read the token (clipping, design-globe, frames-explorer, transform-graph, vertical-exaggeration) used it only for a presence check and to scrub messages, and now use the flag and the scrub: their behavior is the same. TypeScript's excess-property check on each host's context literal refuses a token field. test/exampleIon.test.ts walks the context's ion fields with canary tokens (own properties, getters, each function's source and a plain call's result or failure, promises' values) and the loader's errors whole (message, stack, `cause`, `failure`), and the Viewer's warnings whole, and finds neither canary.

`ExampleIon` is the examples' contract, not a sandbox: it keeps tokens out of what an example is given, and doesn't isolate them from other code in the page. Dyno's Viewer page sets the ion package's default token, and a pasted token sits in session storage, or in local storage when remembered on the device. The host's own ion requests carry the token in an Authorization header through the page's fetch, so code in the page that wraps fetch or sets `FetchProvider.default` can see it, and `ctx.viewer`'s ion resolver passes it to a caller's fetch provider. None of this passes a token value through the context; all of it predates this item and is outside it.

Direct ion calls in examples, found by searching `cesium/ion`, `resolveIonAsset`, `fromIon` and `ionResolver` under `examples/`: only clip-effects (terrain 1, Bing imagery 2), now through the loader. The others load with `viewer.addTileset({ ion })`, which Dyno's content profile already retries (CS-1713) and which CS-1740 makes warn.

The API review's record is `handbook/src/apiMap/CS-1750.ts`.
