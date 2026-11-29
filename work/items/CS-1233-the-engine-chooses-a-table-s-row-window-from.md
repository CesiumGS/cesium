---
id: CS-1233
title: The engine chooses a table's row window from its draws
kind: work
state: proposed
created: 2026-11-24
project: CS-17
needs: [CS-56]
---

> **Proposal.** Source: CS-56's review (tables and the bounded search), its done-when 5, relayed by orch-11 (2026-11-24). Why now: CS-56 is partial without it. Size: medium. Decider: owner. Filed 2026-11-24.

## Done when

- The engine chooses the row window from its draws, and recompiles when a draw outgrows it, with a test.
- The plan-and-profile example splits its road into draws of bounded station length.
- `corridorUnroll` switches to the table form.
- The plan-and-profile scene's first warped draw is no longer held by the corridor's compile, and the example's refinement chip shows no "compiling" entry for it (moved from CS-56's done-when 5, 2026-11-29).

## Note (2026-11-29, from CS-56's review)

Re-homed from CS-10 to CS-17 with CS-56 (its round re-homed it there), and given CS-56's done-when 5, which CS-56's round measured but did not build. CS-56's report compares about 3 ms against 46 ms of compile time; no Dyno run is behind those figures, so this item measures them in Dyno before citing them.
