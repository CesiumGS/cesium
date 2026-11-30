---
id: CS-1618
title: ion's credential adapter on the request path's hook
kind: work
state: planned
created: 2026-11-29
project: CS-191
needs: [CS-269, CS-1617, CS-1626]
---

> **Planned** from CS-1517's round 8, relayed by orch-11 on 2026-11-29. `ionProfile` carries ion's `onAuthFailure` adapter on the request path's hook.

## Done when

- From CS-150 (merged in): a refresh never loops, no token or query string appears in any output, and whether a 403 also triggers renewal is measured against the real Cesium ion service with a token the owner supplies. 50 simultaneous 401s cause one renewal (CS-1626's single-flight).

- First, a design check against the code and CS-1617's merged design.
- ion's profile renews its token and endpoint through the request path's `onAuthFailure` hook, with the answers CS-1617 allows, and keeps no keyed URL in a loader.
- A test with a fake ion endpoint covers a 401 that renews once per origin, and a second 401 that fails cleanly with the display rule's output.

## Not decided here

- The request path itself and its hook's shape: CS-1617 and its implementation item. This item gains a need on that implementation item when CS-1617 files it.
- ion's module structure: CS-269.
