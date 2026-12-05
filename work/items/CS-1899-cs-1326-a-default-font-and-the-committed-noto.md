---
id: CS-1899
title: "CS-1326: a default font, and the committed Noto Sans subset"
kind: decision
state: planned
created: 2026-12-05
project: CS-190
decider: owner
---

## Question

Does a default font ship, and may the committed, cut-down Noto Sans subset (about 29 KB, SIL Open Font License, its source commit unrecorded) stay in the repository as an exception to the rule against committing downloaded data?

Branch hitld/CS-1326-text-shaping-jobs (9564c04e9a), green in merge train SSSSS (full suite) on 2026-12-05 after an Opus review, an Opus re-review and two fix rounds: the glyph table's memory is capped (curves 2^22, labels 2^16, glyphs 2^20, packets 256 MiB; peaks about 290 and 105 MiB), its CPU time is bounded only by glyph count times read-fonts' 10^6 charstring operations with the 30 s worker watchdog as backstop (a follow-up builds the table for requested glyphs only), non-finite glyphs are undrawable, a trapped instance reloads, and tests/supply.rs holds the reviewed crate set by name and version.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. No default font; the subset stays as a test fixture: A viewer must pass a font before any label shows; the subset is remade from a pinned source with its license fields kept.
- B. B. Ship the subset as the default: About 29 KB, Latin only, a public commitment; remade from a pinned source first.
- C. C. Remove the binary; make it in the setup store: A download in setup; the Rust tests (which include the font at compile time) and 2.0's tests then need the store, so a fresh clone no longer tests with one command.

Recommended: A. No default font; the subset stays as a test fixture. Fonts are the host's choice; the fixture keeps one-command tests.

If unanswered by 2026-12-08T12:00:00Z: A. No default font; the subset stays as a test fixture.

## Answer

Recorded in the front matter once answered.
