---
id: CS-1894
title: "Merge CS-304: BrepSource.fromUsd and the healing seam, as experimental public API"
kind: decision
state: done
created: 2026-12-05
project: CS-193
decider: owner
answer: "A: experimental names (Recommended): the 13 names ship tagged @experimental"
answered_at: 2026-12-05T16:54:40Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-304, and with what public API? It adds BrepSource.fromUsd (reading b-rep solids from composed USD prims), toleranceHealer and the healing seam's types to @cesium/core/brep, all tagged @experimental (13 names in api/surface.txt).

Branch hitld/CS-304-brep-from-usd (934acc10b8), green in merge train NNNNN (full suite) on 2026-12-05. An Opus review found three Important issues on untrusted input (UV trim curves not scaled by the stage's units, Infinity after scaling, healing outside the read's budget); all were fixed and the reviewer's hostile probes now behave, and each fix's mutation fails its test. The USD subset reader itself stays a spike until CS-559. Note for you, not a question: CS-1736's answer (the direct split as the client's path) may also mean fromUsd should use the direct split, which today lives only in spikes/brep-storage/decompose.ts; the proposed BENTLEY_brep item could move it into @cesium/core for both readers.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Merge with experimental names: The 13 names ship tagged @experimental; examples can try the path now.
- B. B. Rename BrepSource first: A round renames the working name before anything depends on it, then merges.
- C. C. Merge as internal: A round keeps the names internal until CS-559 promotes the USD reader; examples can't use them until then.

Recommended: A. Merge with experimental names. The tag says they may change, and an example can try the path now.

If unanswered by 2026-12-08T12:00:00Z: C. Merge as internal.

## Answer

The owner chose A through the question tool on 2026-12-05.
