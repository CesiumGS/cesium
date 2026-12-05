---
id: CS-1811
title: "Merge CS-1512: outcomes as annotations on the schema, one byte unit, and the capability walk (trust-boundary.md changes)"
kind: decision
state: done
created: 2026-12-04
project: CS-191
decider: owner
answer: "A: Merge it (Recommended): it merges with the budgets above; over-budget input is refused at the boundary. Asked first, the owner wanted the item's purpose explained, then chose A."
answered_at: 2026-12-05T03:36:02Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1512 into main? Every inlet that takes untrusted input from a content source or render feature now charges bytes at copy-in, before any work, and refuses over-budget input; strings, keys, row names and samples count in bytes; the queue's byte budget is checked against the push budget at load; and a capability walk fails on any reachable function the boundary doesn't cover (with a named PENDING list assigned to CS-1189 and CS-1513). CS-848's row 5 is built (FEATURE_INLETS replaces its stand-in seam). It comes to you because docs/design/trust-boundary.md changes: a new 'Outcomes as annotations' section and a generated inlet table.

An Opus review found no Important, then a scoped re-check of the Minors pass found none either. Budgets chosen by the executor, for your merge: keys and row names 32 768 code units (one bound for put, want, remove, release, settle and change-set ops); a want 72 KiB; capabilities and resolved results 1 MiB; a sample push and the buffered samples 16 MiB (replacing a 100 000-sample count); the queue 256 MiB (equal to the push budget, the smallest the load check allows); a pass the stage limit plus 64 KiB; setUniform 4 224 bytes and typed arrays of four kinds only. None was judged unsafe or to break a use the examples or tests show. A put's retained bytes aren't charged yet: CS-1784 (proposed) carries that. Train NNNN passed the type check and the full suite. Nothing widens trust or privilege; the boundary is tightened.

Rule basis: security. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It merges with the budgets above; over-budget input is refused at the boundary.
- B. B. Merge with different budgets: A round changes the budgets you name, then it merges on green.
- C. C. Hold it: Inlets keep counting samples, not bytes, and the capability walk doesn't run.

Recommended: A. Merge it. It closes CS-1049's row 5 with reviewed, tested byte bounds that tighten the boundary; the budgets are conservative and reversible.

If unanswered by 2026-12-07T12:00:00Z: C. Hold it.

## Answer

A, in the front matter.
