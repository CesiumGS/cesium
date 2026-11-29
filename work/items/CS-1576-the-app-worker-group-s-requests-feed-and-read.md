---
id: CS-1576
title: The app worker group's requests feed and read origin health
kind: work
state: planned
created: 2026-11-29
project: CS-16
needs: [CS-146]
---

> **Planned** from CS-146's third round, relayed by orch-11 on 2026-11-29.

`WorkerPool.ts` makes its own `WorkerFetchServer` for CS-89's app worker group, so that group's requests take the default policy and feed no samples to origin health (CS-146).

## Done when

- The app worker group's requests go through the same origin-health policy and samples as the content workers', through one fetch server or a shared health store.
- A test: a slow origin seen by app-group requests throttles content requests to the same origin, and the other way round.

## Note (2026-11-29, from CS-146's review)

The fix is likely one line: pass `() => this.network` to the app group's fetch server in `WorkerPool.ts`, around line 133.

## Note (2026-11-29, from CS-808's check)

A Minor for this item: the content pool serves `dataRead` with the worker's own scope, not the job's, unlike the Moon map group.
