---
id: CS-1425
title: Merge CS-121, the LOD transition word and View.lodTransitions
kind: decision
state: done
created: 2026-11-25
project: CS-14
decider: owner
answer: "A. A. Merge it: It joins the next batch and merges with merge-item.sh once the batch's full suite passes."
answered_at: 2026-11-25T23:45:19.972Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-121 into main? The signed transition word and the dither flag carry each draw's level-of-detail transition, View.lodTransitions chooses 'smooth' or 'pop', and one engine-held style time, fixed once per render, drives point and model layers.

Your CS-1257 chose 'One last small round', and it is done: the styleTime wording now says CS-1247's option B needs a separate field; styleTime is fixed once per render (fixStyleTime in renderTick, read by the view blocks and ModelPool); three stale comments are fixed; the points test reads the real parameters. Under your CS-1247, user-facing time (fsInput.time, vsInput.time, ${view.time}) is described as interim and experimental in the changeset, CustomShader, the Slang modules and the playground; the engine's transitions keep the internal rebased clock. A scoped Sonnet check found no new Important; Minors left: Engine.time's doc names the user-facing time without 'interim', and the points test is weaker than its title (the rebase never enters params.time). The round merged main (two conflicts, both sides kept; no generated shader edited by hand; shaders:check up to date). Earlier rounds: an Opus review and two fix rounds; Lab parity, globe and tileset from round 1 stand, since this round changes only comments in Slang. Checked by the orchestrator on the replay a54b88e8e5 (applies on today's main). Under your batch rule, the full suite runs once on the batch before any merge.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next batch and merges with merge-item.sh once the batch's full suite passes.
- B. B. Hold it: Nothing merges; LOD transitions stay as on main.

Recommended: A. Merge it. The round you chose is done and checked, with no new Important.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
