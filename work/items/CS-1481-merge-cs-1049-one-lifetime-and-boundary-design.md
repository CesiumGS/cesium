---
id: CS-1481
title: Merge CS-1049, one lifetime and boundary design, as proposed
kind: decision
state: done
created: 2026-11-27
project: CS-191
decider: owner
answer: "A. A. Merge it as proposed: It joins the next batch and merges with merge-item.sh; CS-848, CS-1338, CS-554, CS-432 and CS-368 can then be planned against it, and row 1 starts."
answered_at: 2026-11-28T15:50:33.660Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1049's note into main as proposed? docs/design/lifetime-and-boundary.md (linked from architecture.md, and the handbook's architecture tab) sets the engine's one lifetime and boundary design: containment, generational handles and counted use, with nine short rules and the evidence in appendices.

You chose 'Last text round, then merge' (2026-11-25): one round with exactly the fresh review's seven, then merge as proposed with no further review round; anything new becomes the rows' work. This is that merge. The note: ownership is containment only; every other relation inside the engine is a generational handle resolved at use; shared, counted use (render targets, custom shaders across worlds, interned strings, a decode cache) ends with its last user; a holder that means nothing without its target is ended by the target's container scanning its own children; inlet outcomes are annotations on the schema; one byte unit. It lists 26 View- or World-keyed tables to convert, with a closed list of node kinds and a check by key type covering webgl2/ and streaming/; the public view bit goes to CS-102. Your answers are recorded as given: CS-1405 (Q2, 'View stays') and CS-1406 (Q1, 'Yes, engine measures'). The rows (Appendix D) go to the chief of staff to file: the containment and handles item (row 1), CS-848's and CS-1338's next rounds, CS-1189, the annotations and byte unit item (row 5), the model sink, CS-978, CS-808's and CS-572's notes. History: four review rounds on the first draft, an unanchored read, your reframe on handles, a fresh review with seven Importants, and this last round. No engine code; changeset empty. Checked by the orchestrator on the replay 1a450429a3 (changed lines identical to the branch's). Under your batch rule, the full suite runs once on the batch before any merge.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it as proposed: It joins the next batch and merges with merge-item.sh; CS-848, CS-1338, CS-554, CS-432 and CS-368 can then be planned against it, and row 1 starts.
- B. B. Hold it: Nothing merges; the work that waits on it stays held.

Recommended: A. Merge it as proposed. It is the merge you asked for after the last round; the rows carry anything left.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
