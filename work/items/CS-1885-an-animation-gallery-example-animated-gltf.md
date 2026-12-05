---
id: CS-1885
title: "An animation gallery example: animated glTF models on the scene clock, with play, pause, scrub and rate"
kind: work
state: planned
created: 2026-12-05
project: CS-628
needs: [CS-1563]
---

> **Planned** by the owner on 2026-12-05: "as the animation stuff starts to land, let's be sure to make a gallery example showing it off".

CS-1563 makes a glTF file's nodes named parts with overrides, and plays its animations per item on the scene clock. No example shows that yet. This is the first stage of an animation example that grows as the animation work lands; CS-1886 adds skinned and morphing models after CS-278.

## Done when

- A gallery example places one or more public glTF models with node animations (for example from the Khronos glTF sample assets) on the globe. Each model's license allows redistribution and is checked and recorded before use. The data is served from the setup store, never committed (`AGENTS.md`).
- Controls play, pause and scrub the scene clock and set its rate, and every animated model follows the one clock. A list picks a model's animation, and shows its named parts; overriding a part (hiding it, or moving it by hand) shows that overrides and animation work together.
- The page draws only while something moves: with the clock paused and nothing changing, it stops drawing (the on-demand loop that replaced `requestRender`, CS-1775).
- The page follows the example rules: its `DESIGN.md`, a UX review on the real page, both themes, 380 px wide, keyboard only, reduced motion (animations start paused) and a clean console. It uses the public API only; anything it has to reach past is recorded for the API review.

## Not decided here

- How glTF animation, parts and overrides work: CS-1563, and CS-278 for skins and morph targets.
- Which models: chosen when the item starts, from those with clear licenses.
