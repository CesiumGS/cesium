---
id: CS-1757
title: A suite measurement started from a worktree can't mark itself running, then hangs holding the run lock
kind: work
state: done
created: 2026-12-04
project: CS-389
claimed_by: orch-11-CS-1757
touches: [bench/suite, test]
---

> **Source:** CS-1734's executor, relayed by orch-11 (2026-12-04). It blocks CS-1734's measurement round. Filed planned, since it's a bug in alpha.1's Dyno (CS-485's c5: Dyno's measurement states hold).

## What happened

Two suite measurements started from CS-1734's worktree, m-2026-12-04T20-55-06-434Z-5a01 and m-2026-12-04T21-49-13-528Z-80c1, each logged `warning: could not mark measurement <handle> running after two tries (no measurement <handle>)`. That warning comes from CS-1732's mark in `bench/suite/commands/suite.mjs`. The command seems to look for the record in a different store from the one that wrote it.

Each run then sat at 0% CPU right after "frozen HEAD at …", with no child process or browser, holding the benchmark run lock until the executor cancelled it. The earlier run stalled after building its snapshots. The logs are in `~/.cesium-bench/dyno/measurements/<handle>.log`.

## Done when

- A suite measurement started from any worktree finds its own record and marks it running.
- A run that can't proceed releases the benchmark run lock and ends as failed, with its reason in its record and log, instead of hanging.
- A hermetic test covers both: a measurement started from a second worktree marks itself running, and a stalled run releases the lock and fails.
