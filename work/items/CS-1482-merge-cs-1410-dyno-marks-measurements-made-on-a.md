---
id: CS-1482
title: Merge CS-1410, Dyno marks measurements made on a busy machine
kind: decision
state: done
created: 2026-11-27
project: CS-389
decider: owner
answer: "A. A. Merge it: It joins the next batch; then CS-553's cold-start is measured on this machine with a 'busy machine' verdict."
answered_at: 2026-11-28T15:50:56.477Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1410 into main? Each measurement records the quiet bars it waited for, with their sources; whenever a bar is above its default the verdict says 'measured on a busy machine' with the bars, in the CLI, the result JSON, the report and Dyno's views; and under loosened bars Dyno's own first-frame budget is a recorded warning, so the cold-start is still measured (your 'Warn, don't stop'). Under default bars the budget stays a hard stop.

From your CS-1408 ('Loosen the bars') and 'Warn, don't stop'. quietBarSettings gives each bar its value, default and source (default or the DYNO_QUIET_* setting); the queued worker records the bars from the environment it runs with. The handbook's pinned-run line says only '; measured on a busy machine', with no measured or bar values. Owner path: .claude/skills/dyno/SKILL.md, one line, the bullet on what lets a queued measurement start, extended with how busy-machine runs are marked and that the budget warns under loosened bars. Review (Sonnet): no Important; Minors left: no test that the suite's coldStart passes the bars to the budget check, and none for the Overview and Trends badges. Tests: 17 new, nine mutations each failing. Bench code (@cesium/dyno, ignored by the changeset config). Checked by the orchestrator on the replay fd94738f15 (its item takes main's text, which already carries your line). Once merged, CS-553's cold-start re-queues under the loosened bars. Under your batch rule, the full suite runs once on the batch before any merge.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next batch; then CS-553's cold-start is measured on this machine with a 'busy machine' verdict.
- B. B. Hold it: Nothing merges; loosened-bar cold-starts keep stopping on Dyno's own budget.

Recommended: A. Merge it. It carries out your two cold-start decisions and its review found no Important.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
