---
id: CS-1383
title: "Merge CS-654, the surface projection design: draping, classification and decals, with its spike and plan"
kind: decision
state: done
created: 2026-11-25
project: CS-190
decider: owner
answer: "A. A. Merge it: It joins a batch after CS-258 and merges with merge-item.sh once the batch's full suite passes; CS-1334 and P0 can then be planned from it."
answered_at: 2026-11-25T21:13:36.955Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-654 into main? It lands the surface projection design (docs/design/surface-projection.md), its plan, and a WebGPU spike registered as the Lab suite surfaceProjection; nothing in the engine changes.

The design chooses a projection buffer (binning, a single-sampled depth prepass, one compute resolve; receivers load it before lighting) from three measured runs on the Apple M2 (final 2026-11-25T14-10-47-143Z-apple-metal-3): loops in each receiver's shader cost about 6 to 15 times as much, 1.x-style volumes about half from high up and 2.4 to 3.5 times at street level, texture space cheapest per tick but a street-view rebuild about two 60 Hz ticks. NVIDIA is 'can't tell': P0, a run of the spike on an NVIDIA GPU, gates CS-1334 and reopens the choice only if receiver-side comes within twice in all four oblique and street cases at 4x. Your answers are recorded as given: Q2 and Q3 'Before beta.1' (translucent receivers P7, point clouds P6 at 1.x parity, which 1.x's gallery shows it has); splats without closed-mesh classification are a finding under your Q3 rule ('the rest a stated difference'), and translucent receivers meet the same prepass limit, which P7 must answer. Q1 (what may go in CS-848's ground slot) waits on CS-848, which waits on CS-1049. CS-1334 drapes on terrain only; draping on 3D Tiles and models is P9, before beta.1 as parity. Reviews: Opus found 3 Importants (point-cloud parity, one GPU, plan gaps), fixed; a scoped Opus check found one, settled by your Q3 wording; a Sonnet check found none, and its record-as-given fix landed. GPU safety: every spike loop bounded by a constant, every index clamped, the page stops on a GPU error or a lost device (revision 4, run 2026-11-25T16-59-07-574Z). Follow-ups sent: P0, P4 to P9, and Dyno's lab hang (lab.mjs has no try/finally). Handbook: the vector tab, status sketch. Changeset: empty (docs, spike). It sits on CS-258's replay, so it merges after CS-258 (CS-1353). Checked by the orchestrator on the replay c5751e79b0 (its own changed lines identical to the branch's). Under your batch rule, the full suite runs once on the batch before any merge.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins a batch after CS-258 and merges with merge-item.sh once the batch's full suite passes; CS-1334 and P0 can then be planned from it.
- B. B. Hold it: Nothing merges; the design stays on its branch.

Recommended: A. Merge it. It meets the done-when, records your answers as given, and changes nothing in the engine.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
