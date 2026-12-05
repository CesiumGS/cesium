---
id: CS-1430
title: CS-569's placeholder-sun notice moves to SupportNotices.limit
kind: work
state: planned
created: 2026-11-25
project: CS-8
needs: [CS-507, CS-569]
---

> **Proposal.** Source: CS-507's report (silent fallbacks become support notices), relayed by orch-11 on 2026-11-25. Why now: CS-569's placeholder-sun notice predates CS-507's SupportNotices. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- CS-569's placeholder-sun notice goes through `SupportNotices.limit`: it warns once, and throws under strict mode, like the other limits (tested).
- The docs of `View.body` and `ViewOptions.body` (`packages/core/src/scene/View.ts`) say that a view on a body other than the Earth or the Moon is lit by the Earth's sun. That sun is a placeholder, which the engine reports once (rule `body.placeholderSun`), until CS-1339. CS-569 left these lines alone because CS-202 rewrote them.
- CS-507's six review Minors, which touch the same notice path, are fixed in the same change. They are one allocation per world per tick, test gaps, "frame" used for "tick", and a stale `casterScale`. The full list is in the orchestrator's `pending-CS-507-minors.md`.

## Note (2026-12-05, committed)

Committed into CS-467 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
