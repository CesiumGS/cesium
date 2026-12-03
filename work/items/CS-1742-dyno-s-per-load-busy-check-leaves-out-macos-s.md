---
id: CS-1742
title: Dyno's per-load busy check leaves out macOS's preemptible daemons, the same rule as the queue
kind: work
state: done
created: 2026-12-02
project: CS-389
claimed_by: orch-11-CS-1742
---

## Done when

- Each measured load's own check before it loads ("the machine stayed busy (CPU N% after 60 s)") uses the same rule as Dyno's queue since CS-1721 and CS-1724: macOS's preemptible daemons (Spotlight, Photos analysis and their kind, matched by exact name from system paths) don't count, at any level.
- The warning names them when they're high, as `dyno status` does, so a noisy run says why.
- Every other check that reads total CPU is found and brought to the same rule, or the item says why it differs.
- A test with fake process output: a load with Spotlight at 1.6 cores and nothing else reads not busy.
- Then CS-1218's coldstart reruns on main, and its verdict goes to the chief of staff.

## Notes

CS-1218's coldstart (run 2026-12-03T03-16-58-763Z-mac-apple, on main 02e4f2efe7) had 10 loads and none valid: each per-load check counted Spotlight's corespotlightd at about 1.6 cores. The owner's rule, CS-1731 ("No cap: Preemptible daemons never count, whatever they use"), reached the queue but not that check. The owner, 2026-12-02: "Yes, fix and rerun", during the pause.

Not decided here: the 1.4 s budget itself (CS-1218).
