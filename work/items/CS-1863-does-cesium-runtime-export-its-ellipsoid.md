---
id: CS-1863
title: "Does cesium-runtime export its ellipsoid conversions as a job type now, or with the first job that needs them?"
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "With CS-1795 (Recommended): no math job type or payload yet; CS-1795 and CS-1796 add exactly what their jobs need, so no format is committed before a job uses it"
answered_at: 2026-12-05T08:20:00Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1825 builds cesium-runtime's math crate. A payload format is a public, versioned commitment (CS-1779), so a one-way door: should the runtime add a job type and a C export for its ellipsoid conversions now, or should CS-1795 (the source framework) and then CS-1796 (the client tiler) add them with the payloads that first need them? Source: CS-1825's review, relayed by orch-11.

## Options

- With CS-1795: no payload format before a job needs it (recommended).
- Export now: a math job type and C export, so hosts can call the conversions directly.

## Answer (the owner, 2026-12-05)

"With CS-1795 (Recommended)".
