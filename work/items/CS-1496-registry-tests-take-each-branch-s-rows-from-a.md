---
id: CS-1496
title: Registry tests take each branch's rows from a file of its own, so sibling merges stop breaking threadProtocol, handbookData, layerKnowledge and apiMoves
kind: work
state: done
created: 2026-11-28
project: CS-199
claimed_by: orch-11-CS-1496
---

> **Committed by the owner (2026-11-29):** "Yes, queue work only", to the chief of staff's merge-queue drain plan, which names this item as its structural fix.

Several tests check a registry against the source: every thread kind has a row in `threadProtocol`, every public type in `handbookData`, every folder in a layer in `layerKnowledge`, and every example's path import in `apiMoves`. Each registry is one shared table. So a branch that adds a type goes red as soon as a sibling's new row lands on main, or the other way round, and needs a gate round that changes nothing real. CS-556's and CS-507's red batches on 2026-11-28 were both this. CS-1411 solved the same problem for the handbook with fragments.

## Done when

- Each registry reads its rows from fragment files, one per item or one per module (for example `test/registry/<registry>/<name>.ts`), assembled when the test runs. A branch adds its own fragment and never edits a shared table.
- The tests' strength is unchanged: a missing row still fails, and a row for something that doesn't exist still fails.
- The existing rows move into fragments in one mechanical commit, with the same results before and after.
- `AGENTS.md` or the relevant skill says where a new type's rows go.
- **A test:** two branches that each add a type and its fragment merge in either order with no conflict, and both stay green.
