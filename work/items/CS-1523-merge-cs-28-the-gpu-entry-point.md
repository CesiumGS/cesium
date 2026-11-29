---
id: CS-1523
title: Merge CS-28, the GPU entry point
kind: decision
state: done
created: 2026-11-28
project: CS-8
decider: owner
answer: "A. A. Merge it: It joins the next batch; GPU types come from the gpu entry from then on."
answered_at: 2026-11-29T16:04:19.712Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-28 into main? The main entry exports no GPU type and names none in its published types: GpuDevice, Capabilities and LimitsTier move to a gpu entry (@cesium/core/gpu and the umbrella's ./gpu), Engine.gpu becomes internal with gpuOf(engine) on the gpu entry, and EngineOptions.limits takes a main-entry LimitsOption.

Following the engine-profiles plan's milestone row. Owner paths: api/surface.txt, packages/core's and the umbrella's package.json exports, and the entry points' src/index.ts; the item planned these. A new boundary test reads the main entry's published .d.ts for any GPU type, not only exported names; WebGPU's own GPU* types and World's DeviceCapacities are left to CS-107, named in the test. Examples, bench, demo, the handbook viewer and ui use gpuOf, imported by package name. Reviews: an Opus review found 1 Important (the main API still named GPU types through Engine.gpu and EngineOptions), fixed in one round; a scoped Opus check found none, and a pass fixed the Minors (stale handbook text, internalMembers covers the gpu entries, LimitsOption checked both ways). Notes for CS-102: the main API has no device-lost or device-error event, so a host needs gpuOf(engine).events; Engine.environment's type holds a GPUTexture (CS-107). Merge note: CS-269 (ion, not yet approved) also adds an umbrella entry; whichever merges second keeps both. Changeset: @cesium/core and the umbrella, major (names leave the main entry), with how to migrate. Checked by the orchestrator on the replay 6b448020b8. Under your batch rule, the full suite runs once on the batch before any merge. A gate round on 2026-11-28, past the owner's pause at their word, merged main (two conflicts, kept both sides) and made Engine.ts's tier check type-only, so @cesium/core's sideEffects list stays as it is; a mutation of one tier fails tsc. Snyk wasn't run in that headless round (unauthenticated); the change is a type alias.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next batch; GPU types come from the gpu entry from then on.
- B. B. Hold it: Nothing merges; the main entry keeps naming GPU types.

Recommended: A. Merge it. It meets the plan's row, with a test that holds it, and its review's Important is closed.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
