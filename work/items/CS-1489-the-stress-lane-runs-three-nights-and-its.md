---
id: CS-1489
title: The stress lane runs three nights, and its results are kept
kind: work
state: planned
created: 2026-11-28
project: CS-199
needs: [CS-1478]
---

> **Planned** from CS-1478's report (a deterministic suite), relayed by orch-11 on 2026-11-28, under CS-1477 (the owner: testing in tiers).

CS-1478 added `scripts/stressLane.mjs`, but its done-when of three nights running can't be met while the work is paused.

## Done when

- The stress lane runs nightly: the full suite shuffled under CPU load. It passes three nights running, and each night's record is kept.
- A failure on any night files an item and quarantines the test, as CS-1478 set up.
- **The nightly full suite** (CS-1504): the same nightly lane runs the full suite on main, unshuffled and at normal load, and bisects a failure to the train that caused it. The full suite also runs before a release.
