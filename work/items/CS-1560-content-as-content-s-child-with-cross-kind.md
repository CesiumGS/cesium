---
id: CS-1560
title: Content as content's child, with cross-kind references through SourceHost.reference
kind: work
state: planned
created: 2026-11-29
project: CS-191
needs: [CS-1511, CS-1512, CS-1553]
---

> **Planned** from CS-572's scene-model design (`docs/design/scene-model.md`) , relayed by orch-11 on 2026-11-29.

## Done when

- Content contained by content, through `SourceHost.reference(ref, { part, load, bounds })`, for content that declares `references` (CS-1553 A).
- The host's reference policy in plain data (resolvers and origins), with no parent credentials passed to a child (CS-966).
- A child item ends with its parent item (CS-1049 rule 3, as amended by CS-1556), and `by-view` loading goes through the shared budget.
- Its annotations in CS-1512's format, and tests for the policy's refusals.
