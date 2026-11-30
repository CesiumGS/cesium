---
id: CS-1258
title: Should WebGL 2's `view.support` require all four content kinds before it draws them?
kind: decision
state: done
created: 2026-11-24
project: CS-8
decider: owner
answer: 'A, widened (the owner, 2026-11-29): "for alpha.1 the webgpu path needs to support all of this, breps, point clouds, 3dgs, voxels, vectors, globe, terrain, imagery, meshes, etc. the webgl 2 path needs to support all of these as well. time dynamic tiles across both as well. f-reps can go in a later alpha"; and "New drawing milestone": one new alpha.1 milestone holds the drawing work, and the rest stays in its release'
answered_at: 2026-11-30T04:51:18.827Z
answered_via: question-tool
answered_by: owner
---

> **Decision for the owner.** Source: CS-30 (the WebGL 2 renderer's facts and support rules), relayed by orch-11 (2026-11-24). It is a public shape. Filed 2026-11-24.

## Question

Should `view.support`'s `content.required` list all four content kinds (globe, terrain, imagery and meshes) on WebGL 2 before that renderer draws them, with the required-content invariant failing until it does? Or only the kinds it draws?

## Options

- A. All four. The plan's invariant 2 says every renderer persona supports the required content from its first persona. CS-36 and CS-37 each add a test that their kind actually draws.
- B. Only the kinds WebGL 2 draws today, growing as CS-36 and CS-37 land.

**Recommendation (the executor's):** A.
