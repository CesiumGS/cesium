---
id: CS-28
title: The `@cesium/next/gpu` entry point
kind: work
state: done
created: 2026-11-13
project: CS-8
needs: [CS-23]
claimed_by: orch-11-CS-28
touches: [packages/next/src/gpu/**, packages/next/api/surface.txt, packages/next/test/importBoundary.test.ts]
---

The `@cesium/next/gpu` entry point. Needs CS-23.

## Done when

- The main entry exports no GPU type.
- The import-boundary test covers `@cesium/next/gpu`.
- `api/surface.txt` shows the GPU exports moved to `@cesium/next/gpu`.

## Plan

`docs/superpowers/plans/2026-11-13-engine-profiles.md`, its milestone table.
