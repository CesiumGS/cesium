---
id: CS-1839
title: In what order does selection move, and when does the TypeScript path give way?
kind: decision
state: done
created: 2026-12-04
project: CS-1648
decider: owner
answer: "A: Stepwise first (Recommended)."
answered_at: 2026-12-05T07:46:36Z
answered_via: question-tool
answered_by: owner
---

> **Source:** CS-1649's design, `docs/design/tile-pipeline-in-cesium-runtime.md`, section 10.6 (and section 11).

## Question

In what order does tile selection move into cesium-runtime's session, and when does each policy's TypeScript path give way?

## Options

- **A. `Stepwise` first, then `Budgeted` as built, then `Budgeted`'s designed parts in the runtime only** (the note's recommendation). `Stepwise` is checked tile for tile against today's TypeScript `Stepwise` and at L1 against 1.x, which tests the table, visibility and screen-space error first. `Budgeted` as built is checked at L1′ and on the suite's tile scenes against today's TypeScript `Budgeted`. Each policy's TypeScript code gives way once its runs show no regression beyond Dyno's noise band, with run IDs. What `Budgeted` designs and hasn't built is built in the runtime only.
- **B. `Budgeted` first,** since it is the default; `Stepwise` after.
- **C. Both at once,** behind an engine option, with the TypeScript path kept until both pass.

Recommended: A. It finds errors in the shared parts against the strictest oracle, and builds nothing twice.

## Answer (the owner, 2026-12-05)

"A: Stepwise first (Recommended)".
