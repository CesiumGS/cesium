---
id: CS-1577
title: workerGroupPort's message handler validates what it receives (Snyk CWE-20, low)
kind: work
state: planned
created: 2026-11-29
project: CS-12
---

> **Planned** from a Snyk scan of CS-89 (dedicated worker groups), relayed by orch-11 on 2026-11-29. Severity low: CWE-20, "Insufficient postMessage Validation", at `packages/core/src/io/workerGroupPort.ts`, the message handler around line 194.

## Done when

- The handler checks each message's shape (its kind, its fields and their types) before acting on it, and drops and reports anything else, as the thread protocol does for its own messages.
- If the port can only receive from workers the engine itself created, the note says so, and the check stays as defense in depth.
- A test sends a malformed message and sees it dropped and reported.
- Snyk's scan of the file no longer reports it, or the finding is recorded as reviewed with the reason.
