---
id: CS-1900
title: "CS-1326: an advisory check for cesium-runtime's crates in CI"
kind: decision
state: done
created: 2026-12-05
project: CS-190
decider: owner
answer: "A: cargo deny, pinned (Recommended)"
answered_at: 2026-12-08T00:21:29Z
answered_via: question-tool
answered_by: owner
---

## Question

Should cesium-runtime's CI check its crates against RustSec advisories? Today nothing does: the crate review was by hand, tests/supply.rs holds the reviewed set, and Dependabot covers only actions and npm.

Branch hitld/CS-1326-text-shaping-jobs (9564c04e9a), green in merge train SSSSS (full suite) on 2026-12-05 after an Opus review, an Opus re-review and two fix rounds: the glyph table's memory is capped (curves 2^22, labels 2^16, glyphs 2^20, packets 256 MiB; peaks about 290 and 105 MiB), its CPU time is bounded only by glyph count times read-fonts' 10^6 charstring operations with the 30 s worker watchdog as backstop (a follow-up builds the table for requested glyphs only), non-finite glyphs are undrawable, a trapped instance reloads, and tests/supply.rs holds the reviewed crate set by name and version.

Rule basis: security. Reversibility: two-way.

## Options and recommendation

- A. A. cargo deny, pinned: Checks advisories, licenses, bans and sources; a new tool, a deny.toml, and a RustSec fetch per run.
- B. B. cargo audit, pinned: Advisories only.
- C. C. Neither: The review stays by hand; later advisories go unseen.

Recommended: A. cargo deny, pinned. One tool covers advisories and the license and source rules the review checks by hand.

If unanswered by 2026-12-08T12:00:00Z: C. Neither.

## Answer

The owner, 2026-12-07: "A: cargo deny, pinned (Recommended)".
