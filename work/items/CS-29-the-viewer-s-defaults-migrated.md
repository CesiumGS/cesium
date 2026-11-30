---
id: CS-29
title: The Viewer's defaults migrated
kind: work
state: done
created: 2026-11-13
project: CS-8
needs: [CS-23]
claimed_by: orch-11-CS-29
touches: [packages/next/widgets/viewer.ts]
---

The Viewer's defaults migrated. Needs CS-23.

## Done when

- The Viewer turns shadows and ambient occlusion on for itself, and the profile catalog says the bare engine keeps both off (CS-1246 B, the owner, 2026-11-30).
- The Viewer's default look matches a bare engine's.
- The Viewer's capacities come from device limits, and each clamp is reported.
- The Viewer example looks the same as before.

## Plan

`docs/superpowers/plans/2026-11-13-engine-profiles.md`, its milestone table.
