---
id: CS-1984
title: "Should globe imagery reach past one texture array, and how: Pool A (two arrays), B (an atlas) or C (no pool, ancestors past the limit)?"
kind: decision
state: done
created: 2026-12-05
project: CS-17
decider: owner
answer: "Pool A: two arrays"
answered_at: 2026-12-06T01:46:06Z
answered_via: question-tool
answered_by: owner
---

> **Source:** CS-1743's design, `docs/design/texture-reference-pool.md`, section 8, in the reviewer's corrected wording (CS-1743's Result), relayed by orch-11 on 2026-12-05. The cost was measured in the Lab spike `spikes/texturePool.ts` on one Apple M2 (runs named in CS-1743's Result). The same note unblocks CS-1262 (an ancestor's imagery past the byte budget, recommended B). Basis: blast radius, and a change custom shader authors would see.

## Question and options

**Q1** (the owner's: its blast radius, and a change custom shader authors would see). Should globe imagery reach past one texture array, and how? Today one array holds 2,048 slices on the Mac (256 at WebGPU's default limit). Valley ×4 at α 1 needs about 2,330 slices, and ×10 about 11,406. The 1 GiB default budget holds about 3,072 slices with mips.

- **Pool A:** two arrays behind a switch, sampled with implicit derivatives. WGSL's uniformity check is off only on the imagery function, and stays on for the rest of the surface module and for custom shaders. Filtering stays as today, 16× anisotropy included. At the default budget a 2,048-layer device draws about 3,072 slices instead of 2,048, so ×4 fits (512 on a 256-layer device). Cost on one Apple M2, net of the pass's fixed cost: about the same per sample on 64-pixel tiles, and about 3.4× on 16-pixel tiles, which is still less absolute time there. Gross, the 16-pixel pass is under 2×. Not measured: other GPUs, 16× anisotropy's cost, real scenes. It needs one more sampled-texture binding (Q2).
- **Pool B:** an atlas array. No new binding, the cheapest per sample, and 64 slices a layer. Under 16× anisotropy a slice's filter reaches its neighbors at grazing angles, and that image effect isn't measured. Bindless would replace it.
- **Pool C:** no pool. Past one array's layers, tiles draw an ancestor's imagery (CS-1262's B), with no shader change. ×4 draws about one tile in eight from an ancestor.

**Recommendation: Pool A**, with 2 arrays on every device.

## Answer

The owner, 2026-12-05, through the question tool: "Pool A: two arrays (Recommended)". Globe imagery reaches past one texture array through two arrays behind one sampling function, with WGSL's uniformity check off only on the imagery function. CS-1985 (the second binding) is now asked.
