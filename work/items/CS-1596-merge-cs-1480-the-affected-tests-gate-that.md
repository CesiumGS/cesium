---
id: CS-1596
title: Merge CS-1480, the affected-tests gate that picks a commit's tests, with trains running the full suite
kind: decision
state: done
created: 2026-11-29
project: CS-199
decider: owner
answer: "A. A. Merge it: It joins the next merge train, and commits start using the gate."
answered_at: 2026-11-29T18:45:19.265Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1480 into main? `node scripts/affectedTests.mjs` picks the tests a commit needs: Vitest's related tests over the changed files, plus the tests a detector finds reading or starting those files, across the unit, unit-isolated and integration projects. A change to the test setup, the Vitest config's own import graph, the lockfile or the workspace runs the full suite. Any change under frames, time or crs, or to a test/data file, runs the whole test:data, and the gate never sets FRAMES_DATA itself. Trains run the full suite (your CS-1549 A). It changes AGENTS.md's testing bullets and the dyno skill's lock and test lines, so the skill no longer names cpu-heavy for tests, builds or installs.

Five rounds. Your step back (CS-1549 A) removed the train mode that kept tangling. Round 3's review found no Important; its Minors pass had one (per-file data selection ran every data test anyway), and your 'Whole test:data' answer settled it in round 5, whose check found no Important. Snyk's 7 Low ReDoS findings were fixed with a matcher that uses no regular expression. Tests are hermetic: fixtures, a fake related runner and a fixture git repository. Two Minors are left for a follow-up: a planOf test for a deleted or renamed data path, and a dated note in the item that still says frames, time or crs. It touches owner paths (AGENTS.md, .claude/skills), so it files a decision rather than merging on green.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next merge train, and commits start using the gate.
- B. B. Hold it: Nothing merges; commits keep running vitest related by hand.

Recommended: A. Merge it. Every Important is fixed and checked, the design follows your CS-1549 A, and the two Minors are small.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
