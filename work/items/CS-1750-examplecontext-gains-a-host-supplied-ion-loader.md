---
id: CS-1750
title: "ExampleContext gains a host-supplied ion loader: Dyno's retries account-first and warns, and no token passes through the context"
kind: work
state: planned
created: 2026-12-04
project: CS-199
---

## Done when

- Examples get a host-supplied ion loader through `ExampleContext`. Dyno's does the account-first retry with the evaluation token on a 401 or 404, as its default content does (CS-1703, the owner's "Account first for defaults"), and warns through the Viewer with role and reason (CS-1704) on a final failure.
- No token passes through the context: the loader holds its credentials on the host's side, and the example gets only resolved assets.
- clip-effects' terrain (asset 1) and Bing imagery (asset 2) go through it, along with any other example's direct ion calls, which the item lists.
- Examples reaching past the public API is recorded for the API review (AGENTS.md, "Examples use the public API only").
- Checked with a deliberately invalid token (401 on every asset, so no secret is needed), on the executor's own server, never 5190.

## Notes

The owner answered the clip-effects decision (filed beside this item) on 2026-12-04: "Host-supplied ion loader".
