---
id: CS-1948
title: "After a lost device, the engine's content draws again: tilesets and the Globe restart in place on the replacement, and the Viewer remakes its worlds"
kind: work
state: planned
created: 2026-12-05
project: CS-8
needs: [CS-1645, CS-1937]
---

> **Source:** CS-1937, answered B by the owner on 2026-12-05, from CS-1645's rebuild after a lost GPU device.

## Done when

- After a lost device and a successful rebuild (CS-1645), tilesets and the Globe made before the loss restart in place on the replacement device, drawn and picked again with no host action.
- Host meshes are dropped and named in `Engine.suspended` (or the context-restored event's detail, CS-1936 B), and the host adds them again.
- The Viewer in `packages/ui` remakes its own worlds, so a Viewer page draws again after one loss.
- Tests on `test/fakeGpu.ts` lose the device mid-tick and check what draws after the rebuild; a second loss within 60 s still stops recovery.
- Lab parity after a simulated loss matches a fresh start.
- The handbook tab that describes device loss says what the engine restores and what the host does.
