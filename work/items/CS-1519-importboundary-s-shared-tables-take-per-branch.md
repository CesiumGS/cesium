---
id: CS-1519
title: importBoundary's shared tables take per-branch fragments too
kind: work
state: planned
created: 2026-11-28
project: CS-199
needs: [CS-1496]
---

> **Planned** from CS-1496's report (registry rows from per-branch fragments), relayed by orch-11 on 2026-11-29.

`test/importBoundary.test.ts` keeps shared tables (`REEXPORTS`, `INTERNAL_NAMES`, `TIER_EXCEPTIONS`, `SEAM_EDGES`) in one file of about 1,300 lines, which nine commits have touched since 2026-11-15. Every branch that adds an export or a seam edge edits it, so sibling branches conflict there as they did in the registries CS-1496 fixed.

## Done when

- Those tables read their rows from fragment files, as CS-1496's registries do, assembled when the test runs. A branch adds its own fragment.
- A missing row still fails, and a row for something that doesn't exist still fails.
- Rows move in one mechanical commit, with the same results before and after.
- Fragment and move IDs name their item (for example `P-CS-<n>`), so two branches never pick the same ID (CS-1496's call).
