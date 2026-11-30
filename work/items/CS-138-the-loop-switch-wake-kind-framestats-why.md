---
id: CS-138
title: The loop switch (`wake(kind)`, `FrameStats.why`)
kind: work
state: planned
created: 2026-11-13
project: CS-15
needs: [CS-134]
touches: [packages/core/src/scene/Engine.ts, packages/core/src/scene/engineContent.ts, packages/core/src/scene/ShaderBindings.ts, packages/core/src/scene/world/caps.ts, packages/core/src/scene/HeightClamping.ts, packages/core/src/scene/world/routes.ts, packages/core/src/render/world/bundles.ts, packages/core/src/streaming/DrawSink.ts, packages/ui/src/recorder.ts, packages/ui/src/recorderRows.ts, bench/suite/**]
---

The loop switch (`wake(kind)`, `FrameStats.why`). Needs CS-134.

## Done when

CS-134's check is removed because it's now true by construction. The power tests pass unchanged on `stats.loop`. Unattributed wakes are zero in the fake-device scenarios.

## Plan

`docs/superpowers/plans/2026-11-13-refinement-and-convergence.md`, its milestone table.
