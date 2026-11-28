---
id: CS-55
title: Styles move onto Cesium IR, literals as uniforms
kind: work
state: dropped
reason: "Closed on the owner's word (2026-11-28, closing the branches the styling decisions made obsolete): under CS-1458, styles lower in cesium-runtime's Rust tree, not onto the TypeScript Cesium IR. This supersedes CS-1424's merge answer. Branch hitld/CS-55-styles-on-ir stays as a reference for the port."
created: 2026-11-13
project: CS-10
needs: [CS-50, CS-51, CS-52]
touches: [packages/next/src/ir/**, packages/next/src/scene/styleExpression.ts]
---

Styles move onto Cesium IR, literals as uniforms. Needs CS-50, CS-51 and CS-52.

## Done when

- `test/styleParity.test.ts` (1.x as oracle), `test/style.test.ts` and `test/vectorStyle.test.ts` pass unchanged.
- `FeatureStyle.evaluate` agrees exactly with 1.x's CPU `Cesium3DTileStyle` on the parity styles (the spike's result).
- The `tileset` parity suite with styles shows FLIP at the unstyled baseline.
- A value edit makes no new module or pipeline (a fake-GPU count test, as `test/styleCost.test.ts`).
- The bundle guard passes.

## Plan

`docs/superpowers/plans/2026-11-13-cesium-ir.md`, its milestone table.
