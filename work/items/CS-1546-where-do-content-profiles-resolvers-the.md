---
id: CS-1546
title: Where do content profiles, resolvers, the conformance kit and the local-disk providers live?
kind: decision
state: done
created: 2026-11-29
project: CS-191
decider: owner
answer: A
answered_at: 2026-11-29T16:27:13.176Z
answered_via: question-tool
answered_by: owner
---

## Question

Where do the new names live?

Raised by CS-1517's content profiles design, relayed by orch-11 on 2026-11-29, and asked by the chief of staff with the question tool.

## Options and recommendation

- A. `ContentProfile`, `defineResolver`, `checkResolver` and `localFolder` in `@cesium/core`'s root, experimental; the file-system reader in a new `@cesium/core/node` entry; `offlineProfile` in `@cesium/ui`; `ionProfile` in `@cesium/ion`.
- B. As A, with the conformance kit in its own `@cesium/core/testing` entry.
- C. Working names in `./internal`, with the public names left to CS-102.

Recommended: A.

## Answer

Recorded in the front matter. The owner chose "Core root, experimental (Recommended)".
