---
id: CS-1395
title: frameCatalog's daily stand-in and framesExplorerScenarios' dish-tracks finish under full-suite load
kind: work
state: proposed
created: 2026-11-25
project: CS-189
---

> **Proposal.** Source: orch-11's gates, 2026-11-25, relayed by orch-11 on 2026-11-25. Why now: frameCatalog's daily stand-in (120 s) and framesExplorerScenarios' dish-tracks (60 s) timed out on six replays today under full-suite load (load 100 to 200) and pass alone. Their timeouts are set in the tests, so the CLI's --testTimeout can't override them. CS-538 and CS-540 handled similar timeouts. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- Both tests finish within their limits under a full suite on a loaded machine, by doing less work or by reading their limits from one shared setting the gate can raise; neither is quarantined (tested: 10 runs under a full suite).
