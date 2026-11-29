---
id: CS-1551
title: Merge CS-572's design, the full version of scene items, as partial
kind: decision
state: done
created: 2026-11-29
project: CS-437
decider: owner
answer: "A. A. Merge it as partial: The design and its handbook text land; the code waits for the two follow-ups, which need CS-1511 and CS-1512."
answered_at: 2026-11-29T16:50:35.691Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-572's design into main as partial? docs/design/scene-model.md and scene-items.md set the full version of scene items on CS-1049's lifetime design (row 9): an item's parent as a handle with a cycle check and a re-parent operation, a transform's removal stopping at every item or group in its subtree, content as content's child through cross-kind references, and a decode cache as a pool with its charge and annotation. The handbook's scene tab describes it, marking what depends on your open questions.

Run past your pause at your word ('Yes, all six'). Partial by design: no code, because row 9 needs CS-1049's row 1 (CS-1511) and row 5 (CS-1512), which aren't built; the code goes to two follow-ups the main session files (the parent handle with one item class; the decode cache as a pool), and content as content's child is already its own follow-up row in the note. Its scoped check found the three earlier Importants closed in design and two new ones in text, both fixed in a text round: the report now says partial and the note names the follow-ups; and the removeTransform rule now stops at every item or group anywhere in the subtree (an item two plain transforms deep survives), which the building item tests with a grandchild. Its five questions (groups; cross-kind references; one content across worlds; saving a scene; two one-line wording changes to CS-1049's rules) still wait on you. CS-1049's row 9 and Appendix B need a note naming the filed follow-ups. Checked by the orchestrator on the replay (a squash onto main).

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it as partial: The design and its handbook text land; the code waits for the two follow-ups, which need CS-1511 and CS-1512.
- B. B. Hold it: Nothing merges until the questions are answered.

Recommended: A. Merge it as partial. Its design is checked and its text fixes are in; the open questions are marked where they apply.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
