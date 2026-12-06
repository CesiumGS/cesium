---
id: CS-1982
title: hitld's local rc.1 patch is a pnpm patchedDependencies entry, applied on every install on every machine
kind: work
state: done
created: 2026-12-05
project: CS-18
claimed_by: orch-11-CS-1982
---

> **Source:** the owner, 2026-12-05, through the question tool: "pnpm patch, checked in", while getting ready to move to the Windows laptop. The local patch to hitld v0.1.0-rc.1 (approved 2026-11-24 to 2026-11-28; diffs posted upstream on hitld issues 603, 342, 656, 657, 688 and 694) has lived only on the Mac, reapplied by a script after each install.

## Done when

- The patch is `patches/` plus a `pnpm.patchedDependencies` entry for human-in-the-lead, so `pnpm install --frozen-lockfile` applies it on any machine, Windows included.
- Its content is exactly the Mac's patch: `store.mjs`, `tree.mjs`, `ids.mjs`, `locks.mjs` (with `locks.test.mjs`), `classification.mjs` and `graph.mjs`. `hitld work claims` and `hitld work check` give the same output as with the Mac's patch.
- A fresh clone's install, build and tests pass. A change to package.json runs the full suite in its train.
- The patch says, in a comment or README line, to drop it when a hitld release carries the upstream fixes.
