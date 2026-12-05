---
id: CS-1029
title: User custom shaders (CustomShader WGSL and Slang, and CustomShader.fromSlang) pass the loop guard before they reach the GPU
kind: work
state: planned
created: 2026-11-22
project: CS-8
---

> **Proposal.** Source: CS-971's GPU-safety review (2026-11-22). Why now: AGENTS.md's GPU-safety rule protects every app on the machine, and a user's `while (true)` in a custom shader reaches the GPU today. `loopGuard.ts` covers only user post stages. Size: small to medium. For alpha.1 if user custom shaders ship in it. Decider: owner. Filed 2026-11-22.

## Done when

- Every user shader path (`CustomShader` WGSL and Slang for models and tilesets, and `CustomShader.fromSlang`) runs through the loop guard, or is refused with a message that names the loop.
- A test feeds an unbounded loop through each path, and none reaches the GPU unguarded.

## Note (2026-11-25)

~~The owner's CS-1400 removes the direct Slang and WGSL inputs (CS-1403). This guard covers those paths only until then, as an interim GPU-safety fix.~~ Struck on 2026-11-29: CS-1458 keeps WGSL as the input, so CS-1403 no longer removes these paths. This guard is the interim fix through `loopGuard.ts`, until the rescoped CS-58's validation retires it (`docs/design/wgsl-input.md`, section 8).

## Note (2026-12-05, committed)

Committed into CS-1158 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
