---
id: CS-1480
title: "An affected-tests gate: the tests changed files reach, for executors' commits and branches' cheap gates"
kind: work
state: done
created: 2026-11-27
project: CS-199
needs: [CS-1477]
claimed_by: orch-11-CS-1480
---

> **Committed by the owner (2026-11-28), through CS-1477:** "Yes, file it", with "include the mutation proof fix in that too".

## Done when

- **The gate:** a script, from the repository, runs the tests that the changed files reach (`vitest related` over the files changed against the base), plus the files the change touches directly. It falls back to the full suite when the change touches the test setup, the Vitest config or package manifests. It prints what it ran and why.
- **Used by:** executors before each commit, in place of the full `npm test`, and the orchestrator's cheap gates per branch. The merge batch keeps the full suite.
- **`AGENTS.md`'s testing cadence** is rewritten to the tiers in CS-1477, and the `dyno` skill's wording follows.
- **Mutation proofs where they pay** (the owner, 2026-11-28): the review practice and `AGENTS.md` say a fix shows a failing mutation for engine logic and correctness fixes. Wording, docs, comments, coverage-table rows and test-only renames don't need one.
- **A test of the gate:** a change to one module runs its related tests and not the whole suite. A change to `vitest.config` runs everything.
- **Trains** (CS-1549 A, which replaces CS-1504's train mode): a merge train runs the full suite without the data tests, plus `test:data` when frames, time or crs change (or a test/data file changes), and the Lab suites for rendering changes. The gate script selects tests for commits only.

## Note (2026-11-29, from train Y)

Train Y ran 534 files, more than the full suite's 477, for two reasons in the hand-run train script. The related step set `FRAMES_DATA=1`, which pulled in 56 data files, and the always-run set ran as a second step over files the related run had covered. So the train mode makes one `vitest related --run` over the union of the changed source plus the always-run files (a test file is related to itself, so the list deduplicates by construction), and never sets `FRAMES_DATA` for a related run. Data tests run only through `test:data`, when frames, time or crs change.
