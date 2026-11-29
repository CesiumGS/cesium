---
id: CS-1559
title: Groups, applied to records at write time
kind: work
state: planned
created: 2026-11-29
project: CS-191
needs: [CS-1511, CS-1552, CS-1557]
---

> **Planned** from CS-572's scene-model design (`docs/design/scene-model.md`) , relayed by orch-11 on 2026-11-29.

## Done when

- Groups as an authoring tree applied to flat records at write time (CS-1552 A): a group is a slot named by a handle, its place is a transform, its show prunes, and its views and look compose into its items' records when changed.
- Parents are handles with a cycle check, an item whose group ends resolves to the world's root, and nothing walks the tree per tick.
- Tests, and a Dyno measurement of a group change over many draws.
