---
id: CS-1483
title: Merge CS-1442, a pick on many primitives with large feature tables resolves, and every pick settles
kind: decision
state: done
created: 2026-11-27
project: CS-191
decider: owner
answer: "A. A. Merge it: It joins the next batch and merges with merge-item.sh once the batch's full suite passes; its Minors go to a follow-up."
answered_at: 2026-11-28T15:39:35.375Z
answered_via: main-session
answered_by: owner
---

## Question

Merge CS-1442 into main? A host's pick on a tileset of thousands of primitives, each declaring a feature table as large as the whole tileset, never settled and froze the page's main thread. The first pick computed stable IDs for every row of every primitive's table, which passed V8's limit on a Map's size inside the readback callback. Now each mesh records only the feature rows its vertices use, and IDs are stored for those alone. Every pick settles: one that can't be encoded or read reports in Engine.errors (kind "frame") and resolves to undefined, and picks on a removed view or a destroyed engine resolve to undefined at once.

Started and run under your pause exception ("let's fix that now (leave everything else paused)"). A synthetic regression test with 3000 primitives fails on the old code by an assertion on the keys computed. On the host's real tileset, read in place in Node on the fake GPU (nothing copied or committed), picks resolved at once to the right keys. No browser run: the change is CPU-side, with no shader or GPU pass changed. Its Opus review found picking correct, with no wrong-identity case, and one Important: the tests and handbook carried the host's property name and dataset figures; two rounds removed them, and a branch-wide search finds nothing from the host. The rounds also made every pick settle, with a test shown failing to a mutation for each fix. The last scoped check found no Important and three Minors, recorded for a follow-up (an idle pick's misleading second WebGPU error after a domain throw, the view's block not restored for one tick after one, and a leftover pick on a removed view). Two follow-ups are filed: CS-1472 (pick slots reused when draws unload) and CS-1475 (unregistering a name that many draws draw costs linear time). No public type changed (api/surface.txt unchanged). Checked by the orchestrator on the replay d266e5eb0f (changed lines identical to the branch's). Under your batch rule, the full suite runs once on the batch before any merge.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next batch and merges with merge-item.sh once the batch's full suite passes; its Minors go to a follow-up.
- B. B. Hold it: Nothing merges, and a host's pick on such a tileset still freezes the page.

Recommended: A. Merge it. It fixes a page freeze a host hit, its review's Importants are fixed and checked, and nothing public changed.

If unanswered by 2026-11-30T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.

## Note (2026-11-29)

Superseded: CS-1498 (the owner: hold all of CS-1442 until the picking restructure lands) replaces this merge answer.
