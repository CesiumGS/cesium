---
id: CS-868
title: "Edit sessions: change sets, undo and redo, replay, the per-property merge and rebasing on a feed"
kind: work
state: planned
created: 2026-11-21
project: CS-579
needs: [CS-847]
---

Undo commits an inverse; a source's history is never rewritten.

**Proposal** (CS-686). Source: CS-831's design (`docs/design/editing.md`, "Follow-up items"), filed by the chief of staff on 2026-11-21 when the owner merged it. Why now: it is the next piece of editing back through the seams once its needs land. Rough size: see the design note. Decider: the owner, when committing it. Filed: 2026-11-21.

## Done when

- As the design note's follow-up section and the sections it points to describe, with its tests and checks.

## A host application's need

On 2026-11-24 a host application said it will write to 2.0 sources that can write, such as OGC API Features and Esri feature services, through the same writer shape it uses for its own models. So it depends on CS-831's edit layer (CS-868) and the writers (CS-870, CS-877, CS-878).

## Note (2026-12-05)

Needs CS-847 in place of CS-866: the edit layer CS-866 described was built in CS-847 (CS-865 A), and CS-866 is dropped as done.

## Note (2026-12-05, committed)

Committed into CS-1816 (editing, in the rc.1 roadmap) on the owner's word ("Later editing milestone"). Held until the owner reads and orders it; it doesn't start before then.
