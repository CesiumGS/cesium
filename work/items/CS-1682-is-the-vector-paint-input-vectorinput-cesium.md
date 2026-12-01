---
id: CS-1682
title: Is the vector paint input (VectorInput, cesium-vector-inputs/0.1) reserved as experimental public API before beta.1, for a host's own paint?
kind: decision
state: done
created: 2026-11-30
project: CS-190
decider: owner
answer: "this should be in alpha.1"
answered_at: 2026-12-01T01:05:06Z
answered_via: question-tool
answered_by: owner
---

## Question

From CS-1461's design (`docs/design/vector-seam.md`, section 14). Is the vector paint input (`VectorInput`, `cesium-vector-inputs/0.1`) reserved as experimental public API before beta.1, for a host application's own paint? The API and seams freeze at beta.1 (CS-531). Host paint is trusted code under CS-1671 A.

## Options and recommendation

- A. Reserve it before beta.1 as `@experimental`, beside the viewer inputs (CS-1206), with host paint validated as custom shaders are.
- B. Keep it engine-internal until a second algorithm and the parity suite have run, and offer host paint after beta.1 as an addition.
- C. Make it public and stable at beta.1.

Recommended: A. The shape is small and versioned with additive minors, and B would make host paint a post-beta addition to a frozen seam. CS-1461's Opus review agreed.

Not blocking: nothing waits on it before beta.1's API review. For the owner's daily digest.

## Answer

The owner answered "this should be in alpha.1" (front matter): `VectorInput` is reserved as experimental public API, in alpha.1 rather than only before beta.1. CS-1688 (the paint contract) builds it, in CS-1639.

## Note (2026-11-30)

The owner: "also for the paint input thing, we need to be careful about security, we already decided slang can't be the styling language, so any paint shading code we generate needs to be safe (which it should be since we generate it)." Generated paint is now validated at run time too (CS-1686 A). Host paint stays the host's own trusted code (CS-1671 A, CS-1460 A); content never supplies paint WGSL (vector-seam.md, section 4.4).
