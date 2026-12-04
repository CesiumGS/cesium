---
id: CS-267
title: The styling language in cesium-runtime, over points, lines, polygons and B-rep faces
kind: work
state: planned
created: 2026-11-13
project: CS-190
needs: [CS-1140, CS-1459, CS-1672]
---

**Proposal** (CS-686). Source: later, a copy of the follow-up list in `docs/design/styling-language.md`, made by the 2026-11-13 plan migration. Why now: Nothing committed needs it; no release on the ladder names it. It also waits on CS-1140 and CS-55 (CS-265 was closed as superseded). Rough size: large, a project of its own. Decider: the owner. Filed: 2026-11-13.

## Done when

The note's spikes, with Slang styles (CS-1462) and the 1.x front end in cesium-runtime: a provider registry with rate inference, a per-world feature state table by stable ID, one style over points, lines and B-rep faces, and moving and generating operators; then geometry measures, legends and labels.

Detail: `docs/design/styling-language.md`; `docs/design/wgsl-input.md`, section 6.

## Note (2026-11-28)

CS-55 closed without merging (the owner, 2026-11-28). This item now waits on CS-1459, which gives it its disposition under CS-1458.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): the same spikes, in cesium-runtime with Slang styles. It needs CS-1463 too.

Needs CS-1672 in place of CS-1463 (dropped). The owner, 2026-11-30, answered A on CS-1671: content and third-party styling is declarative only; Slang and WGSL are for trusted code (engine authoring, a host application's own custom shaders).

## Note (2026-12-04, alpha.1)

Committed into CS-1771 (cesium-runtime styling and shading: the later work) in alpha.1, on the owner's word, triaging proposals left waiting.
