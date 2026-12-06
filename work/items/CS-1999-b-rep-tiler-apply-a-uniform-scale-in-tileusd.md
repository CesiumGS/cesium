---
id: CS-1999
title: "B-rep tiler: apply a uniform scale in tileUsd (scale the form's points, radii and the (u, v) that scale with length)"
kind: work
state: proposed
created: 2026-12-05
project: CS-193
needs: [CS-305]
---

> **Proposed.** Source: CS-305's re-review, relayed by orch-11 on 2026-12-05. Why now: a root `scale 0.01` that converts units is common in USD, and today the tiler skips every b-rep under it, loudly and with a reason, so such a stage makes no tiles. Unblocks: USD stages authored in centimeters. Decider: orchestrator (no API change while the tiler stays internal). Filed 2026-12-05.

## Done when

- `tileUsd` applies a uniform scale on the path to a b-rep: it scales the form's points and radii, and the (u, v) parameters that scale with length, and leaves angles alone.
- A test tiles a stage with a root `scale 0.01` and matches the same stage authored in meters.
- A non-uniform scale is still refused by name.
