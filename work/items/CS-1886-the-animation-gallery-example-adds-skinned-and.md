---
id: CS-1886
title: The animation gallery example adds skinned and morphing glTF models
kind: work
state: planned
created: 2026-12-05
project: CS-628
needs: [CS-1885, CS-278]
---

> **Planned** by the owner on 2026-12-05: "as the animation stuff starts to land, let's be sure to make a gallery example showing it off".

CS-1885 builds an animation gallery example for node animations on the scene clock. CS-278 adds skins, morph targets and `KHR_animation_pointer`. This extends the same example, rather than starting a new one, once CS-278 lands.

## Done when

- The example adds at least one skinned model and one model with morph targets, and, if a public sample uses it, one driven by `KHR_animation_pointer`. Each license is checked and recorded before use; the data is served from the setup store, never committed.
- Many instances of a skinned model play at once, each on its own offset of the scene clock, showing compute skinning into per-instance streams.
- The page still meets the example rules after the change (both themes, 380 px wide, keyboard only, reduced motion, clean console), and its `DESIGN.md` is updated.

## Not decided here

- How skins, morph targets and animation pointers work: CS-278.
