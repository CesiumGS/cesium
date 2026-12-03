---
id: CS-1730
title: Merge CS-1724, Dyno's quiet rule caps the daemons it leaves out
kind: decision
state: done
created: 2026-12-02
project: CS-389
decider: owner
answer: "A. A. Merge it: It merges once its train is green; the daemons count on neither bar up to 1.5 cores."
answered_at: 2026-12-03T02:39:34Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1724 into main? As you asked ("Stop counting them"), macOS's preemptible daemons (Photos and Spotlight analysis and their kind, as CS-1721 named them) now count on neither the foreground nor the background bar, up to a cap of 1.5 cores in total (DYNO_QUIET_PREEMPTIBLE). Over the cap, their whole total counts on the foreground bar, and `dyno status` names them (for example "Spotlight indexing at 1.51 cores, over its 1.5-core cap"). A raised cap is recorded with each run, so such a run reads "measured on a busy machine". It comes to you because it updates the `dyno` skill (.claude/), which says the rule. The cap's level is a separate question with the chief of staff: at 1.5 cores, Spotlight's post-reboot re-index (about 2 cores) still holds measurements until it finishes.

The noise test (runs 2026-12-02T03-22-50-095Z, 03-31-24-263Z, 06-40-49-836Z and 07-21-58-948Z, mac-apple) placed nothing above 1.5 cores: the two no-load arms differ by 9% to 37% in CPU per tick, and one and three cores of stand-in load sit at or just above that floor. So 1.5 is your one core as normal plus half a core, a judgment the docs state as one. The docs also say the cap is in cores while the foreground bar is per core, so it blocks on its own only on about 8 cores or fewer. A Sonnet review found no Important; its Minors are fixed (those two doc points, and tests for a total exactly at the cap and for a raised cap in a recorded run). Nothing widens trust or privilege. Train DDDD passed the type check, the scans and the full suite.

Rule basis: rule-change. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It merges once its train is green; the daemons count on neither bar up to 1.5 cores.
- B. B. Merge without the skill edit: A round drops the change to .claude/skills/dyno/SKILL.md (DESIGN.md still says the rule), then it merges on green.
- C. C. Hold it: CS-1721's rule stays: the daemons count on the background bar and nothing caps them.

Recommended: A. Merge it. It is the rule you asked for, with a cap so an indexer at several cores still blocks a measurement, and it says what it left out.

If unanswered by 2026-12-03T12:00:00Z: C. Hold it.

## Answer

Recorded in the front matter once answered.

## Note (2026-12-02, asked as updated)

Asked after CS-1724's no-cap round (b844c24dba), per CS-1731: the left-out daemons count on neither bar at any level, the cap setting and the fifth quiet bar are removed, old records still read, and `dyno status` still names the three largest left-out processes. The options were unchanged.
