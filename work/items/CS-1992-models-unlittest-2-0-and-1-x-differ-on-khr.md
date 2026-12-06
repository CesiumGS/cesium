---
id: CS-1992
title: "models/UnlitTest: 2.0 and 1.x differ on KHR_materials_unlit past the parity limits, on Apple and NVIDIA alike"
kind: work
state: planned
created: 2026-12-05
project: CS-195
needs: [CS-1991]
---

> **Planned** under the owner's answer to CS-1950 on 2026-12-05, "A: merge, pin red rows (Recommended)": CS-983's Lab verdicts merge, each red row is held at today's value, and each gets its own item to close the gap. Source: orch-11's list after CS-983's replay; the values were measured on that day's Apple results and stay in Dyno's results store.

In Lab's models suite, the UnlitTest row's flipGamma is about 0.073 against the 0.05 limit, and its p95 about 0.33 against 0.2, in both direct and ibl-diffuse. NVIDIA's results show the same, so it is a convention difference between the engines, not GPU noise. CS-1991 holds the row at its ceiling until this closes.

## Done when

- The difference is explained (for example, color space or tone handling of unlit materials, against the KHR_materials_unlit text).
- It is fixed in 2.0, or accepted with a stated reason and the row's limits set from that reason. The row leaves CS-1991's list or its ceiling is reset, in this change.
