---
id: CS-1720
title: Defer the render context kernels of features off at the first frame, each behind a wait in its pass
kind: work
state: proposed
created: 2026-12-01
project: CS-389
needs: [CS-1711]
---

**Proposal** (CS-686). Source: CS-1711's executor, 2026-12-01. Why now: the owner wants startup fixed as soon as possible, and these kernels compile before the first frame although their features are off then. Rough size: medium. Decider: the owner. Filed: 2026-12-01.

## Done when

- The render context's kernels for features off at the first frame (AO, FXAA, occlusion culling, picks, ray casts, points, patches, the translucency sort and composite, splats) compile after `Engine.create`, each behind a wait in its own pass, as CS-1711 does for pipelines.
- A feature turned on before its kernel is made waits by name. Nothing draws wrong, and `whenReady` and CS-1719's signal count them.
- Dyno's coldstart and first-pixel runs measure before and after, with run IDs, and the Lab parity suites match the previous commit.

Not decided here: which features are on by default (CS-1246, and the viewer's defaults).
