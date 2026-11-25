---
id: CS-1381
title: Merge CS-1174, Dyno skips milk-truck-fleet in the uncapped orbit
kind: decision
state: done
created: 2026-11-25
project: CS-199
decider: owner
answer: "A. A. Merge it: It joins the next batch, merging with merge-item.sh once the batch's full suite passes; suite runs stop measuring milk-truck-fleet's uncapped orbit."
answered_at: 2026-11-25T20:45:58.692Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1174 into main? A catalog scene can skip a scenario with a stated reason, and milk-truck-fleet skips the uncapped orbit; the skip is printed at the run's start, shown in the report and on Overview, and checked by the catalog's validation.

One tested function, scenarioPlan in bench/suite/manifest.mjs, decides which scenarios a scene runs and skips (a gallery example runs its one scenario and skips nothing); suite.mjs only calls it. The catalog refuses a skip of an unknown scenario or with a blank reason. milk-truck-fleet's reason names its run ID and CS-1173; the display-paced cold orbit still measures the scene. Reviews: a Sonnet review asked for the wiring to be tested; the round moved the decision into one function with tests and mutations (5, all killed), and a scoped Sonnet check found no new Important. Minors left: a run narrowed to only the skipped scenario measures nothing for that scene (visible in the skipped lines); suite.mjs itself isn't run by a test. Follow-ups sent: the reuse key ignores a scene's skip field; a 'not run' row beside CS-1152's; a paced-orbit assertion after CS-1152. Bench code only, with an empty changeset (@cesium/dyno is ignored by the changeset config); the Dyno handbook tab says a scene can skip a scenario. No owner paths. Checked by the orchestrator on the replay 0e8044bf99 (changed lines identical to the branch's). Under your batch rule, the full suite runs once on the batch before any merge. Cheap gates pass; the related tests' only failure that also failed alone was the dish-tracks data test timing out at 60 s under load, a known load timeout unrelated to bench code (the batch's test:data reruns it).

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next batch, merging with merge-item.sh once the batch's full suite passes; suite runs stop measuring milk-truck-fleet's uncapped orbit.
- B. B. Hold it: Nothing merges; the uncapped orbit keeps running for milk-truck-fleet.

Recommended: A. Merge it. It meets the done-when, the skip is explicit and tested, and nothing is hidden.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
