---
id: CS-1593
title: "What does the GPU's ID pass write: the slot and feature pair, or stable IDs?"
kind: decision
state: done
created: 2026-11-29
project: CS-437
decider: owner
answer: A
answered_at: 2026-11-29T18:33:50.746Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-813 carried the owner's 2026-11-21 answer that "ID images carry 64-bit stable IDs as two u32 words per pixel, with no lookup table". CS-1541 A (2026-11-29) made the per-pixel ID the pair of draw slot and draw-local feature, produced only while a stage reads it, and CS-1503's design treats that pair as one of CS-813's render products. They disagree on what the GPU's ID pass writes.

The tradeoff, as put to the owner: a host sees stable IDs either way (in pick and query answers, and in selection and styling inputs). The pair is free to write (the GPU already knows both numbers), exact (generations catch a stale slot) and lazy (identity is computed only for what someone asks about). But it changes when a tile refines or reloads. A stable 64-bit ID in every pixel is the same across tiles, so a host GPU stage can compare against one stored value. But every draw then keeps a table from local feature to stable ID, uploaded with each tile, and the ID is a hash of the feature's key, with a small collision risk.

## Options and recommendation

- A. Pair inside, stable outside. The ID pass writes the pair. Picks, queries, selection and styling take and return stable IDs, and the engine maps a host's stable-ID set to the current pairs. A stable-ID image (64-bit, two u32 words per pixel) is a render product a host stage or an export asks for, built from per-draw tables only while something reads it.
- B. Stable IDs in the pass. The ID pass always writes stable IDs, and every draw keeps its table.

Recommended: A.

## Answer

Recorded in the front matter once answered.

The owner, 2026-11-29, through the question tool, after asking what hosts use stable IDs for and why the pair suits the engine: "Pair inside, stable outside (Recommended)".

## What follows

CS-813 is reworded to A, and its `instanceId: uint32` line is fixed. CS-1503's API round uses stable IDs in its public answers and adds the stable-ID product.

## Note (2026-11-29, no pairs on the CPU)

CS-1503's stable-ID round check found three Importants in the answer's field list (routes and frame keys hold functions; the frames interpreter and crs need the draw; the note let a host fetch pairs). The owner, in orch-11's session through the question tool: "Rule now, fields at step 5 (Recommended)". The design states one rule: an answer holds only plain values, and every engine object (the route, frame keys, the draw's placement and tile) crosses as a generation-tagged page-side handle. No pair reaches the CPU: the engine binds a stable-ID set's pairs on the GPU. The exact field lists go to step 5's (the host API) design check, with a structured-clone test through a curvilinear map.
