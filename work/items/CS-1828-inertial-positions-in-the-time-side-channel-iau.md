---
id: CS-1828
title: "Inertial positions in the time side channel: IAU 2006/2000A in cesium-runtime with embedded Earth orientation and leap seconds, refreshed at each runtime release"
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1824, CS-1804, CS-1825]
---

> **Source:** CS-1783's design, `docs/design/cesium-runtime-shared-math.md`, section 12, with the owner's answers on 2026-12-05.

## Done when

- The time side channel's evaluator converts CZML's inertial positions by IAU 2006/2000A, ported from @cesium/frames (CS-1824).
- Earth orientation, leap seconds and the series are embedded in the runtime and refreshed at each runtime release; each result states the snapshot it used and its accuracy, and times past the snapshot's predictions are refused by name.
- Tests compare the runtime's conversions with @cesium/frames' at chosen times.
