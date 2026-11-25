---
id: CS-1406
title: Are retained bytes charged from the engine's measurement or the source's settle?
kind: decision
state: done
created: 2026-11-25
project: CS-191
decider: owner
answer: A
answered_at: 2026-11-25T21:24:35.090Z
answered_via: main-session
answered_by: owner
---

## Question

When a source hands the engine data, how is the memory it retains charged against the shared budget? Today the source declares it with `settle()`, and the engine trusts the number. Raised by CS-1049 (one lifetime and boundary design). It blocks the byte-budget rows (rows 3 and 5).

## Options and recommendation

- A. The engine charges what it holds as it measures it: bytes copied in at put, and measured GPU bytes for uploads, as CS-556 does. `settle` is kept only for memory the source holds itself, capped at its `want`.
- B. Measured where the engine holds the bytes, and `settle` uncapped for the source's own memory, trusting the source (per CS-1187 A).
- C. `settle` stays the charge for everything.

Recommended: A.

## Answer

Recorded in the front matter (`answer:`, `answered_by`, `answered_at`). The owner asked which gives the most flexibility to innovate under the hood. The chief of staff's answer: measurement. With the engine's own meter as the charge, the engine can change how it stores data (compression, GPU-only residency, one decoded copy shared across worlds, packing, eviction) without breaking a contract with sources. Shared data can only be charged once by the engine's meter. The owner then answered "Yes, engine measures".
