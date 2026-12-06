---
id: CS-561
title: Dyno's Work page shows the live system and the release plan
kind: milestone
state: done
created: 2026-11-16
project: CS-18
outcome: A reader of Dyno's Work page sees what's moving now (dispatches, branches waiting to merge, the active run) and where each release falls among the milestones that feed it.
done_when:
  - "c1: The Work page shows what's moving now: dispatches in flight, branches finished but not merged, and the active run, with Health leaving out what other views already list."
  - "c2: The roadmap shows each release among the milestones that feed it: release flags after their milestones, proposed milestones dashed, a Plan, Projects and Dependencies view, zoom and a legend."
  - "c3: Every kind of entity looks the same everywhere, with one hover card, items in no milestone listed and filterable, the proposal flow followed, retired outcomes gone, and the flow chart read by day."
constraints: [CS-547 c1, CS-1653 c1, CS-545 c2, CS-563 c2, CS-683 c2, CS-685 c2, CS-692 c2, CS-693 c2, CS-694 c2, CS-562 c3, CS-573 c3, CS-684 c3, CS-688 c3, CS-696 c3, CS-698 c3]
check: "demo Dyno's Work page on the live tracker during a run: the run's dispatches and unmerged branches in progress, and alpha.1's flag after the milestones that feed it"
check_results: ["pass 2026-12-05 owner: the owner checked Dyno's Work page on the live tracker during run 2026-11-19-1: In progress, the roadmap's release flags, and the views. The page reported the run's hitld lease as expired (orch-11 last renewed it on 2026-11-22), which is a gap in the run, not in the page"]
---

## Done when

Drafted on 2026-12-04 for the owner's review, while the owner shaped alpha.1's milestones in session. The clauses, the check and each constraint's clause are in the front matter.

## Notes

CS-1653 (Health leaves out old proposals and orchestrator-held claims) joined on 2026-11-29, from the owner's review of the page.
