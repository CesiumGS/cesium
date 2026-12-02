---
id: CS-1724
title: Dyno's quiet rule caps the preemptible daemons it leaves out, so an indexer at several cores still blocks a measurement
kind: work
state: planned
created: 2026-12-01
project: CS-389
---

## Done when

- The macOS daemons CS-1721 leaves out of the foreground bar (Photos and Spotlight analysis) still count once their total passes a cap. The item measures where they start to move results, with Dyno's noise-test method from CS-1179 and run IDs cited, and sets the cap from that. It starts from about the one core the owner's Mac showed (2026-12-01) as normal.
- Below the cap they're left out, as today. Above it they count on the foreground bar, and `dyno status` says so by name ("Photos analysis at 3.1 cores, over its 1.5-core cap").
- Tests with fake process output cover under the cap, over it, and the named report.
- The `dyno` skill and `bench/suite/DESIGN.md` say what the cap is and why. The skill is under `.claude/`, so the merge comes to the owner.

## Notes

From CS-1721's Sonnet review (2026-12-02): "the left-out daemons count on neither CPU bar, and nothing caps them (an indexer at several cores would still read quiet)". The owner asked to file it: "and the reviewer note item too".

Not decided here: which daemons are left out (CS-1721); the GPU bar.
