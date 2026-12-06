---
id: CS-1985
title: "If Pool A: where does the second sampled-texture binding come from?"
kind: decision
state: done
created: 2026-12-05
project: CS-17
needs: [CS-1984]
decider: owner
answer: "(a) Merge two tables"
answered_at: 2026-12-06T01:46:48Z
answered_via: question-tool
answered_by: owner
---

> **Source:** CS-1743's design, `docs/design/texture-reference-pool.md`, section 8, in the reviewer's corrected wording (CS-1743's Result), relayed by orch-11 on 2026-12-05. The cost was measured in the Lab spike `spikes/texturePool.ts` on one Apple M2 (runs named in CS-1743's Result). The same note unblocks CS-1262 (an ancestor's imagery past the byte budget, recommended B). Contingent: asked only if CS-1984 is answered Pool A, and `proposed` until then.

## Question and options

**Q2** (contingent on Q1 being Pool A). Where does the second binding come from?

- **(a)** Merge the BRDF table and the sun's light table into one 2-layer `rgba16float` `texture_2d_array`, 256 × 64: the sun table in layer 0 and the BRDF in layer 1. Side-by-side packing would bleed half a texel. `buildSunLight`'s clear (`Sky.ts`) must target only its own layer's view. Glare (`glare.slang`) binds a 2D view of layer 0. This is internal only, and custom shaders keep 2.
- **(b)** Custom shaders keep 1, so a custom shader that reads two property textures fails under the base tier.
- **(c)** A shader variant per limits tier, against the binding-counts-to-a-floor rule.

**Recommendation: (a).**

## Answer

The owner, 2026-12-05, through the question tool: "(a) Merge two tables (Recommended)". The BRDF table and the sun's light table merge into one 2-layer rgba16float texture array (256 × 64, the sun table in layer 0, the BRDF in layer 1); custom shaders keep 2 texture slots.
