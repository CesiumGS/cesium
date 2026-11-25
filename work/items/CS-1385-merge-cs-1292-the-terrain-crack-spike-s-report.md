---
id: CS-1385
title: Merge CS-1292, the terrain-crack spike's report and CS-1293's options
kind: decision
state: done
created: 2026-11-25
project: CS-17
decider: owner
answer: "A. A. Merge it: It joins a batch after CS-166; the report and CS-1293's options are on main, and CS-1293's answer is built from them."
answered_at: 2026-11-25T21:13:48.035Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1292 into main? It merges the spike's report (docs/design/terrain-cracks-spike.md), CS-1293's options and recommendation, the handbook's ×10 finding and the crack lookup with its tests; the engine path the spike measured stays off main until you answer CS-1293.

The spike measured gap-sized skirts, zipper strips and none against today's skirts at Zermatt, ×1, ×4 and ×10, shadows on and off (Dyno run 2026-11-25T12-10-13-694Z-mac-apple, 30 runs, all valid). Gap-sized skirts remove nearly all ×10 bands and keep today's cost; zipper strips leave matched seams open and draw two to three times the terrain tiles. CS-1293 recommends gap-sized skirts. An Opus review found 4 Importants: the spike grew every draw record from 176 to 192 bytes (breaking two guard tests) and its comparison ran every mode on the larger record, so the growth's cost is unmeasured; a followDraw on DrawSink passed a source's unmapped handles across the content boundary; 'a few centimeters on a matched edge' was really a rounding step of about 0.2 to 0.7 m before ×10; and measured values sat in committed text. The orchestrator's call, done in one round: only the report, CS-1293's text, the handbook finding and the pure lookup merge (the engine path, the record words, followDraw, the zipper strips and the Dyno knob stay at aeee7de201, the measured build); CS-1293 now says option A is built in the record's spare word or measured first, states the real matched-edge step as an untested cause of streaks, and gives verdicts in words. The orchestrator checked the round's diff: 7 files, only new files plus docs, the record back to 176 (shaders:check up to date), Lab globe identical to the base (2026-11-25T15-07-39-662Z against 2026-11-25T13-10-44-612Z). The lookup is internal and unused until CS-1293's answer is built (changeset @cesium/core patch, no change for users). Handbook: the selection tab's ×10 finding, 'the choice is still open'. No owner paths. The replay 4d363e97b7 sits on main with CS-166's replay, so it merges after CS-166. Under your batch rule, the full suite runs once on the batch before any merge.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins a batch after CS-166; the report and CS-1293's options are on main, and CS-1293's answer is built from them.
- B. B. Hold it: The report and options stay on the branch; CS-1293 can still be answered from the branch.

Recommended: A. Merge it. It lands the evidence for CS-1293 without changing any draw, and every review finding is fixed or moved off main.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
