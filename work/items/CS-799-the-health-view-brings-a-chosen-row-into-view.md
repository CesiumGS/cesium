---
id: CS-799
title: The Health view brings a chosen row into view, so a link from Your move lands on it
kind: work
state: planned
created: 2026-11-21
project: CS-389
touches: [bench/suite/views/workHealth.tsx, bench/suite/views/workHealth.css, test/dynoWorkHealth.test.ts]
---

CS-753's calmer Your move links each health exception to the Health view. The link opens the view, but it doesn't bring the chosen row into view, so the owner has to find it in a long list.

**Proposal** (CS-686). Source: CS-753's report, relayed by orch-11, 2026-11-21. Why now: Your move's links are the main way into Health. Rough size: small. Decider: the executor. Filed: 2026-11-21.

## Done when

- A link with a chosen exception opens Health with that row scrolled into view, focused and marked, and nothing else on the page moves.
- With reduced motion, the scroll is a jump.
- Tested with a row near the end of a long list, from the pointer and from the keyboard.

## Note (2026-12-05, committed)

Committed into CS-751 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
