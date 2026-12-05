---
id: CS-1599
title: A test helper fails any test whose output or failure message contains a VITE_ value from the environment
kind: work
state: done
created: 2026-11-29
project: CS-199
claimed_by: orch-11-CS-1599
---

> **Proposed** from CS-413's fix round, relayed by orch-11 on 2026-11-29 (CS-1598).

Vitest loads `.env.local` into the test process, so any assertion that prints a configuration, or any failure message that includes one, can put a real key into an executor's output and transcript. That happened once in CS-413's round.

## Done when

- A shared test helper sets aside every `VITE_` value from the environment per file, and fails a test whose captured output or failure message contains one of them, naming the variable but never the value.
- It runs in all three Vitest projects through the shared setup, with a canary test that plants a fake value and checks the failure.
- `AGENTS.md`'s testing section says tests use canary values, never the real ones.

## Note (2026-12-05, committed)

Committed into CS-485 on the owner's word, triaging proposals: "Commit all five (Recommended)".
