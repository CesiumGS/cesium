---
id: CS-1309
title: test/dynoWork.test.ts's live-run case works in a clone of any branch
kind: work
state: planned
created: 2026-11-24
project: CS-609
---

> **Proposal.** Source: CS-1091's report (2.0 installs with pnpm), relayed by orch-11's report audit (2026-11-24). Why now: test/dynoWork.test.ts's live-run case needs a local cesium-2.0-webgpu-poc branch, so it fails in a clone of any other branch. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- test/dynoWork.test.ts's live-run case passes in a fresh clone of any branch, without a local cesium-2.0-webgpu-poc branch.

## Note (2026-12-05, committed)

Committed into CS-1646 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
