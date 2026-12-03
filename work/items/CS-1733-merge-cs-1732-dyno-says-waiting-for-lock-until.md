---
id: CS-1733
title: Merge CS-1732, Dyno says waiting-for-lock until a run holds the lock
kind: decision
state: done
created: 2026-12-02
project: CS-389
decider: owner
answer: "Merge it (Recommended): It merges now with the skill line."
answered_at: 2026-12-03T03:01:21Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1732 into main? A queued measurement now reads `waiting-for-lock` from the moment it leaves the quiet wait until it holds the benchmark run lock, and `running` only once it measures, so two measurements never both read `running`. This is the fix for CS-1724's noise test, whose stand-in load started on a run that read `running` before it held the lock and so ran during another item's measurement. The record also says how long it waited for the lock. The top-level `dyno status` state is unchanged (busy, waiting-for-quiet, quiet), so scripts that read it keep working. It comes to you because the `dyno` skill (.claude/) now says that anything keyed to a run's state, such as a load generator or a waiter, waits for `running`.

A Sonnet review found no Important: the state machine is sound, nothing can deadlock, and a failure before the lock ends as failed. Its Minors are fixed: the lock test is hermetic (it awaits an event, not a clock), the lock wait is recorded, a failed mark is retried and then written onto the record, and the fake-only lock-wait option refuses the lab kind. The executor listed every reader of these states and kept each working. Nothing widens trust or privilege. Train HHHH passed the type check, the scans and the full suite.

Rule basis: rule-change. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It merges once its train is green; a run reads running only while it measures.
- B. B. Merge without the skill edit: A round drops the change to .claude/skills/dyno/SKILL.md (DESIGN.md still says it), then it merges on green.
- C. C. Hold it: A measurement keeps reading running before it holds the lock.

Recommended: A. Merge it. It fixes the state that let a load generator contaminate another item's run, and the skill is how executors learn to wait for running.

If unanswered by 2026-12-04T12:00:00Z: C. Hold it.

## Answer

Recorded in the front matter once answered.
