---
id: CS-1278
title: Re-run CS-395's example-scene runs after CS-166's settle fix
kind: work
state: planned
created: 2026-11-24
project: CS-389
needs: [CS-166]
---

> **Proposal.** Source: CS-166, relayed by orch-11 (2026-11-24). Why: run `2026-11-22T20-27-35-715Z-mac-apple` settled every example scene before its tilesets had loaded, so its reference images show unloaded scenes. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- CS-395's example-scene runs are run again after CS-166's settle fix, and each run settles only after its tilesets load.
- The new run IDs replace the old run's in CS-395's references, and the old run is marked as superseded.

## Note (2026-12-05, committed)

Committed into CS-479 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
