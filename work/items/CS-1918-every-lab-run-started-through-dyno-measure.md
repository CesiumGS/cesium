---
id: CS-1918
title: Every Lab run started through dyno measure records the quiet bars it ran under, and today's loosened-bar runs are marked
kind: work
state: planned
created: 2026-12-05
project: CS-389
---

> **Planned** by the owner on 2026-12-05 ("File both"), after the screensaver's GPU load held measurements for hours.

Dyno's quiet bars can be loosened by setting (`DYNO_QUIET_GPU` and the others), and a measurement run under a loosened bar should say "measured on a busy machine", with the bars (CS-1410, `bench/suite/busyMachine.mjs`). On 2026-12-05 two executors raised the GPU bar from 15 to 45 percent for their own Lab runs (CS-32's and CS-1333's) while the screensaver held the GPU near 37 percent. The orchestrator found that the run records they cited don't show the loosened bar, so their GPU timings may include the screensaver's load, unmarked.

## Done when

- Every run that `dyno measure` starts for a Lab page records the quiet bars it ran under (value, default and source for each) in its result, and a run under any loosened bar carries the busy-machine verdict, with a test on the Lab path.
- An executor's report that cites a run under a loosened bar states it; the `dyno` skill says so.
- CS-32's and CS-1333's Lab runs from 2026-12-05 are checked: if they ran under the 45 percent GPU bar, their GPU timings are rerun under the default bars, or the items that cite them say the figures came from a busy machine.
