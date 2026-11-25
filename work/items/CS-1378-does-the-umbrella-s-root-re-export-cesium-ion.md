---
id: CS-1378
title: Does the umbrella's root re-export @cesium/ion, or only ./ion?
kind: decision
state: done
created: 2026-11-25
project: CS-437
decider: owner
answer: A
answered_at: 2026-11-25T16:57:51.839Z
answered_via: question-tool
answered_by: owner
---

## Question

Does the umbrella package's root re-export @cesium/ion's names, or only its `./ion` entry? The package map (CS-977's section) says the root re-exports adapters; CS-269's branch exports ion only through `./ion`. Raised by CS-269's executor, relayed by orch-11 on 2026-11-25 (public commitment).

## Options and recommendation

- A. Only `./ion`: a page that doesn't use ion imports nothing of it, and the package map's CS-977 section is amended to match.
- B. The root re-exports ion's names too, as the package map says today.
- C. Leave it to CS-102, the public API review.

Recommended: A.

## Answer

Recorded in the front matter (`answer:`, `answered_by`, `answered_at`). CS-102 keeps the right to revisit it in the API review.
