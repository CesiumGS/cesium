---
id: CS-421
title: Every public call can cross a thread
kind: milestone
state: planned
created: 2026-11-14
project: CS-13
outcome: "On the main thread, reads are promises, per-tick snapshots or tracked points, writes are commands, functions the engine runs are modules or self-contained functions, and engine internals are out of the main entry, and content is placed by its declared CRS, with no placement mode."
done_when:
  - "c1: An app reads engine-computed state only from the per-tick snapshot, tracked points or promises; the only synchronous reads that take arbitrary arguments are `toPixel` and `fromPixel`, and the examples render at their parity baselines."
  - "c2: Every public write takes effect without `requestRender()`, and the engine never reads an object after the app has changed it in place."
  - "c3: Every function the engine runs on its own thread (warps, smooth edges, frame resolvers, standing queries, tick compute) is passed as a module by URL or as a self-contained function; a closure passed there is refused in both modes with a diagnostic naming the captured variable, while callbacks that run on the page still take closures."
  - "c4: The main entry exports nothing that can't cross a thread; GPU internals are reachable only through `@cesium/next/gpu`, and the night-sky and translucency examples still run."
  - "c5: Content is placed by its declared CRS's type, with no placement mode: the 3D Tiles draft's `EXT_geospatial_crs` and node `EXT_georeference` are read, and the design globe draws on the warp path."
constraints: [CS-103 c1, CS-104 c2, CS-105 c3, CS-106 c3, CS-107 c4, CS-378 c5, CS-1243 c?, CS-1412 c3, CS-1644 c?]
check: "integration-test test/threadProtocol.test.ts"
---

## Done when

Drafted on 2026-11-15 for the owner's review: the clauses, the check and each constraint's clause are in the front matter.

## Check

To be written with CS-101: every member of api/surface.txt has a kind, every command's arguments structured-clone, and every snapshot read has a section. Run with test/importBoundary.test.ts and the `bench/run.mjs parity` suites at their baselines.

## Shaping questions

- c3's closure refusal (CS-106) waited on Cesium IR. Under the WGSL restructure it waits only on CS-105.

## Notes

Migrated on 2026-11-14 from the milestone "reshape" of CS-13 (its `milestones` list and its items' `milestone` key). Its 5 items are constraints marked `c?` until shaping links each to a clause.

Renamed on 2026-11-14 from "Reshape" to its outcome, since HITLd names milestones by the state they reach, with its `outcome` written.

CS-378 joined this milestone on 2026-11-15, on the owner's answer: placement modes go in the reshaping, once the review approves.

On 2026-11-24, CS-55, CS-56, CS-57, CS-58 and CS-61 joined from CS-417 and CS-418 (alpha.4) under c3, since CS-106 then needed them and alpha.2 already needed them through it. The Health tab showed them as release crossings.

On 2026-11-24, CS-1243 and CS-1245 joined. They were planned outside every release, and the owner asked that no planned work sit outside the release chain.

## Note (2026-11-25, CS-1412)

CS-1412 (uniform literals become FeatureStyle's default) joined under c3, through the owner's CS-1243.

## Note (2026-11-25, CS-1438)

CS-1438 (build or reuse across the old Cesium IR stack) joined beside CS-57 and CS-58, whose naga work it informs, at the owner's word.

## Note (2026-11-26, CS-1438's follow-ups)

CS-1450 (front ends lift naga's IR into the old Cesium IR) joined from CS-1438, beside CS-57 and CS-58, whose approach it changes.

## Note (2026-11-28)

The owner closed CS-55, CS-1407, CS-1413 and CS-1438 without merging, under CS-1458. CS-1459 (the restructure design) takes CS-55's place under c3, and CS-1438 leaves.

## Note (2026-11-29, the board's health)

CS-1459 moves to CS-560 (alpha.1), where CS-1170 needs it. CS-1435 (the workspace split) joins from CS-501: CS-1450, here, needs it, so alpha.2 needs it.

## Note (2026-11-29, CS-56)

CS-56 leaves this milestone's constraints: its round re-homed it to CS-17, and its review dropped the c3 link.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12.5): c3 reads "a module by URL or a self-contained function". CS-57, CS-58 and CS-61 leave c3 for CS-418; CS-1245 and CS-1450 were dropped; CS-1435 moves to CS-1342 (alpha.1), since alpha.1 now needs it through CS-1170 (section 12.6).
