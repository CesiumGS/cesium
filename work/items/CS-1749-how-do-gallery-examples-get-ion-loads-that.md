---
id: CS-1749
title: How do gallery examples get ion loads that retry and warn? (clip-effects, from CS-1740)
kind: decision
state: done
created: 2026-12-04
project: CS-199
decider: owner
answer: "Host-supplied ion loader (Recommended): ExampleContext gains an ion loader the host supplies; Dyno's does the account-first retry; no token passes through the context. Recorded for the API review, since examples reach past the public API."
answered_at: 2026-12-04T20:59:02Z
answered_via: question-tool
answered_by: owner
---

## Question

From CS-1740: clip-effects loads terrain (ion asset 1) and Bing imagery (asset 2) through direct calls, so with a refused account token the whole example fails with ion's own error, with no retry and no Viewer warning.

## Options and recommendation

- A. A host-supplied ion loader in `ExampleContext`: Dyno supplies one that does the account-first retry (CS-1703, CS-1713), and no token passes through the context.
- B. A Viewer method an example can report a failure through, with no retry.
- C. Split clip-effects off to its own item for later.

Recommended (CS-1740's executor): A. Both A and B reach past the public API, and A touches a token boundary.

## Answer

A, in the front matter. CS-1750 builds it.
