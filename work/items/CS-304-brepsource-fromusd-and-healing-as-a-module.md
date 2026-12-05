---
id: CS-304
title: `BrepSource.fromUsd`, and healing as a module
kind: work
state: done
created: 2026-11-13
project: CS-193
needs: [CS-299, CS-576]
claimed_by: orch-11-CS-304
---

## Done when

USD BRep reads in the browser into `BrepForm`, with healing as an optional module.

Detail: `docs/design/breps-and-geometry-queries.md`, "Order", step 8.

## Outcome

`BrepSource.fromUsd` (`packages/core/src/brep/usd.ts`) reads usd-brep's `BrepArray` from composed prims into `BrepForm`, with CS-576's adapter bounded by a `ContentBudget`, as CS-1737's answer A chose. Healing is a seam (`packages/core/src/brep/heal.ts`, `BrepHealer`) with `toleranceHealer` as its first module. Not here: the subset reader's promotion and hardening (CS-559, CS-1068), SMLib's healer behind the seam, and CS-1736's NURBS entries in `BENTLEY_brep`, which pair with the tiler (CS-305). The first review's fix round made UV trim curves follow the stage's units on analytic faces, checked every scaled number finite (and the tolerance against 32-bit floats and the b-rep's extent), charged validation and healing to the read's budget, made the healing seam work on a copy and check what a healer gives back, and added each form's validator findings to the read (`problems`). The names are `@experimental`. Closed by orch-11-CS-304 on 2026-12-05.

## Questions for the owner

1. **Public API.** `BrepSource.fromUsd`, `toleranceHealer` and the healing seam's types are exported from `@cesium/core/brep`, tagged `@experimental`.
   - A: keep them public as experimental names now.
   - B: rename `BrepSource` (a working name from the design note) before anything depends on it.
   - C: keep them internal until CS-559 promotes the subset reader. Examples couldn't use them until then.
   - Recommendation: A. The tag says they may change, and an example can try the path now.
2. **Defaults for `metersPerUnit`.** Two cases differ:
   - When the file omits `metersPerUnit`, 0.01 (centimeters) is USD's own fallback, and that is right.
   - When the caller omits the option, the stage's value is unknown. Today the reader assumes 0.01, so a stage in meters reads 100 times too small, and nothing flags it.
   - A: keep the default of 0.01.
   - B: make `metersPerUnit` required. The caller applies USD's fallback when the file omits it, and `UsdBrepResult` reports the value used.
   - Recommendation: B.
3. **The healer's limit.** `toleranceHealer` widens to at most 1,000 times the file's tolerance, never past 1% of the b-rep's extent, and never past `maxGap` meters when the caller gives one (no default).
   - A: keep these defaults.
   - B: give `maxGap` a default absolute cap in meters too (1 mm, say), beside the factor.
   - Recommendation: A, with B open: a fixed cap in meters bites small parts and large ones differently, and the extent's share already scales with the part.

### Owner answers (2026-12-05)

- CS-1894 A (public API): merge with the experimental names.
- CS-1895 B (`metersPerUnit`): required. The caller applies USD's fallback, 0.01, when the file omits it, and `UsdBrepResult` reports the value used. A missing, non-finite or non-positive value is refused with a `TypeError`.
- CS-1896 A (the healer's limit): keep the healer's limits.

## Note for the owner (not a question)

CS-1736's answer C ("the direct split as the client's path") may also mean `fromUsd` should use the direct split, which today lives only in `spikes/brep-storage/decompose.ts`. The proposed `BENTLEY_brep` item could take a wider scope: move the direct split into `packages/core`, and use it in both `readBrepExtension` and `fromUsd`.
