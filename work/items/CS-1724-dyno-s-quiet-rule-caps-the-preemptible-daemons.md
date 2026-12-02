---
id: CS-1724
title: Dyno's quiet rule caps the preemptible daemons it leaves out, so an indexer at several cores still blocks a measurement
kind: work
state: done
created: 2026-12-01
project: CS-389
claimed_by: orch-11-CS-1724
---

## Done when

- The macOS daemons CS-1721 leaves out of the foreground bar (Photos and Spotlight analysis) still count once their total passes a cap. The item measures where they start to move results, with Dyno's noise-test method from CS-1179 and run IDs cited, and sets the cap from that. It starts from about the one core the owner's Mac showed (2026-12-01) as normal.
- Below the cap they're left out, as today. Above it they count on the foreground bar, and `dyno status` says so by name ("Photos analysis at 3.1 cores, over its 1.5-core cap").
- Tests with fake process output cover under the cap, over it, and the named report.
- The `dyno` skill and `bench/suite/DESIGN.md` say what the cap is and why. The skill is under `.claude/`, so the merge comes to the owner.

## Notes

From CS-1721's Sonnet review (2026-12-02): "the left-out daemons count on neither CPU bar, and nothing caps them (an indexer at several cores would still read quiet)". The owner asked to file it: "and the reviewer note item too".

Not decided here: which daemons are left out (CS-1721); the GPU bar.

## Progress (2026-12-02, orch-11-CS-1724)

The cap, its report and its tests are in. The default is 1.5 cores (`DYNO_QUIET_PREEMPTIBLE`), provisional. The A/A runs: no added load `2026-12-02T03-22-50-095Z-mac-apple` and again `2026-12-02T06-40-49-836Z-mac-apple`, one core of stand-in load `2026-12-02T03-31-24-263Z-mac-apple`, three cores `2026-12-02T07-21-58-948Z-mac-apple` (the last two no-load/load arms with the background bar off on the owner's word). The two no-load runs differ by tens of percent in CPU per frame; one and three cores sit at or just above that floor, so the runs place no level above 1.5. A half-core arm was cancelled. `bench/suite/DESIGN.md` ("The cap on that work") has the reading and its limits.

## The owner's addition (2026-12-02)

The question was whether to let Spotlight's post-reboot re-index (`mdworker` and `mdworker_shared` at about 2 cores, background priority) finish, or to stop counting the preemptible daemons on the background bar too. The owner's answer, 2026-12-02, via the chief of staff, verbatim: "Stop counting them".

So the daemons CS-1721 leaves out count on neither the foreground nor the background bar, at any priority, up to the cap; over it their total counts as foreground and `dyno status` names them. The noise-test arms run with the background bar off (`DYNO_QUIET_BACKGROUND=off`, this branch's runs only), and the noise test checks the rule afterward.

## The owner removed the cap (2026-12-02)

The cap question went to the owner as CS-1731. The owner's answer, 2026-12-02, verbatim: "No cap: Preemptible daemons never count, whatever they use."

So the cap is gone: no cap, no `DYNO_QUIET_PREEMPTIBLE` setting and no fifth quiet bar. The daemons CS-1721 leaves out count on neither the foreground nor the background bar, at any priority and at any level. `dyno status` still names the largest it left out and how much they used. A daemon at several cores now never blocks a measurement, and a run taken then may read noisier. The noise-test runs above stay as what the test showed: they placed no level at which the daemons clearly move results. Old run records that carry a `preemptible` bar still read.
