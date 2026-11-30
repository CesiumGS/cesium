---
id: CS-157
title: The app's auth-refresh hook
kind: work
state: dropped
reason: "Done by CS-1626's request path: onAuthFailure is its hook, once per origin, with the answers CS-1617 allows; ion's use of it is CS-1618."
created: 2026-11-13
project: CS-16
needs: [CS-156, CS-150, CS-1626]
---

The app's auth-refresh hook among the request options (owner, 2026-11-13). Needs CS-156 and ion tokens (CS-150).

## Done when

- A source's 401 or 403 calls `onAuthFailure` once per generation.
- The source's requests continue with the returned headers or query parameters.
- When the hook returns nothing, those requests fail.
- No returned value appears in any diagnostic.

## Plan

`docs/superpowers/plans/2026-11-13-streaming-robustness.md`, its milestone table.

Needs CS-1626 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: The auth-refresh hook (one onAuthFailure call per origin and generation, returned headers continue the requests) is built on the single request path of CS-1626, whose done-when specifies the hook's behavior.
