---
id: CS-1416
title: "Cesium IR 0.2: abstract rates and declared output rates"
kind: work
state: planned
created: 2026-11-25
project: CS-10
needs: [CS-1407, CS-1208]
---

> **Planned through CS-1407.** Source: CS-1407's design (`docs/design/ir-composition.md`, section 12), relayed by orch-11 on 2026-11-25. The design is committed by the owner ("yep, lets do that design").

## Done when

- Cesium IR 0.2 has abstract rates (uniform, per feature, per element, per sample) and declared output rates, as `ir-composition.md` defines them; `ir/rates.ts`'s vertex and fragment become one viewer's mapping.
- The conformance vectors (CS-1208) cover the new rates, and the reader refuses an undeclared output rate by name.
