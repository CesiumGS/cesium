---
id: CS-372
title: Custom shading and styling leftovers
kind: work
state: planned
created: 2026-11-13
project: CS-10
needs: [CS-61]
---

**Proposal** (CS-686). Source: later, a copy of the follow-up list in `docs/history/custom-shading-milestone.md`, made by the 2026-11-13 plan migration. Why now: Nothing committed needs it; no release on the ladder names it. It also waits on CS-61. Rough size: large, a project of its own. Decider: the owner. Filed: 2026-11-13.

## Done when

- Integer attributes and metadata, more than four named values, uniform arrays and more matrix and texture kinds, more property textures and texture coordinates, translucency from a style's alpha, and point-cloud style fields.
- Texture and sampler kinds beyond today's (CS-65, merged here). WGSL has textures; CS-65's notes on sampler state and defined reads carry over, and its note on explicit level of detail goes to CS-1426.

Detail: `docs/history/custom-shading-milestone.md`.

## Note (2026-11-29, the WGSL restructure)

Kept by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12): it needs the rescoped CS-61 and takes CS-65.

## Note (2026-12-04, alpha.1)

Committed into CS-1771 (cesium-runtime styling and shading: the later work) in alpha.1, on the owner's word, triaging proposals left waiting.
