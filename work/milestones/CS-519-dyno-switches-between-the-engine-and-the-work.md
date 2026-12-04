---
id: CS-519
title: Dyno switches between the engine and the work
kind: milestone
state: planned
created: 2026-11-15
project: CS-389
outcome: Dyno's rail switches between two spaces, the engine and the work, each with its own pages, so the agent system's pages can grow without crowding the engine's.
done_when:
  - "c1: A switch at the top of Dyno's rail chooses the engine or the work, each with its own pages, groups, counts and landing page."
  - "c2: The work space shows the agent system's pages: the merge queue, quotas, the controllers' latest steps, and tokens spent per item and milestone."
  - "c3: The handbook is Dyno's Docs page with an export on demand, and a branch updates it in its own fragment, without editing a file another branch edits."
constraints: [CS-518 c1, CS-517 c2, CS-1145 c3, CS-1411 c3, CS-1774 c3]
check: "demo Dyno's rail switching between the engine and the work, each landing on its own page, with the Docs page in the rail"
---

## Why

Dyno answers questions about two systems, the engine and the work. Today the work is one page, in a rail group of its own. When human-in-the-lead's records arrive (CS-516, rc.1), the agent system gets pages of its own (CS-517), and a rail shared by both systems would crowd; a switch between two spaces keeps each one's pages together (CS-518). Planned on the owner's answer of 2026-11-15.

## Done when

Drafted on 2026-12-04 for the owner's review, while the owner shaped alpha.1's milestones in session. The clauses, the check and each constraint's clause are in the front matter.

On 2026-11-24, CS-1145 joined. It was planned outside every release, and the owner asked that no planned work sit outside the release chain.

## Note (2026-11-25, CS-1411)

CS-1411 (handbook updates that don't conflict) joined, through the owner's "Yes, merges first": handbook conflicts are the commonest reason a branch needs another round before it can merge.
