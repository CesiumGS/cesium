---
id: CS-804
title: The Scenes view lists group D's example scenes beside the catalog
kind: work
state: planned
created: 2026-11-21
project: CS-389
needs: [CS-394]
touches: [bench/suite/views/Scenes.tsx, bench/suite/catalog/**, test/bench*.test.ts]
---

CS-394 added group D, the example scenes such as `vex-x10-zermatt`, and kept it out of Overview, scorecards and budgets. The Scenes view doesn't list group D yet, so there's no page that shows an example scene's runs beside the catalog's.

**Proposal** (CS-686). Source: CS-394's report, relayed by orch-11, 2026-11-21. Why now: example runs are recorded but can't be browsed. Rough size: small. Decider: the executor. Filed: 2026-11-21.

## Done when

- The Scenes view lists group D in its own section, labeled as example scenes that set no budgets.
- Each example scene links to its runs and its development metrics.
- Group D still stays out of Overview, scorecards and budgets, and a test checks this.

## Note (2026-12-05, committed)

Committed into CS-479 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
