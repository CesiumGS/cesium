---
id: CS-1840
title: What happens to CS-98, CS-464, CS-97, CS-449 and CS-96?
kind: decision
state: done
created: 2026-12-04
project: CS-1648
decider: owner
answer: "A: retire it (Recommended). CS-97 merges into CS-1437; CS-98 and CS-464 close as overtaken by the session; CS-449 is dropped; CS-96 stays as the baseline profile."
answered_at: 2026-12-05T07:46:36Z
answered_via: question-tool
answered_by: owner
---

> **Source:** CS-1649's design, `docs/design/tile-pipeline-in-cesium-runtime.md`, section 10.7.

## Question

CS-98 and milestone CS-464 plan to move TypeScript selection off the main thread, over a transferable tile table (CS-97), after cutting its cost (CS-449) and a fresh profile (CS-96). Under CS-1833's A, selection leaves the engine's thread by moving into the runtime. What happens to them?

## Options

- **A.** CS-97 merges into CS-1437 (the tile table is the runtime's); CS-98 and CS-464 close as overtaken by the session; CS-449 is dropped, since it cuts code that gives way; CS-96 stays as the baseline profile, using CS-1841's phase metrics (the note's recommendation, under CS-1833's A).
- **B.** Keep CS-98 and CS-464 as the fallback, in case CS-1833's gate sends selection back to the engine's thread (its option C).
- **C.** Keep all of them as they are.

Recommended: A, if CS-1833 is answered A; B otherwise.

## Answer (the owner, 2026-12-05)

"A: retire it (Recommended)":

- CS-97 merges into CS-1437. CS-97 is dropped with that reason.
- CS-98 and milestone CS-464 close as overtaken by the session (CS-1843). Both are dropped.
- CS-449 is dropped.
- CS-96 stays as the baseline profile, and needs CS-1841 for its metrics.
