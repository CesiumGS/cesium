---
id: CS-1536
title: Does CS-1170 (the MapLibre expressions front end) stay in alpha.1 now that it needs cesium-runtime's private tree?
kind: decision
state: done
created: 2026-11-29
project: CS-10
decider: owner
answer: B
answered_at: 2026-11-29T16:26:13.394Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1170 (the MapLibre expressions front end) is in alpha.1's chain, and under CS-1458 it needs cesium-runtime's private tree first. Does it leave alpha.1?

Raised by CS-1459's restructure design (`report-CS-1459.md`), relayed by orch-11 on 2026-11-29, and asked by the chief of staff with the question tool.

## Options and recommendation

- A. CS-1170 leaves alpha.1, so alpha.1 doesn't wait on the tree.
- B. CS-1170 stays in alpha.1, and alpha.1 waits for the tree and the front end.

Recommended: A.

## Answer

Recorded in the front matter. The owner chose "Stay, alpha.1 waits".

That goes against the recommendation: alpha.1 now waits on cesium-runtime's tree and the MapLibre front end.
