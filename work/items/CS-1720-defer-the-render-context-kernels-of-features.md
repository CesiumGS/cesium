---
id: CS-1720
title: Defer the render context kernels of features off at the first frame, each behind a wait in its pass
kind: work
state: planned
created: 2026-12-01
project: CS-389
needs: [CS-1711]
---

**Proposal** (CS-686). Source: CS-1711's executor, 2026-12-01. Why now: the owner wants startup fixed as soon as possible, and these kernels compile before the first frame although their features are off then. Rough size: medium. Decider: the owner. Filed: 2026-12-01.

## Done when

- The render context's kernels for features off at the first frame (AO, FXAA, occlusion culling, picks, ray casts, points, patches, the translucency sort and composite, splats) compile after `Engine.create`, each behind a wait in its own pass, as CS-1711 does for pipelines.
- A feature turned on before its kernel is made waits by name. Nothing draws wrong, and `whenReady` and CS-1719's signal count them.
- Dyno's coldstart and first-pixel runs measure before and after, with run IDs, and the Lab parity suites match the previous commit.
- The later compile round (CS-1711's 40 pipelines, and these kernels) starts once the content workers are up, or yields to their startup. Today it runs beside worker start, and the WebAssembly loads among it, and slows them by 2.8 to 4.6 times on cold loads, which cancels the engine's gain at the first pixel. A quiet before-and-after run shows the first pixel improving, with run IDs.

Not decided here: which features are on by default (CS-1246, and the viewer's defaults).

## Note (2026-12-02, committed with the later round's ordering)

CS-1711's quiet re-measure compared c6d576e27a (run 2026-12-02T03-01-59-643Z-mac-apple) with 56c76f6a32 (run 2026-12-02T03-08-03-720Z-mac-apple), with the same ion round trips. Engine setup was 0.81 to 1.02, so about a tenth shorter. The first pixel showed no clear change, 0.87 to 1.09, because worker start took 2.8 to 4.6 times longer cold: the later compile round competes with it. Asked how to fix that, the owner chose "Fold into CS-1720": "Commit the kernel-deferral proposal (CS-1720) with this added; one larger item." So this item is planned, and it now also orders the later round after the workers.
