---
id: CS-1544
title: What makes ion one line away for the Viewer?
kind: decision
state: done
created: 2026-11-29
project: CS-191
decider: owner
answer: A
answered_at: 2026-11-29T16:26:59.493Z
answered_via: question-tool
answered_by: owner
---

## Question

With one ui Viewer and defaults from content profiles, what makes ion one line away?

Raised by CS-1517's content profiles design, relayed by orch-11 on 2026-11-29, and asked by the chief of staff with the question tool.

## Options and recommendation

- A. Nothing ion-specific in `@cesium/next/ui`: apps pass `content: ionProfile({ token })`, with `ionProfile` from `@cesium/next/ion`.
- B. A `createViewer` helper on the umbrella that uses `ionProfile()` when no profile is given.
- C. A delegating facade Viewer on the umbrella.

Recommended: A.

## Answer

Recorded in the front matter. The owner chose "Pass ionProfile (Recommended)".
