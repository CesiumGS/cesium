---
id: CS-1663
title: Merge CS-269, Cesium ion as a swappable module (@cesium/ion, content profiles and resolvers)
kind: decision
state: done
created: 2026-11-29
project: CS-191
decider: owner
answer: "A. A. Merge it: It joins the next merge train; tonight's cold-start run checks the Viewer's start."
answered_at: 2026-11-30T06:33:42.774Z
answered_via: main-session
answered_by: owner
---

## Question

Merge CS-269 into main? Cesium ion leaves @cesium/core for a new workspace package, @cesium/ion (the umbrella's @cesium/next/ion): ionResolver and ionProfile, ion's imagery and the Moon's map. Core gains content profiles and resolvers (ContentProfile, OpenOptions.resolvers, defineResolver) and a conformance kit (checkResolver) any resolver can pass. The ui Viewer takes content: a profile, offline when none is given, and ViewerOptions.accessToken and the { ion, accessToken } tileset form are gone. Ten core classes get private constructors. Public API changes are in api/surface.txt; @cesium/ion joins the fixed release group (your CS-1377 A). No new outside dependency.

Two rounds plus a review pass. Round 2's Opus review found two small Importants, fixed in the review pass (79e5592c00): the kit now runs its error and cancellation checks on a fresh provider, so a caching resolver like ion's can't pass them unrun (ion now passes with every check run), and ITwinResolver keeps its token in a module WeakMap, with canary tests for inspect, JSON and clones. Tokens live only in closures, and the evaluation token is the existing one. Deferred Minors (unaborted loader signals after a failed create, a parked engine, a Moon warning that existed on main) go to a later Viewer item. The replay resolves one conflict by moving its API-reference group rules into CS-1602's fragments. Its gates run on the replay; a cold-start measurement of the Viewer's start runs tonight in the quiet window. Fence: the request path (CS-1626), ion's credential adapter (CS-1618), worker requests (CS-1564), the folder provider (CS-1565), shader trust (CS-1587).

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next merge train; tonight's cold-start run checks the Viewer's start.
- B. B. Hold it: Nothing merges; ion stays in core and the Viewer keeps accessToken.

Recommended: A. Merge it. It is the module split the design settled, its review's two Importants are fixed with tests, and its checks are clean.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.

The owner's words, 2026-11-30: "merge 1663".
