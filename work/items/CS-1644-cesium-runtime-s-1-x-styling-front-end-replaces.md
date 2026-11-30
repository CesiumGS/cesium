---
id: CS-1644
title: cesium-runtime's 1.x styling front end replaces `styleExpression.ts` for `FeatureStyle` and `VectorStyle`
kind: work
state: planned
created: 2026-11-29
project: CS-190
needs: [CS-1205, CS-1206, CS-1643]
---

## Done when

- cesium-runtime's 1.x styling front end replaces `styleExpression.ts` for `FeatureStyle` and `VectorStyle`, carrying CS-55's rules and tests.
- It takes over CS-1232 (VectorStyle), which was dropped into it.

## Notes

From the WGSL restructure's follow-ups (docs/design/wgsl-input.md §13, F4), filed on 2026-11-29 in the IR sweep the owner asked for ("we decided against cesium IR, do a sweep of all open items").

Not decided here: the styling language's form (CS-501).
