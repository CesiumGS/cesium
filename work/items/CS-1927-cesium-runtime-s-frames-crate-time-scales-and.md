---
id: CS-1927
title: "cesium-runtime's frames crate: time scales and the leap-second table, ported from @cesium/time, with a vector record 2.0's TypeScript is checked against"
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1825]
---

> **Source:** CS-1880's design, `docs/design/frames-graph-in-cesium-runtime.md`, section 12.1, relayed by orch-11.

## Done when

- cesium-runtime has a frames crate holding the time scales (TAI, TT, UTC, TDB) and the leap-second table, ported from `@cesium/time`.
- A vector record from the crate checks 2.0's TypeScript conversions, and the frames data tests pass.
- CS-1828 builds IAU 2006/2000A and the EOP in this crate, so the graph and the time side channel share one copy, and the leap-second table has one copy.

## Notes

Item 1 of the note's section 12.1. It is useful under every option of CS-1924: under C its record is what checks 2.0's TypeScript. An open question from the note, for the executor to raise: whether to refuse times past an expired leap-second table.
