---
id: CS-1500
title: How is a pick's ID drawn?
kind: decision
state: done
created: 2026-11-28
project: CS-191
decider: owner
answer: A
answered_at: 2026-11-29T04:00:17.416Z
answered_via: question-tool
answered_by: owner
---

## Question

Today an always-on, full-screen, multisampled 32-bit ID target is kept every tick, plus a separate 3×3 domain redraw for some picks. How is a pick's ID drawn?

Raised by orch-11's first-principles picking design (`picking-first-principles.md` in the chief of staff's notes, with the facts in its picking map), from the owner on CS-1442's third round: "seems like we're chasing a patch chain here, take a step back and think about all of this picking stuff from a first principles perspective." Asked by the chief of staff with the question tool on 2026-11-29.

## Options and recommendation

- A. A small window around each pick, redrawn on demand from the retained tick's draw list, with wide IDs, on both backends. Measured in Dyno first: a pick's latency and the per-tick cost against today's.
- B. Widen the always-on target to 64 bits.
- C. Keep the 32-bit target, with reused, generation-tagged slots.

Recommended by orch-11: A.

## Answer

Recorded in the front matter. The owner chose "Small window on demand (Recommended)".
