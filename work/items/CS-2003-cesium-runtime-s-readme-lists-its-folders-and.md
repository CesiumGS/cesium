---
id: CS-2003
title: cesium-runtime's README lists its folders and crate dependencies one line per crate, not as a padded table, and the handbook's architecture tab reads its source list from per-crate lines, so branches that add a crate stop conflicting
kind: work
state: proposed
created: 2026-12-05
project: CS-1648
---

> **Proposed.** Source: orch-11's merges, 2026-12-05. Why now: every runtime branch that day (CS-1804, CS-1907, CS-1928, CS-1437, CS-1798) conflicted in `cesium-runtime/README.md`'s table, because prettier re-pads the whole table when a wider row arrives; the handbook architecture tab's `Written from=` source list conflicts the same way. Unblocks: runtime branches that merge without hand-resolving these two files. Decider: owner. Filed 2026-12-05.

## Done when

- `cesium-runtime/README.md` lists its folders and each crate's dependencies one line per crate, with no table, so adding a crate adds one line and touches no other.
- The handbook's architecture tab (`handbook/src/tabs/architecture.tsx`) keeps its source list one entry per line, so a new crate adds a line.
- A list is enough: no fragments folder like CS-1496's registries.
