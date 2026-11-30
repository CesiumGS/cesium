---
id: CS-1248
title: The engine's default look turns shadows and ambient occlusion on, with parity, bench and tests pinning their looks
kind: work
state: dropped
reason: "The owner answered B on CS-1246 (2026-11-30, \"Off by default\"): the bare engine keeps shadows and ambient occlusion off, so they are not turned on."
created: 2026-11-24
project: CS-8
needs: [CS-1246, CS-23, CS-121, CS-202]
---

> **Proposal.** Source: CS-29's report (the Viewer's defaults migrated), relayed by orch-11 (2026-11-24). Why now: contingent on the owner's answer to CS-1246; it stays proposed until then. Size: medium; 14 tests in 7 files, and about 30 parity, bench, example and handbook pages. Decider: owner. Filed 2026-11-24.

## Done when

- `View.ts` defaults shadows and ambient occlusion to on, matching the profile catalog.
- Every parity, bench, example and handbook page that creates a view with no look pins the look it measures, and the 14 tests that assumed off are updated.
- The Viewer's two overrides are removed, which finishes CS-29.

## Note (2026-11-28)

CS-55 closed without merging (the owner, 2026-11-28). This item now waits on CS-1459, which gives it its disposition under CS-1458.

## Note (2026-11-29, the WGSL restructure)

Kept by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12). Its need on CS-1459, which came only through CS-55, is dropped.
