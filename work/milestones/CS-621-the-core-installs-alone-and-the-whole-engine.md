---
id: CS-621
title: The core installs alone, and the whole engine installs from one umbrella package
kind: milestone
state: planned
created: 2026-11-17
project: CS-615
outcome: A host installs only the core, or the whole engine through `cesium@2`, with every package at one version.
done_when:
  - "c1: An embedding app installs @cesium/core alone and builds, checked by an install and bundle test, using the package names and map 2.0 settled."
  - "c2: The whole engine installs from cesium@2, with every package at one version, and pages without a build step load its browser ES modules."
  - "c3: Core's public entry holds only public API: adapters and internals sit in the packages the map gives them, shared utilities in their own internal package, PROJ behind its own seam, and Open CASCADE outside every published package."
  - "c4: Engine, World and View end their children through dispose(), every disposable has Symbol.dispose, and no table outlives what it's keyed by."
  - "c5: Packed sets install without per-package overrides and list their licenses, and worker assets survive Vite's pre-bundling, or hosts get a tested recipe."
constraints: [CS-618 c1, CS-616 c1, CS-617 c1, CS-834 c1, CS-1697 c2, CS-1699 c2, CS-363 c2, CS-977 c3, CS-1001 c3, CS-882 c3, CS-1674 c3, CS-310 c3, CS-943 c3, CS-978 c4, CS-1511 c4, CS-1446 c5, CS-1445 c5, CS-932 c2, CS-1707 c5, CS-1775 c3, CS-1487 c3, CS-1471 c5, CS-1444 c2, CS-949 c5, CS-1053 c3, CS-1229 c2, CS-1308 c5, CS-1074 c5, CS-1379 c3, CS-1819 c2, CS-1868 c5, CS-1869 c5, CS-1870 c5, CS-1871 c5, CS-1872 c5, CS-1873 c5, CS-1966 c4, CS-1967 c4]
check: "integration-test a fresh Vite app that installs @cesium/core alone from a packed set, then cesium@2, and builds and draws with each"
---

## Done when

Drafted on 2026-12-04 for the owner's review, while the owner shaped alpha.1's milestones in session. The clauses, the check and each constraint's clause are in the front matter.

## Notes

From the owner's release planning on 2026-11-17 (`docs/decisions/2026-11-17-release-plan-and-parity.md`). Release: alpha.1. Its items are constraints marked `c?` until shaping links each to a clause.

CS-310 (the OCCT license check) joined on 2026-11-17 (owner): packages can't split until it's known whether OCCT can ship.

CS-834 (the package and seam map) and CS-835 (the move to it) joined on 2026-11-21, on the owner's word.

CS-882 (PROJ behind a coordinate-operations seam) joined on 2026-11-21, from CS-834's package map.

CS-835 (the move into packages) moved to CS-614 on 2026-11-21, which breaks a loop between the two milestones. The package split here then follows the move.

## Note (2026-11-25, CS-1445)

CS-1445 (worker assets survive Vite's pre-bundling, or a tested recipe) joined at the owner's word, from a host application's report.

## Note (2026-11-26)

CS-1446 (packed sets install like a published release, through a local registry) joined at the owner's word.

CS-1511 joined on 2026-11-29: each was planned in no milestone, and the owner asked that every one go into the milestone it serves.

## Note (2026-12-04, Health)

Joined on 2026-12-04, from the Health view's "planned work in no milestone", by the owner's 2026-11-29 rule that every planned item goes into the milestone it serves.
