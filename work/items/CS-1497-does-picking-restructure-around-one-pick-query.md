---
id: CS-1497
title: Does picking restructure around one pick query service, one ID space and an encode-only renderer seam?
kind: decision
state: done
created: 2026-11-28
project: CS-191
decider: owner
answer: A
answered_at: 2026-11-29T03:59:47.637Z
answered_via: question-tool
answered_by: owner
---

## Question

Picking has no owner. A pick's life is spread over the View, the Engine, the render tick, the renderer and two separate ID lookups. Seven places settle a pick to "nothing", readback buffers have two pools and four release paths, and no module owns the ID space. So every lifecycle fix reaches across a seam. Which way should picking go?

Raised by orch-11's first-principles picking design (`picking-first-principles.md` in the chief of staff's notes, with the facts in its picking map), from the owner on CS-1442's third round: "seems like we're chasing a patch chain here, take a step back and think about all of this picking stuff from a first principles perspective." Asked by the chief of staff with the question tool on 2026-11-29.

## Options and recommendation

- A. Restructure: one pick query service owns each pick's lifecycle (queued, bound, encoded, resolved, failed or canceled). A draw-slot allocator owns one ID space, with reuse and generations. The renderer only encodes and reads back, behind one seam call. Design note first, then a plan in steps. CS-1064, CS-1469's pick part, CS-1472, CS-1475, CS-40, CS-669, CS-961 and CS-1442's Minors fold in.
- B. Keep the architecture, and add only the pending-operations registry (CS-1469) and a slot allocator.
- C. Keep patching.

Recommended by orch-11: A.

## Answer

Recorded in the front matter. The owner chose "Restructure (Recommended)".
