---
id: CS-1498
title: Does CS-1442's hang fix land before the picking restructure?
kind: decision
state: done
created: 2026-11-28
project: CS-191
decider: owner
answer: B
answered_at: 2026-11-29T03:59:58.258Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1442 fixes a host's hang: a pick on a tileset with large declared feature tables never settled. Round 2's settle-everything code broke two seams. Does a trimmed CS-1442 land before the restructure (CS-1497)?

Raised by orch-11's first-principles picking design (`picking-first-principles.md` in the chief of staff's notes, with the facts in its picking map), from the owner on CS-1442's third round: "seems like we're chasing a patch chain here, take a step back and think about all of this picking stuff from a first principles perspective." Asked by the chief of staff with the question tool on 2026-11-29.

## Options and recommendation

- A. Merge round 1's fix without round 2's seam-breaking lifecycle code: IDs only for the rows drawn, plus the settle-on-throw paths inside the renderer. Settling on view removal and engine destroy moves to the new service.
- B. Hold all of CS-1442 until the restructure lands.

Recommended by orch-11: A.

## Answer

Recorded in the front matter. The owner chose "Hold all of CS-1442".

That goes against the recommendation: CS-1442 waits for the restructure, and the host's hang stays until it lands. It supersedes CS-1483's merge answer.
