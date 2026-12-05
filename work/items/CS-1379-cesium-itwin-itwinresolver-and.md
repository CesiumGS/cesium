---
id: CS-1379
title: "@cesium/itwin: ITwinResolver and resolveITwinIModel leave core"
kind: work
state: planned
created: 2026-11-25
project: CS-191
needs: [CS-269]
---

> **Proposal.** Source: CS-269's report (Cesium ion as a swappable module), relayed by orch-11 on 2026-11-25. Why now: CS-269 moved ion into its own package, @cesium/ion, and core keeps nothing ion-specific. The iTwin resolver is the next source-specific code left in core. Size: small to medium. Decider: owner. Filed 2026-11-25.

## Done when

- `ITwinResolver` and `resolveITwinIModel` move out of core into a package of their own, @cesium/itwin, reached through the umbrella's `./itwin` entry only (as the owner chose for ion on 2026-11-25). It joins the lockstep version group.
- An import-boundary test keeps core free of iTwin-specific code, as CS-269's does for ion.

## Note (2026-12-05, committed)

Committed into CS-621 on the owner's word ("Commit"), triaging waiting proposals. The @cesium/itwin name is published only at alpha.1's release, and its merge comes to the owner.
