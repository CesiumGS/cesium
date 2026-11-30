---
id: CS-1236
title: Remove spikes/core-ir
kind: work
state: proposed
created: 2026-11-24
project: CS-17
needs: [CS-56]
---

> **Proposal.** Source: CS-56's review, relayed by orch-11 (2026-11-24). Why now: the spike's work has moved into the IR, and the old copy invites drift. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- `spikes/core-ir` is gone, nothing imports it, and the suite passes.

## Note (2026-11-29, the WGSL restructure)

Re-homed from CS-10 to CS-17 on 2026-11-29 by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12): it is route-compiler work, and the route compiler keeps its private TypeScript IR (CS-1535 C).
