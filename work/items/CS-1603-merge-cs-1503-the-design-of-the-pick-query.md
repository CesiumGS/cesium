---
id: CS-1603
title: Merge CS-1503, the design of the pick query service, as a plan of eight steps each with its own design check
kind: decision
state: done
created: 2026-11-29
project: CS-191
decider: owner
answer: "A. A. Merge it: It joins the next merge train; the main session files the eight steps."
answered_at: 2026-11-29T20:42:39.707Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1503's design into main? docs/design/pick-query-service.md designs picking from first principles (your CS-1497 A): one owner, the pick query service, that settles every pick; picks answer about a tick; one ID space of draw slots with a hold over every GPU read that carries IDs; a small pick window redrawn on demand, measured before it replaces the full-screen ID target (CS-1500); an encode-only renderer seam; one rule for which hit wins. The public API: view.pick with a signal, a latest-wins picker, answers a host can narrow on hit or reason, a 'disposed' reason, CSS pixels. Your answers are written in: WebGL 2 narrowed out (it answers 'unsupported'; its own design follows, CS-1581), pair inside and stable outside (CS-813: picks, selections and styling use stable IDs; a stable-ID image is a render product), and one rule for what an answer holds (plain values, engine objects as generation-tagged handles, no pair reaches host code), with the exact fields settled at step 5's design check. The plan is eight steps, each to be filed as its own item that begins with a design check against the code, with the reviews' risks as its notes (your CS-1578). CS-1442 closes with step 2.

Seven rounds. Each review's Importants were fixed or settled by your answers (CS-1574 narrow WebGL 2 out, CS-1578 split it, CS-813 pair inside and stable outside, 'Rule now, fields at step 5'). The last check, of the rule and the public commitments, found no Important; I fixed its one wording Minor on the branch (no pair reaches host code; the engine's own readbacks use pairs). Its other Minors are notes for steps 4b and 5. After the merge: the eight step items, CS-1442 needing steps 1 and 2 (your answer), and the step that builds the GPU-bound stable-ID set.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next merge train; the main session files the eight steps.
- B. B. Hold it: Nothing merges; picking stays as today and CS-1442 stays held.

Recommended: A. Merge it. The design and its public commitments are checked clean, and each step starts with its own design check.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
