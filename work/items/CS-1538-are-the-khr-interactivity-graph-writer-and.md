---
id: CS-1538
title: Are the KHR_interactivity graph writer and reader (CS-59, CS-60) dropped now that Cesium IR isn't public?
kind: decision
state: done
created: 2026-11-29
project: CS-10
decider: owner
answer: B
answered_at: 2026-11-29T16:26:26.689Z
answered_via: question-tool
answered_by: owner
---

## Question

The KHR_interactivity graph writer and reader (CS-59, CS-60) were Cesium IR's bridge to glTF behavior graphs. With no public IR, are they dropped?

Raised by CS-1459's restructure design (`report-CS-1459.md`), relayed by orch-11 on 2026-11-29, and asked by the chief of staff with the question tool.

## Options and recommendation

- A. Drop both.
- B. Drop the writer, and plan a KHR_interactivity reader as a cesium-runtime front end.

Recommended: A.

## Answer

Recorded in the front matter. The owner chose "Keep a reader later".

That goes against the recommendation: CS-1459 replans CS-59 and CS-60 as a reader front end in cesium-runtime, and drops the writer.
