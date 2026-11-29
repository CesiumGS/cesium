---
id: CS-1600
title: test/internalMembers.test.ts's declaration scan finishes within its time limit under load
kind: work
state: dropped
reason: "A duplicate of CS-1510 (internalMembers under load), filed by mistake on 2026-11-29; its finding is a note on CS-1510."
created: 2026-11-29
project: CS-199
---

> **Planned** from CS-848's round, relayed by orch-11 on 2026-11-29, under CS-1504.

`test/internalMembers.test.ts`, "no published declaration carries an @internal member", took 142 s against its 120 s limit at load 100, and passed alone. A test's own time limit is only a hang guard, well past its time on a loaded machine (`AGENTS.md`).

## Done when

- The check is cheaper (one pass over the built declarations rather than one per entry, say), or its limit is set well past its time at load 150 with the reason stated, or both.
- It passes under the stress lane.
