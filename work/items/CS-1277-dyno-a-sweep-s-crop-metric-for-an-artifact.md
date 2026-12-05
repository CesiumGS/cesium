---
id: CS-1277
title: "Dyno: a sweep's crop metric for an artifact, measured against a shadowed setting, not against shadows off"
kind: work
state: planned
created: 2026-11-24
project: CS-389
---

> **Proposal.** Source: CS-166 (the ×10 cliff bands), relayed by orch-11 (2026-11-24). Why: the cliff bands turned out to be shadows cast by terrain skirts. A crop metric that compares shadows on with shadows off mostly measures the exposure difference between the two, which swamps the crop's own difference. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- A sweep's crop metric for an artifact compares against a shadowed setting, such as the same shadows without the artifact's cause, not against shadows off.
- The sweep's record names the reference setting, and a test shows an exposure change alone doesn't move the metric.

## Note (2026-12-05, committed)

Committed into CS-479 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
