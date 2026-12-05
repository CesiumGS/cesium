---
id: CS-1253
title: `dyno lab --changed` sees both sides of a rename, and never reads a suite name as its base
kind: work
state: planned
created: 2026-11-24
project: CS-195
needs: [CS-581]
---

> **Proposal.** Source: CS-581's review, relayed by orch-11 (2026-11-24). Why now: with rename detection on, a file renamed out of `packages/core/src/ir` lists only its new name, so the gate can miss it. Nothing tests that `--changed` followed by a suite name isn't read as a git ref. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- `changedFiles` passes `--no-renames`, with a test that a file renamed out of `packages/core/src/ir` still selects irWgsl.
- The trigger widens from `packages/core/src/ir` to the shader code paths (the route compiler's IR, the engine's shaders and the shader module's crate), with a test for each.
- A test shows `dyno lab --changed <suite>` with no base refuses or uses the default base, and never reads the suite name as a ref.

## Note (2026-12-05, committed)

Committed into CS-483 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
