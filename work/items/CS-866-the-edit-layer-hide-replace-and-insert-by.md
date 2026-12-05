---
id: CS-866
title: "The edit layer: hide, replace and insert by stable ID, re-applied on reload, seen by queries"
kind: work
state: dropped
reason: "Dropped on the owner's word, triaging waiting proposals (\"drop all 23\"): already done. CS-865 A put this in CS-847, and packages/core/src/source/editLayer.ts says it was built there (hide, replace, insert, overrides kept through reloads, seen by SourceContent.feature). The one gap it names, per-feature visibility inside batched draws, belongs to CS-554. Close it as done, and CS-868's need on it is then met."
created: 2026-11-21
project: CS-579
needs: [CS-847, CS-815]
---

Built in the seam's core per CS-865, with experimental public API. Picks and queries run over its result.

**Proposal** (CS-686). Source: CS-831's design (`docs/design/editing.md`, "Follow-up items"), filed by the chief of staff on 2026-11-21 when the owner merged it. Why now: it is the next piece of editing back through the seams once its needs land. Rough size: see the design note. Decider: the owner, when committing it. Filed: 2026-11-21.

## Done when

- As the design note's follow-up section and the sections it points to describe, with its tests and checks.
