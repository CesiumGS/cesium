---
id: CS-1645
title: After a lost device, the engine rebuilds its render context on the replacement and keeps suspended the stages that were live with a lifted loop check
kind: work
state: planned
created: 2026-11-29
project: CS-8
needs: [CS-1459]
---

## Done when

- After a lost device, the engine rebuilds its render context on the replacement device.
- Stages that were live with a lifted loop check (section 4.5 of `docs/design/wgsl-input.md`) stay suspended, with `enabled` on custom shaders and styles and `Engine.suspended` saying why.
- CS-602's device-loss tests cover it.

## Notes

From the WGSL restructure's follow-ups (docs/design/wgsl-input.md §13, F5), filed on 2026-11-29 in the IR sweep the owner asked for ("we decided against cesium IR, do a sweep of all open items").

CS-58 needs it before it ships the lift (CS-1537 D).
