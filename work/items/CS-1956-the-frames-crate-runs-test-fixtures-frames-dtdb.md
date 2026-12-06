---
id: CS-1956
title: The frames crate runs test/fixtures/frames/dtdb.json, and a fixture compares its from_iers with 2.0's fromIers
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1927]
---

> **Source:** CS-1927's report, relayed by orch-11 on 2026-12-05. The crate's `from_iers` and 2.0's `fromIers` now differ (the crate refuses tables its conversions can't use).

## Done when

- The crate's tests run `test/fixtures/frames/dtdb.json` (`docs/design/frames-graph-in-cesium-runtime.md`, section 7.1).
- A shared fixture compares the crate's `from_iers` with 2.0's `fromIers`, and the difference is either removed or stated as intended.
