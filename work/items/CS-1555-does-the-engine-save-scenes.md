---
id: CS-1555
title: Does the engine save scenes?
kind: decision
state: done
created: 2026-11-29
project: CS-437
decider: owner
answer: A
answered_at: 2026-11-29T16:47:41.731Z
answered_via: question-tool
answered_by: owner
---

## Question

Does the engine save scenes? A scene document is a format others will write, so it is a one-way door.

Raised by CS-572's scene-model design (`docs/design/scene-model.md`, "Questions for the owner", on its branch), relayed by orch-11 on 2026-11-29, and asked by the chief of staff with the question tool.

## Options and recommendation

- A. Not for now: the host owns its scene document, and the model maps onto USD closely enough to save as a USD layer later. Decide again after CS-559 has a USD source to read it back.
- B. A JSON scene document with a 0.x version.
- C. USD as the engine's scene format, with a writer, from the start.

Recommended: A.

## Answer

Recorded in the front matter. The owner chose "Not yet; host owns it (Recommended)".
