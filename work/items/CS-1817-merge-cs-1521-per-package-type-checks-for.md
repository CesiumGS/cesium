---
id: CS-1817
title: "Merge CS-1521: per-package type checks for executors, whole-repository checks behind a gate in trains (AGENTS.md's Testing cadence changes)"
kind: decision
state: done
created: 2026-12-04
project: CS-199
decider: owner
answer: "A: Merge it (Recommended): it merges; briefs name scripts/typecheck.mjs, trains gate the whole-repository checks, and the tooling lane starts again."
answered_at: 2026-12-05T04:38:38Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1521 into main? Executors type-check per package (scripts/typecheck.mjs: the packages a change touches and their dependents, about 0.4 to 0.8 GB each instead of 2.2 to 2.7 GB for the whole repository), and merge trains run the whole-repository tsc --noEmit -p . and tsc --build through scripts/wholeRepoGate.mjs, which takes turns so two never run at once. It comes to you because AGENTS.md changes: two Testing cadence bullets now say this.

You asked for it ('Do CS-1521 now', 2026-12-05) after the load reached 272. A Sonnet review found no Important; its Minors are folded, and an all-package run of the script found the umbrella cesium package missing ESNext.Disposable when checked as source, fixed by taking each source dependency's lib (all eight packages now check clean). Train OOOO passed the type check and the full suite (549 files). It touches no package code; the changeset is empty. Until it merges, every other tooling item waits behind it (your order).

Rule basis: rule-change. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It merges; executor briefs name node scripts/typecheck.mjs, and trains run whole-repository checks through the gate. Tooling items start again.
- B. B. Hold it: Executors keep the per-package rule by brief only, and tooling items keep waiting.

Recommended: A. Merge it. It is the load fix you asked for, reviewed and green, and the AGENTS.md text only states the new practice.

If unanswered by 2026-12-07T12:00:00Z: B. Hold it.

## Answer

A, in the front matter.
