---
id: CS-1711
title: Engine.create compiles what the first frame draws first, and the rest after, so the first frame doesn't wait on every pipeline
kind: work
state: planned
created: 2026-12-01
project: CS-389
---

## Done when

- A written map of which pipelines the first frame draws (the sky, the globe, the default content's kinds) and which wait until later (post stages, effects not on, kinds not yet present), against the code at its base commit.
- `Engine.create` resolves once the first frame's pipelines are ready, and the rest compile after it without blocking a tick. A pipeline that's needed before its compile finishes waits for it by name, and nothing draws wrong or flickers.
- Dyno's coldstart and CS-1702's time-to-first-pixel run measure before and after, with run IDs, in the dev server and the production build. The Lab parity suites match the previous commit.
- GPU safety: nothing changes in the shaders. On a lost device, the later compiles restart with the context (CS-1645).

## Notes

From CS-1702's breakdown (Run 2026-12-01T17-42-53-745Z-mac-apple (CS-1702)): in the production build, the engine and viewer setup is nearly half of the default sample's time to first pixel, essentially one long pipeline round now that CS-764 made it one. The owner, 2026-12-01, chose this among the next startup fixes ("that slow loading is killer, need to get that fixed asap").

Not decided here: the engine's public startup API beyond `Engine.create` resolving earlier; recovery itself (CS-1645).
