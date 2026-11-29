---
id: CS-1529
title: dyno lab on a fresh worktree never hangs holding the gpu lock after a page load times out
kind: work
state: planned
created: 2026-11-29
project: CS-199
---

> **Planned** from CS-90's fifth round, relayed by orch-11 on 2026-11-29.

`dyno lab` on a fresh worktree, right after an install and a build, can time out loading its page and then hang while holding the `gpu` lock, so other projects' GPU steps wait behind it. A run against a `--commit` snapshot works reliably.

## Done when

- A page load that times out ends the run with a clear error and releases the `gpu` lock. The lock is always released on exit, a hang included, through a watchdog on the run.
- The cause on a fresh worktree is found: for example, the dev server serving before its first build is ready. `dyno lab` waits for readiness instead of timing out.
- A test simulates a page that never loads, and checks the lock is released.
