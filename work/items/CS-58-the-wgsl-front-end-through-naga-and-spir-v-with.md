---
id: CS-58
title: "The validation of page and content WGSL: naga's checks in the shader module, refusals with spans, and the host's own unbounded-loop option"
kind: work
state: planned
created: 2026-11-13
project: CS-10
needs: [CS-48, CS-57, CS-1459, CS-1645, CS-1687, CS-1948]
---

The validation of page and content WGSL (`docs/design/wgsl-input.md`, section 4), in the shader module CS-57 builds. Needs CS-57.

## Done when

> **Rescoped on 2026-11-29** at CS-1459's merge (CS-1597 A), under the owner's CS-1594 answer (fetched content never lifts the loop check). The lines below replace the earlier ones, kept under "Earlier done-when".

- Page and content WGSL are validated with the checks: the shader module's job, refusals with spans, and a fixture per rule.
- `EngineOptions.allowUnboundedLoops` lifts the loop check for the host's own code only, with `enabled` on custom shaders and styles and `Engine.suspended`.
- Content stages never lift the check; trust for fetched content is CS-1587's.
- It takes CS-68: bounded loops are a validation rule now (section 4.2, check 4). The check counts iterations through nested loops and calls, at most 256 per invocation.
- It needs F5 (render-context recovery) before it ships the lift, once F5 is filed.
- Dyno measures the shader module's first load, cited by run ID (CS-859). It came from CS-1433 by the owner's answer to CS-1901 (A, 2026-12-07).

### Earlier done-when

- The spike's WGSL function lowers and evaluates exactly against its float64 form, and its gradient matches central differences.
- Every refused construct in a fixture list gives its diagnostic with the right span.
- `checkBundle` shows naga only in a lazy chunk.
- A page that never uses a WGSL function never fetches it.

## Files

- cesium-runtime's workspace: the shader module's crate
- `packages/core/src/shaders/link/`

## Plan

`docs/design/wgsl-input.md`, section 4.

## Note (2026-11-26)

~~CS-1438's design changes this item's approach: the WGSL front end lifts naga's IR into Cesium IR (CS-1450), so the SPIR-V bridge serves Slang.~~ Struck on 2026-11-29: CS-1450 is dropped; the validation reads naga's IR directly.

## Note (2026-11-27)

Held on CS-1459, the design that restructures the Cesium IR plans around WGSL as the engine's input (CS-1458). CS-1459 gives this item its disposition: kept, rescoped, merged or dropped.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): retitled to the validation it now is, and it takes CS-68 (merged here).

## Note (2026-11-30, generated WGSL validated too)

The owner answered CS-1686 A: WGSL that cesium-runtime generates from content styles (style stages and vector paint) also passes this item's checks at run time, once per style and schema pair in a job, before it's linked. This item amends `docs/design/wgsl-input.md` section 4.1 ("Not validated at run time") and `docs/design/vector-seam.md` section 4.4 to say so, and its tests include a planted unbounded loop in a writer's output, refused by name.

## Note (2026-11-30, waits for the trust model)

The owner chose "File it; CS-58 waits (Recommended)": this item needs CS-1687 (the trust model for shader code from the host and its plugins) and builds to its answers.

## Note (2026-12-05, from CS-1643)

CS-1643's review: this item's checks take the style-tree readback fixture CS-1643 adds, so 2.0's style results and cesium-runtime's are checked against the same cases.
