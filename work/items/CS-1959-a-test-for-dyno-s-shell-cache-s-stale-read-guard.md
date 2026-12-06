---
id: CS-1959
title: A test for Dyno's shell cache's stale-read guard
kind: work
state: planned
created: 2026-12-05
project: CS-389
needs: [CS-716]
---

> **Source:** CS-716's review, relayed by orch-11 on 2026-12-05.

## Done when

- A hermetic test shows the shell's cache refusing a stale read, and fails when the guard is removed.
