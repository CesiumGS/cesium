---
id: CS-1949
title: "test/surfaceMap.test.ts passes under load: its scan finishes inside its time limit, or the limit stays a hang guard"
kind: work
state: planned
created: 2026-12-05
project: CS-199
---

> **Source:** orch-11, 2026-12-05: the file timed out at 30 s under load in train A4 (CS-1748), as a scan on the stack, and in CS-1935's executor's gate; it passes alone 5 of 5. Likely the same failure as CS-1487's first train that morning. It goes in the quarantine (AGENTS.md) until this lands.

## Done when

- The test is hermetic under AGENTS.md's rule: no wall-clock budget the load can change; its scan reads fixtures, or its own limit is only a hang guard well past its time on a loaded machine.
- It passes the stress lane, and the file leaves the quarantine in the same change.
