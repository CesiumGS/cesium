---
id: CS-1647
title: test/dynoCli.test.ts passes in a snapshot without a build, or says what it needs
kind: work
state: planned
created: 2026-11-29
project: CS-199
---

## Done when

- Find why `test/dynoCli.test.ts` fails in a Dyno `tests` snapshot that has no build, and fix the test or the snapshot so it passes either way, or fails naming the missing build.

## Notes

Found by CS-1494's executor (2026-11-30), while measuring the suite's wall time in snapshots. Related: CS-1615 (a faster full suite).
