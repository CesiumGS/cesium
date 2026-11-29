---
id: CS-1547
title: What does the Viewer show when an app passes no content profile?
kind: decision
state: done
created: 2026-11-29
project: CS-191
decider: owner
answer: A
answered_at: 2026-11-29T16:27:18.120Z
answered_via: question-tool
answered_by: owner
---

## Question

What does `@cesium/ui`'s Viewer show when an app passes no content profile?

Raised by CS-1517's content profiles design, relayed by orch-11 on 2026-11-29, and asked by the chief of staff with the question tool.

## Options and recommendation

- A. The offline profile: the ellipsoid, the shipped star and Moon maps, and no content requests.
- B. `Viewer.create` rejects, explaining how to pass a profile.
- C. The offline profile, plus a one-time warning.

Recommended: A.

## Answer

Recorded in the front matter. The owner chose "Offline profile (Recommended)".
