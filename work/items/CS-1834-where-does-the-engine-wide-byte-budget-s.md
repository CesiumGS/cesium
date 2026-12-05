---
id: CS-1834
title: Where does the engine-wide byte budget's arbitration live?
kind: decision
state: done
created: 2026-12-04
project: CS-1648
decider: owner
answer: "A: engine's arbiter (Recommended)."
answered_at: 2026-12-05T07:46:36Z
answered_via: question-tool
answered_by: owner
---

> **Source:** CS-1649's design, `docs/design/tile-pipeline-in-cesium-runtime.md`, section 10.2 (and section 4.4).

## Question

Where does arbitration of the engine-wide byte budget live, once tile selection runs in cesium-runtime's session?

## Options

- **A. The engine's `BudgetArbiter` stays the one ledger; the session is one client** (the note's recommendation). The session asks for its contents' wants in aggregate, by class, receives one grant, and orders tiles inside it across contents, views, worlds and origins. Sources outside the session ask the engine's budget as today.
- **B. Arbitration moves into the runtime,** and every source, glTF files and a host's own included, asks the runtime's arbiter through the session.
- **C. Two budgets:** the host sets one for the session and one for everything else.

Recommended: A. The budget is the seam's contract with every source, not only tree sources; the session is where tile-level benefit and cost are known. Against B: sources with no tree would cross into the runtime to ask for bytes. Against C: CS-321's answer is one host-owned budget.

## Answer (the owner, 2026-12-05)

"A: engine's arbiter (Recommended)".
