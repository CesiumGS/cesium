---
id: CS-1722
title: Merge CS-1721, Dyno's quiet rule leaves out macOS's preemptible system work
kind: decision
state: done
created: 2026-12-01
project: CS-389
decider: owner
answer: "A. A. Merge it: It merges once its train is green; Dyno stops waiting on Photos and Spotlight analysis, and CS-1711's quiet re-measure runs."
answered_at: 2026-12-02T03:01:19Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1721 into main? As you asked ("that's a preemptible process that shouldn't be counted as load"), Dyno's quiet rule no longer counts a short list of macOS's preemptible daemons (mediaanalysisd, photoanalysisd, corespotlightd, spotlightknowledged, mds, mds_stores, mdworker, mdworker_shared) as foreground load. They match only by exact program name and only when they run from /System/, /usr/libexec/ or /usr/sbin/, so a program of yours with the same name still counts. Their background-priority threads still count on the background bar, as CS-1179's noise test asks. `dyno status` names the largest processes it left out, so a wait is never a mystery. It comes to you because it also updates the `dyno` skill (.claude/skills/dyno/SKILL.md), which the item's done-when asked for, and .claude/ is yours.

Today's CS-1711 and CS-1713 measurements waited about two hours on mediaanalysisd at over a full core. A Sonnet review found no Important: a user's own process or a renamed binary can't be left out, WindowServer still counts, nothing is double-counted, the --json change is additive, Windows and Linux are unchanged, and nothing widens trust or privilege. Two notes for later: the left-out daemons count on neither CPU bar, and nothing caps them (an indexer at several cores would still read quiet). Its merge train is running. CS-1711's quiet re-measure waits for this merge.

Rule basis: rule-change. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It merges once its train is green; Dyno stops waiting on Photos and Spotlight analysis, and CS-1711's quiet re-measure runs.
- B. B. Merge without the skill change: A round drops the edit to .claude/skills/dyno/SKILL.md (DESIGN.md still says what's left out), then it merges on green.
- C. C. Hold it: Dyno keeps counting these daemons as load; measurements wait on them as today.

Recommended: A. Merge it. It is the rule you asked for, checked, and the skill is how executors learn it.

If unanswered by 2026-12-03T12:00:00Z: C. Hold it.

## Answer

Recorded in the front matter once answered.
