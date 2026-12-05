---
id: CS-1927
title: "cesium-runtime's frames crate: time scales and the leap-second table, ported from @cesium/time, with a vector record 2.0's TypeScript is checked against"
kind: work
state: done
created: 2026-12-05
project: CS-1648
needs: [CS-1825]
claimed_by: orch-11-CS-1927
---

> **Source:** CS-1880's design, `docs/design/frames-graph-in-cesium-runtime.md`, section 12.1, relayed by orch-11.

## Done when

- cesium-runtime has a frames crate holding the time scales (TAI, TT, UTC, TDB) and the leap-second table, ported from `@cesium/time`.
- A vector record from the crate checks 2.0's TypeScript conversions, and the frames data tests pass.
- CS-1828 builds IAU 2006/2000A and the EOP in this crate, so the graph and the time side channel share one copy, and the leap-second table has one copy.

## Notes

Item 1 of the note's section 12.1. It is useful under every option of CS-1924: under C its record is what checks 2.0's TypeScript. An open question from the note, for the executor to raise: whether to refuse times past an expired leap-second table.

## Result note

- `cesium-runtime/crates/frames` (`cesium-frames`, over `cesium-math`, no third-party crate): TT, TAI, UTC and TDB (`src/scales.rs`), the leap-second table and IERS's `Leap_Second.dat` reader (`src/leap_seconds.rs`), and ERFA's TDB − TT (`src/erfa/`, with ERFA's license beside it). CS-1828 adds IAU 2006/2000A and Earth orientation in `src/erfa/` and a module of their own.
- The record, `vectors/time.txt`: the built-in leap-second table and 2,431 vectors over 10 functions. Native and WebAssembly agree bit for bit (`scripts/math-vectors.mjs`). `test/runtimeTimeRecord.test.ts` checks `@cesium/time`: bit for bit except TDB − TT, which is within a stated bound because 2.0 takes its sines from JavaScript's `Math`.
- The leap-second table's one copy is the crate's `BUILT_IN` and `BUILT_IN_EXPIRES`. `@cesium/time`'s `leapTable.ts` and its expiry are checked against it, not generated from it.
- Past an expired table, the crate answers, and `is_expired` says so. Whether the graph should refuse there is a question for the owner, sent back with this item's report.
- Review fixes: `LeapSeconds::before_table(&self, utc_ms: f64) -> bool` says an instant is before the table's first step, where the table answers 10 s (real TAI − UTC was about 1.4 s in 1961 and about 9.9 s by the end of 1971, and is undefined before 1961; the record's values are unchanged). `from_iers` also refuses fractional offsets, steps not on a whole UTC day and TAI starts that don't increase (`IersRefusal::FractionalOffset`, `PartialDayStart`, `TaiStartNotIncreasing`). The TDB − TT accuracy (1950 to 2050 only) and SPICE's different TDB − TT (about 10 microseconds) are stated.
