---
id: CS-1189
title: Other seams adopt the shared trust boundary
kind: work
state: planned
created: 2026-11-23
project: CS-191
needs: [CS-1188, CS-1512]
---

> **Proposal.** Source: the owner, 2026-11-24: "our other seams will no doubt need to take this same trust approach, so perhaps there's some code to be refactored out and shared". Why now: once CS-1188 lands, every seam that takes values from registered code (content kinds, asset resolvers, jobs, renderer extensions) should get the same three guarantees from the same code instead of its own checks. Size: medium; one change per seam. Decider: owner. Filed 2026-11-24.

## Done when

- Each seam that takes values from host-registered code is listed, with its inlets.
- The list names `sinks.draws` and `SourceHost.fetch`, which CS-1188's review (2026-11-24) left outside its boundary.
- Each one routes its inlets through CS-1188's boundary module, with a schema table of its own, and its tests check I1 to I3.
- What can't adopt it is named, with the reason.
- It follows CS-1049 (one lifetime and boundary design): `sinks.draws` becomes a frozen capability object, not a Proxy over the live World. Today the Proxy hands back any world property that isn't a function (`content.ts`, about lines 861-864), so a source can reach `World.items`, then an item's content, its content source and that source's host. A render feature's `addMesh` goes through the boundary too.
- GltfSource's host becomes a real `#host` field. Today it is private to TypeScript only.

Added 2026-11-25 from CS-556's scoped check and the boundary review.

## Note (2026-11-29, CS-1049 row 4)

CS-1049's design (Appendix D, row 4) amends this item: the draw sink becomes a frozen capability, `acceleration` moves to `TilesetHost`, and engine writers go on the grant. The render feature context goes through CS-1188's boundary. `fetch`, `clock` and `resident` become outlets, and `jobs.submit` returns a frozen handle. CS-102 records the change to `@experimental` `SourceHost`. It follows CS-1512 (row 5); plan it then.

## Note (2026-11-29, from CS-1517)

This item also takes the resolver inlet: the result of `AssetResolver.resolve` passes through the trust boundary here. CS-1517 dropped a separate item for it.

## Note (2026-12-05, from CS-1512)

CS-1512's review (M2): this item should name the exact PENDING entries in the trust-boundary byte budgets (CS-1512's annotations on the schema) that it must clear, so finishing it removes them by name.

## Note (2026-12-05, committed)

Committed into CS-1158 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
