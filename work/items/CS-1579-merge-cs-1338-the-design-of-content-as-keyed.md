---
id: CS-1579
title: Merge CS-1338, the design of content as keyed components, with every answer at a declared accuracy that can be refined
kind: decision
state: done
created: 2026-11-29
project: CS-191
decider: owner
answer: "A. A. Merge it: The design and its handbook section land; the code waits for CS-1511, CS-1512, CS-1189 and CS-1513 as CS-1049's rows order it."
answered_at: 2026-11-29T17:49:12.384Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1338's design into main? docs/design/content-source-seam.md gains the seam's model, designed and not yet built: a feature is a key (its content's name and the source's own text for it), and its geometry in one or more representations, attribute columns, placement and host state attach to the key from any source, each with one declared owner; every answer comes at a declared accuracy and can be refined. The handbook's architecture tab describes it, and CS-102's item gains the design's two questions for the API review.

Partial by design: its last round wrote CS-1049's row 3 (annotations for its new inlets, CS-1338 B's apply rules for columns restored, strings charged in one byte unit with MAX_QUEUED_BYTES (512 MiB) as a named seam for CS-1512 to confirm, B-rep patches written through the engine's grant, CS-1363's decimal key rules cited) into the design only, since those inlets aren't in the code yet and the annotation format (CS-1512), CS-1189 and CS-1513 aren't built. Its report said done; the code and tests the row names (the sourceSeam cases its annotations drive, CS-1363's rules tested both ways) are left for the rows that build it. Its scoped check found no Important; Minors for a follow-up: the item's done-when still says 'a B-rep is a DrawSink geometry', to reword. The replay had one conflict in the architecture tab, both sides adding a section at the page's end, and kept both. Checked by the orchestrator on the replay (a squash onto main).

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: The design and its handbook section land; the code waits for CS-1511, CS-1512, CS-1189 and CS-1513 as CS-1049's rows order it.
- B. B. Hold it: Nothing merges; the rows that build it have no design on main to follow.

Recommended: A. Merge it. It's the design the next rows build on, and its check found no Important.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
