---
id: CS-1731
title: How high is the cap on the macOS daemons Dyno's quiet rule leaves out? (CS-1724)
kind: decision
state: done
created: 2026-12-02
project: CS-389
decider: owner
answer: "No cap: Preemptible daemons never count, whatever they use."
answered_at: 2026-12-02T15:22:16Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1724 left macOS's preemptible daemons (Spotlight and Photos analysis and their kind) off both CPU bars, up to a cap of 1.5 cores. Over the cap, they counted again. Its noise test (runs 2026-12-02T03-22-50-095Z, 03-31-24-263Z, 06-40-49-836Z and 07-21-58-948Z, all mac-apple) found that the no-load arms differ by 9% to 37% in CPU per tick, which hid any effect at one and three cores. So only 1.5 was placed. With that cap, a post-reboot Spotlight re-index (about 2 cores) would still hold measurements.

## Options and recommendation

- A. Keep 1.5 cores, and raise it per run with `DYNO_QUIET_PREEMPTIBLE` when a re-index is known.
- B. About 3 cores, supported by the three-core arm but not proven for the real daemons.
- C. No cap: preemptible daemons never count, whatever they use.

Recommended (orch-11 and the chief of staff): A.

## Answer

C, in the front matter. CS-1724 removes the cap before it merges. `dyno status` still names what it left out.
