---
id: CS-1046
title: '"queries see the edit" is on the alpha.1 checklist, and its work isn''t planned'
kind: work
state: dropped
reason: "Dropped on the owner's word, triaging waiting proposals (\"drop all 23\"): largely settled elsewhere: CS-865 A fixed alpha.1's edit scope (types plus hide, replace and insert in CS-847, done), and CS-1503's committed picking design already gives view.pick an options argument (PickOptions). What remains is whether to commit CS-866 and CS-945, the Editing chain's own call."
created: 2026-11-22
project: CS-191
---

> **Proposal.** Source: the Fable seams review (`fable-review-seams.md`, finding 11), 2026-11-22. Severity: Important. Land before: beta.1. Decider: owner.

## Done when

- plan CS-866 and CS-945, or say plainly that alpha.1 has the types only. Add an options argument to `pick` now (a filter by item, by ID and by basis), since adding a parameter is cheap and a policy seam can grow from it.
- The finding's evidence in the review is rechecked first, since the code may have moved.
