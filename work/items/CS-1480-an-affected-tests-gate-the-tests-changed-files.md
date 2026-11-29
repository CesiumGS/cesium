---
id: CS-1480
title: "An affected-tests gate: the tests changed files reach, for executors' commits and branches' cheap gates"
kind: work
state: planned
needs: [CS-1477]
created: 2026-11-27
project: CS-199
---

> **Committed by the owner (2026-11-28), through CS-1477:** "Yes, file it", with "include the mutation proof fix in that too".

## Done when

- **The gate:** a script, from the repository, runs the tests that the changed files reach (`vitest related` over the files changed against the base), plus the files the change touches directly. It falls back to the full suite when the change touches the test setup, the Vitest config or package manifests. It prints what it ran and why.
- **Used by:** executors before each commit, in place of the full `npm test`, and the orchestrator's cheap gates per branch. The merge batch keeps the full suite.
- **`AGENTS.md`'s testing cadence** is rewritten to the tiers in CS-1477, and the `dyno` skill's wording follows.
- **Mutation proofs where they pay** (the owner, 2026-11-28): the review practice and `AGENTS.md` say a fix shows a failing mutation for engine logic and correctness fixes. Wording, docs, comments, coverage-table rows and test-only renames don't need one.
- **A test of the gate:** a change to one module runs its related tests and not the whole suite. A change to `vitest.config` runs everything.
- **Train mode** (CS-1504): the gate script also runs for a merge train. It runs the tests reached by the union of the train's changed files, the always-run set (the tests that scan the source), a maintained list of tests with non-import inputs (data files, JSON fixtures, handbook sources), an integration smoke test, `test:data` when frames, time or crs change, and Lab for rendering changes. It prints what it ran and why.
