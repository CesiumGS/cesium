---
id: CS-1175
title: "milk-truck-fleet's GPU time per frame: where 600 ms goes in 100,000 instanced trucks"
kind: work
state: planned
created: 2026-11-23
project: CS-198
---

> **Proposal** (CS-686). Source: CS-1152's proof runs, via orch-11. Why now: 2.0 spends about 600 ms of GPU time per frame on milk-truck-fleet, even GPU-paced (run 2026-11-24T02-58-14-658Z-mac-apple), so the scene is unusable and its uncapped orbit lost the WebGPU device. Rough size: medium (a profile first; the fix depends on what it finds). Decider: owner. Filed: 2026-11-23.

## Done when

- A GPU profile of milk-truck-fleet says where the time per frame goes (vertex work, culling, overdraw, translucency, shadows or other passes), cited by Dyno run IDs.
- The cause is named, and either fixed with a before-and-after GPU-paced run, or filed as its own items.
- Related: CS-38 (lighting and instancing, in the WebGL 2 renderer).

## Note (2026-12-05, committed)

Committed into CS-484 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
