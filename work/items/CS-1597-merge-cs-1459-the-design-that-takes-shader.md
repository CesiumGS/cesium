---
id: CS-1597
title: Merge CS-1459, the design that takes shader input as produced or validated WGSL, with content trust deferred
kind: decision
state: done
created: 2026-11-29
project: CS-10
decider: owner
answer: "A. A. Merge it: It joins the next merge train; CS-56, CS-1205, CS-1461, CS-1457 and CS-1170's path can start from it."
answered_at: 2026-11-29T18:56:47.298Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1459's design into main? docs/design/wgsl-input.md replaces Cesium IR as the structure (your CS-1458 and CS-1539): the engine takes WGSL it produced or validated, never Slang in the page. It covers the stub entry point and its spike, what is new beside CustomShaderOptions, evaluation by columns with the WGSL and 1.x GLSL writers, where today's TypeScript goes, WESL and what a measurement must show, the path tracer and native targets, and every item that needed it (a disposition table). The loop check lifts only for the host's own code, under EngineOptions.allowUnboundedLoops once render-context recovery (F5) exists; fetched content never lifts it, and trust for fetched content is deferred to a design of its own (F6), as you chose. Six plans and design notes that still describe Cesium IR carry 'superseded in part' banners. The handbook's shading tab says the same for outside readers.

Five rounds. The first review's three Importants (stale documents, unscoped trust, the lift before recovery) closed in round 1. Rounds 2 to 4 each found the next leg of fetched-content trust; you chose 'Fix the origin rule', then 'Provenance with the bytes', then 'Merge, defer content trust'. The deferral round's check found no Important; I fixed its one security-relevant Minor on the branch (a stage is tagged by how it enters, so text the application passes in is host code it vouches for, and a style or shader the engine loads from a URL is content). Follow-ups for the main session: F6 (needs CS-1585 and CS-1459), CS-58's rescoped done-when, and CS-1208 and CS-1342's outcome rescoped to pin cesium-runtime's version instead of FORMAT.md.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next merge train; CS-56, CS-1205, CS-1461, CS-1457 and CS-1170's path can start from it.
- B. B. Hold it: Nothing merges; the items that wait on it stay waiting.

Recommended: A. Merge it. Every Important is closed or deferred by your answers, and the design unblocks five items.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
