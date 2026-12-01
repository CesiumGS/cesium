---
id: CS-1712
title: Engine.create asks for the adapter and device while its modules load, not after
kind: work
state: done
created: 2026-12-01
project: CS-389
claimed_by: orch-11-CS-1712
---

## Done when

- `Engine.create` (and the Viewer's create) asks for the GPU adapter and device as soon as it starts, while the engine's remaining modules load, instead of after them. On WebGL 2, the context is made the same way.
- No behavior changes: the same adapter and limits, the same errors when there's no GPU, and the device's `lost` handling unchanged.
- Dyno's coldstart and CS-1702's run measure before and after, with run IDs.

## Notes

From CS-1702's breakdown (Run 2026-12-01T17-42-53-745Z-mac-apple (CS-1702)): asking for the adapter and device after module load costs about a tenth of a cold start, and no item cut it. The owner, 2026-12-01, chose it among the next startup fixes.

Not decided here: lazy subsystems (CS-765, CS-1708); compile order (CS-1711).
