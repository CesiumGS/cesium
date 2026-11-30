---
id: CS-1621
title: "A subdivision gallery example: public subdivision models, a level slider, and the cage against the limit surface"
kind: work
state: planned
created: 2026-11-29
project: CS-628
needs: [CS-312]
---

> **Planned** by the owner on 2026-11-29: "do we have a ticket filed for a subd gallery example? i'm sure there are some fun public subd models we can render", then "file the subd gallery example".

Subdivision surfaces arrive through CS-312, on OpenSubdiv in WebAssembly, loaded lazily (the owner's CS-1242 answer). No example shows them yet.

## Done when

- A gallery example renders one or two public subdivision models whose licenses allow redistribution, each license checked and recorded before use. The data is served from the setup store, never committed (`AGENTS.md`).
- A control sets the subdivision level, and a view compares the control cage with the limit surface.
- The page follows the example rules: its `DESIGN.md`, a UX review on the real page, both themes, 380 px wide, keyboard only, reduced motion and a clean console.
- OpenSubdiv loads only when the example draws a subdivision surface, and `checkBundle` shows it only in a lazy chunk.

## Not decided here

- How subdivision surfaces are converted, queried and drawn: CS-312, with CS-1306 and CS-1307.
- Which models: chosen when the item starts, from those with clear licenses (OpenSubdiv's regression shapes, or openly licensed character and product models).
