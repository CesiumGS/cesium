---
id: CS-1552
title: Do scene items have groups?
kind: decision
state: done
created: 2026-11-29
project: CS-437
decider: owner
answer: A
answered_at: 2026-11-29T16:47:18.229Z
answered_via: question-tool
answered_by: owner
---

## Question

Do scene items have groups? On 2026-11-08 the owner put all hierarchy in the reference-frame tree.

Raised by CS-572's scene-model design (`docs/design/scene-model.md`, "Questions for the owner", on its branch), relayed by orch-11 on 2026-11-29, and asked by the chief of staff with the question tool.

## Options and recommendation

- A. Groups as an authoring tree, applied to flat records at write time: a group is a slot named by a handle, its place is a transform, its show prunes, and its views and look compose into its items' records when changed. Parents are handles with a cycle check, the renderer stays flat, and nothing walks a tree per tick.
- B. No groups: hosts keep their own hierarchy and set each item themselves.
- C. A scene graph walked per tick.

Recommended: A.

## Answer

Recorded in the front matter. The owner chose "Groups at write time (Recommended)".
