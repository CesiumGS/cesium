---
id: CS-249
title: "Time follow-ups: the sun at 1.x's exact algorithms, a zone boundary table, clocks per view, data bands"
kind: work
state: planned
created: 2026-11-13
project: CS-189
---

**Proposal** (CS-686). Source: later, a copy of the follow-up list in `docs/design/time-and-its-controls.md`, made by the 2026-11-13 plan migration. Why now: Nothing committed needs it; no release on the ladder names it. Rough size: medium, a few related changes. Decider: the owner. Filed: 2026-11-13.

## Done when

The sun from Simon 1994 and IAU 2006 for L0 parity where DE440 isn't loaded; a place's legal time zone from a shipped boundary table; a clock (and sun direction) per view; availability bands on the time strip from the content itself. Also re-check the open automatic-exposure note (r41) and close or fix it.

Detail: `docs/design/time-and-its-controls.md`.

## Note (2026-12-04, rc.1)

Committed into CS-1764 for 2.0.0-rc.1 on the owner's word, triaging proposals left waiting: "let's add them to the rc.1 release, i want to see them in the roadmap, can reorder their releases as needed once i can read all of them". It stays there until the owner reads it and moves it, and it doesn't start before then.
