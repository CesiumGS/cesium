---
id: CS-1790
title: "Which imagery and terrain services does cesium-runtime read and decode, and what happens to CS-279?"
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "C: staged move (Recommended)"
answered_at: 2026-12-05T02:49:41Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1755's question 12.4 (`docs/design/outside-sources-in-cesium-runtime.md`, section 8).

## Options

Under every option: imagery stays imagery layers, terrain stays terrain, each renderer blends its own layers, and CS-818 stays a proposal.

- A. CS-279 stays all TypeScript, and the runtime reads no imagery or terrain.
- B. The runtime gains the decoders (TIFF and COG, LERC, CS-1319's height grid); protocol providers stay in each viewer.
- C. Staged: B's decoders first, then the services' protocol logic (service descriptions, tile matrix arithmetic, request URLs, which imagery tiles cover a terrain tile) as plain-data runtime jobs shared by every viewer; 2.0's providers become thin source kinds over them.

Recommended: C, staged.

## Answer (the owner, 2026-12-05)

"C: staged move (Recommended)". The decoders come first, then the protocol logic, as jobs every viewer shares; 2.0's providers become thin; credentials stay with the host, which does the requests; each stage is measured in Dyno before 2.0's TypeScript providers give way. CS-279 (alpha.4) is rescoped to the thin 2.0 side.
