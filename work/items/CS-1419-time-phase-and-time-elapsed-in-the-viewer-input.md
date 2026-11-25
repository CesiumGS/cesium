---
id: CS-1419
title: time.phase and time.elapsed in the viewer-input declaration, each naming its clock
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1206, CS-1415]
---

> **Planned through CS-1407.** Source: CS-1407's design (`docs/design/ir-composition.md`, section 12), relayed by orch-11 on 2026-11-25. The design is committed by the owner ("yep, lets do that design"). The owner chose the clocks on 2026-11-25: "Both, named, no default".

## Done when

- `time.phase(period, clock)` and `time.elapsed(since, clock)` join CS-1206's viewer-input declaration, each naming `"scene"` or `"engine"` with no default, computed in float64 on the CPU each tick, within the bounds `ir-composition.md` section 9 states.
- An engine-clock input is presentation-only: the split pass never bakes it, and Lab and parity runs freeze that clock (tested).
- Elapsed on the scene clock can be negative after a backward scrub, with its meaning stated and tested.
