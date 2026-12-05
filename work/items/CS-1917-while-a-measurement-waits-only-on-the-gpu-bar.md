---
id: CS-1917
title: "While a measurement waits only on the GPU bar and the GPU's load isn't ours, trains, gates and builds keep running"
kind: work
state: planned
created: 2026-12-05
project: CS-389
needs: [CS-1300]
---

> **Planned** by the owner on 2026-12-05 ("File both"), after asking: "is the screensaver preemptible like the daemons? should we count it towards GPU load?"

On 2026-12-05 queued Lab measurements waited hours for quiet on the GPU bar alone (36 to 38 percent busy against 15). The load was macOS's animated aerial screensaver (`Ventura.appex`, `WallpaperAerialsExtension`, a video decoder) and Photos' media analysis, not this project's work. While a measurement waits, heavy work pauses so the machine can settle, so every train, gate, build and new start paused too, though CPU work can't lower another app's GPU load. Nothing moved until the screensaver ended.

For measurements the GPU bar stays as it is: GPU work isn't preemptible the way utility-priority CPU daemons are, so a screensaver's load would be in the timings.

## Done when

- `dyno status` says which quiet bars are unmet, and for the GPU bar whether the project's own processes (Dyno pages, browsers it started, Lab runs) account for the load, or "can't tell".
- When the only unmet bar is the GPU's and the load isn't ours, `dyno status` says the hold applies to GPU work only, and its output and exit code let a caller that pauses heavy work keep CPU-only work (trains, gates, full suites, builds, installs) running, while Lab runs and other GPU work still wait.
- The rule is tested on recorded status samples, with no live machine reads in the test.
- AGENTS.md's testing cadence and the `dyno` skill say which work a GPU-only hold pauses.
