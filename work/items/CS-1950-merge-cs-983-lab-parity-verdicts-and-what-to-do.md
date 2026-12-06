---
id: CS-1950
title: Merge CS-983 (Lab parity verdicts), and what to do about the four suites red on main
kind: decision
state: done
created: 2026-12-05
project: CS-199
decider: owner
answer: "A: merge, pin red rows"
answered_at: 2026-12-06T02:06:37Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-983, which gives every Lab parity suite a pass or fail verdict and makes dyno lab exit 1 when one fails? It edits the dyno skill. And what should happen to the four suites that would fail on main today on this Mac?

CS-983 (branch hitld/CS-983-lab-verdicts, 821a93493f) carries out CS-979 C. Each parity suite is judged against the design's limits (FLIP mean 0.05 and p95 0.2, Jaccard 0.99, and lod no worse than Stepwise, with a small stated tolerance). It is also judged for no regression against the newest clean passing run on the same renderer class. Measured on today's Apple results, nine suites pass: parity, imagery, tileset, selection, heights, translucency, customShader, tracks and strokes. Four fail: models (UnlitTest, a KHR_materials_unlit convention difference from 1.x, identical on NVIDIA), globe (the San Francisco coast view's overlap with 1.x is under the limit), rayIds (the page's own failures, also on main), and lod (in 'zoom out' Budgeted makes a few requests where Stepwise makes none). A suite that fails never becomes an accepted run, so as built the other rows of those four suites, such as models' 46 passing rows, get no regression protection until the red rows are fixed. Nothing in CI or the orchestrator's scripts stops on dyno lab's exit code. It edits .claude/skills/dyno/SKILL.md, an owner path.

Rule basis: rule-change. Reversibility: two-way.

## Options and recommendation

- A. A. Merge, and pin today's red rows: A follow-up adds a known-red list: each red row is held to a ceiling at today's value, so it can't get worse, and the rest of its suite gets regression protection now. Each red row gets a work item to close the gap. dyno lab passes on main until a red row gets worse.
- B. B. Merge as is: dyno lab models, globe, rayIds and lod exit 1 until each is fixed. The drift stays visible, and those four suites have no regression protection meanwhile.
- C. C. Merge with looser limits: The limits are raised to what the red rows reach today, for every row of those suites.
- D. D. Hold: No verdicts. dyno lab keeps exiting 0, and Lab results are read by eye as today.

Recommended: A. Merge, and pin today's red rows. It makes the verdicts useful at once: nine suites are guarded, and the four red ones are held where they are instead of going unguarded. Each gap is tracked as its own item. C hides real differences, and B leaves four suites with no protection.

If unanswered by 2026-12-12T12:00:00Z: D. Hold.

## Answer

The owner, 2026-12-05, through the question tool: "A: merge, pin red rows (Recommended)". CS-983 merges; a follow-up holds each red row of models, globe, rayIds and lod to a ceiling at today's value, and each red row gets an item to close its gap.
