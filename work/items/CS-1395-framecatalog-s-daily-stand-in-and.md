---
id: CS-1395
title: frameCatalog's daily stand-in and framesExplorerScenarios' dish-tracks finish under full-suite load
kind: work
state: planned
created: 2026-11-25
project: CS-189
---

> **Planned at the owner's word (2026-11-25, "yes"), after it cost reruns across many merges that day. Proposal text follows.** Source: orch-11's gates, 2026-11-25, relayed by orch-11 on 2026-11-25. Why now: frameCatalog's daily stand-in (120 s) and framesExplorerScenarios' dish-tracks (60 s) timed out on six replays today under full-suite load (load 100 to 200) and pass alone. Their timeouts are set in the tests, so the CLI's --testTimeout can't override them. CS-538 and CS-540 handled similar timeouts. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- Both tests finish within their limits under a full suite on a loaded machine, by doing less work or by reading their limits from one shared setting the gate can raise; neither is quarantined (tested: 10 runs under a full suite).

## Note (2026-12-05, train LLLL)

`test/data/framesExplorerScenarios.test.ts` › dish-tracks failed in train LLLL and also fails on main's tip 421b9a0848 (after 91 s), so it predates the train. The load average was 147 to 166 during that full suite. Same load failure this item covers.
