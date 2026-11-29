---
id: CS-1508
title: framesExplorerProtocol's streaming test drops its wall-clock timing
kind: work
state: planned
created: 2026-11-28
project: CS-199
needs: [CS-1478]
---

> **Planned** from orch-11's list of tests that failed under load in the week of 2026-11-28, under CS-1504 (the owner: "we should fix the test rather than rerun the suite").

`data/framesExplorerProtocol`, "streams results equal to a direct run, and times every case", failed in the full suite only. Its timing of every case is a wall-clock check.

## Done when

- The equality check stays. The timing moves to a Dyno measurement or becomes a hang guard, and the test passes under the stress lane.
