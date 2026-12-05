---
id: CS-1469
title: "Every public asynchronous call settles: a contract, with fault injection across workers, readbacks and loads"
kind: work
state: planned
created: 2026-11-27
project: CS-191
---

> **Proposal** (CS-686). Source: the chief of staff's review of a host application's findings, asked for by the owner on 2026-11-28 ("do they point to architectural shortcomings we should address?"). Why now: two of the findings were hangs, not errors. CS-1440 is a content worker that fails to load, so its requests never settle. CS-1442 is a pick whose readback callback threw, so its promise never settled. Each was found by a host, not by a test. Size: medium. Decider: the owner (an API contract). Filed: 2026-11-28.

## Done when

- **A stated contract:** every public asynchronous call (picks, loads, readbacks, worker requests, jobs, `Engine.create`) settles. It resolves, rejects, or resolves to undefined with a report in `Engine.errors`, on success, on failure, on cancellation and on teardown. Nothing is left pending.
- **One mechanism enforces it:** a wrapper or a registry of pending operations, so a throw inside a callback, a worker that dies or a device lost settles everything it held. `Engine.destroy` settles what's still pending.
- **Fault injection in tests:** a worker that fails to start or dies mid-request, a readback that throws, a device lost, and teardown during a load. Each test checks that every pending call settles within a bound.
- The API reference states the contract once, and each asynchronous call says how it settles on failure.

## Note (2026-12-05, committed)

Committed into CS-560 (alpha.1) on the owner's word, triaging host-found proposals: "Commit all four (Recommended)".
