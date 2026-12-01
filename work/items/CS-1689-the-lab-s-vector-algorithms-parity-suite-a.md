---
id: CS-1689
title: "The Lab's vector-algorithms parity suite: a float64 reference coverage twin and each algorithm's declared bounds"
kind: work
state: proposed
created: 2026-11-30
project: CS-190
needs: [CS-261, CS-1461]
---

**Proposal** (CS-686). Source: CS-1461's design (`docs/design/vector-seam.md`, section 13), filed by the chief of staff from its report. Why now: CS-1461's design rests its algorithm choices on it, and none of its placements has a measurement yet. Rough size: medium, a Lab suite and a reference twin. Decider: the owner. Filed: 2026-11-30.

## Done when

- The Lab's `vector-algorithms` suite draws the same records by each algorithm a kind has and compares each against a float64 reference coverage twin at high resolution, as `docs/design/vector-seam.md` section 10 specifies.
- Each algorithm's declared bounds (section 5) are checked, and a result over its bound fails naming the algorithm, the input and the measured error.
- Its timing half runs in Dyno, with run IDs, so changing algorithms comes with evidence.
