---
id: CS-1725
title: Merge CS-1719, engine.pipelinesReady
kind: decision
state: done
created: 2026-12-01
project: CS-389
decider: owner
answer: "A. A. Merge it: It merges once its train is green; CS-1723 then starts and settles the destroy rule for every readiness promise, this one included."
answered_at: 2026-12-02T03:53:18Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1719 into main? As you chose on CS-1717 ("Add a public signal"), the engine gains engine.pipelinesReady, a `Promise<void>` marked @experimental. It resolves once every pipeline the engine makes at startup is made, CS-1711's later round included, and at once on WebGL 2. It rejects, naming the pipeline, when one fails to compile (the same failure that goes to engine.errors as kind "pipeline"), and when the device is lost or the engine is destroyed first, so it never hangs; it is never unhandled. A context made again gives a new promise. What a destroy rejects with is settled in CS-1723 for every readiness promise at once, so for now a host shouldn't depend on that error's message.

An Opus review found no Important and called the design sound: a promise property reads like the engine's other ready promises (ContentSource.ready, Viewer.ready), and whenReady stays a method because it takes a view. api/surface.txt lists exports, not members, so it doesn't change; the member is recorded in the thread protocol's members table, as Engine.sources and Engine.open were. The handbook's Public API tab has a new "Starting the engine" section on what Engine.create, pipelinesReady and whenReady each promise. Train AAAA passed the type check, the scans and the full suite; Lab parity on the replay is running (the loss wiring in laterPipelines.ts moved). Changeset: minor for @cesium/core and cesium.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It merges once its train is green; CS-1723 then starts and settles the destroy rule for every readiness promise, this one included.
- B. B. Hold it: No public signal; ctx.pipelines.laterSettled() stays internal, and CS-1723 waits.

Recommended: A. Merge it. It is the signal you asked for, reviewed and checked, and marked experimental.

If unanswered by 2026-12-03T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
