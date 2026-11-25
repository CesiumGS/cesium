---
id: CS-1366
title: The shipped Viewer shows the globe's attributions from every provider
kind: work
state: proposed
created: 2026-11-25
project: CS-191
needs: [CS-810]
---

> **Proposal.** Source: CS-810's scoped check (the imagery and terrain provider seam), relayed by orch-11 on 2026-11-25. Why now: the shipped Viewer reads only ion's attributions (`packages/ui`, `Viewer.ts:1040`, `viewerGlobe.ts:91-117`), so other providers' credits don't show. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- The Viewer shows the globe's attributions from every provider, through the per-tile credits the seam carries (tested with two providers).
