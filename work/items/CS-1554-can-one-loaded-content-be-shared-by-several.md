---
id: CS-1554
title: Can one loaded content be shared by several worlds?
kind: decision
state: done
created: 2026-11-29
project: CS-437
decider: owner
answer: A
answered_at: 2026-11-29T16:47:33.908Z
answered_via: question-tool
answered_by: owner
---

## Question

Can one loaded content be shared by several worlds?

Raised by CS-572's scene-model design (`docs/design/scene-model.md`, "Questions for the owner", on its branch), relayed by orch-11 on 2026-11-29, and asked by the chief of staff with the question tool.

## Options and recommendation

- A. Content belongs to one world, as today. A second world opens the same named content again, with the same feature IDs, and a decode cache (a counted, charged pool in the source runtime) saves the second fetch and decode. Edits don't cross worlds.
- B. Content lives in the source runtime, and items in any world refer to it, with one selection, cache and edit layer; this changes CS-1049's rule 1.

Recommended: A.

## Answer

Recorded in the front matter. The owner chose "One world each, shared cache (Recommended)".
