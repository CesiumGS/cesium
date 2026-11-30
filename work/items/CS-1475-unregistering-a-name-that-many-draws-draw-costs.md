---
id: CS-1475
title: Unregistering a name that many draws draw costs linear time, not quadratic, in IdentityTable
kind: work
state: dropped
reason: "Done in CS-1606 (picking step 1, E-299, 2026-11-29): identityAt replaces the identity table's rebuild."
created: 2026-11-27
project: CS-191
needs: [CS-1442]
---

> **Planned** from CS-1442's fix round 1, relayed by orch-11 on 2026-11-28. It doesn't block CS-1442's merge.

`IdentityTable.unregister` finds a draw's entry in a name's slot bucket with `indexOf` and removes it with `splice`. When one name is drawn by K draws, for example one element split across many tiles or levels of detail, unloading them all costs time proportional to K squared.

## Done when

- Unregistering is constant or logarithmic time per draw. For example, each draw keeps its position in the bucket and removal swaps with the last entry, or the bucket is a set.
- The pick result for a name drawn by many draws is unchanged: the same stable ID and the same draw chosen.
- **A test:** register one name from thousands of draws, then unregister them all within a time bound that fails on today's code. Picks before and after match.

## Note (2026-11-29, closed by CS-1606)

Done in CS-1606 (picking step 1, merged as E-299): `identityAt` replaces the identity table's rebuild, so unregistering a draw no longer rebuilds what the draw table knows. The cost of removing a draw now grows with the world's live draws; CS-1625 measures it in Dyno.
