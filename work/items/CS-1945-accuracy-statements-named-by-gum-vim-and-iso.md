---
id: CS-1945
title: "Accuracy statements named by GUM/VIM and ISO 19157: what Confidence's levels mean (per axis or radial, coverage factor), before the public API review fixes the names"
kind: work
state: done
created: 2026-12-05
project: CS-189
claimed_by: orch-11-CS-1945
---

> **Source:** the owner, 2026-12-05, asked: "are there any other places in our overall design where we've reinvented something that an open standard would apply to and replace/make better?" A survey of the design notes found this case, and the owner asked for it to be filed ("let's export 5 and 6, too").

## Done when

- A short note says what each of `Confidence`'s levels (`"1σ" | "95%" | "max"`, `packages/frames/src/frameAccuracy.ts`) means in the terms of JCGM 100 (GUM) and JCGM 200 (VIM): standard uncertainty, expanded uncertainty with its coverage factor and probability, and whether a value is per axis, radial (2D) or spherical (3D). `"max"` (a worst-case bound, which GUM doesn't cover) keeps a name of our own, stated as such.
- It maps the engine's accuracy statements (frames, `GeometryAccuracy`, "bound plus sigma" from `docs/design/geometry-through-placement-review.md`) onto ISO 19157's named data-quality measures where one fits, such as CE90 and LE90 (CS-245), with sources dated.
- Where the public names change, it proposes the new names for CS-102's review, with options and a recommendation for the owner. It renames nothing itself.

## Follow-up for the main session to file

- kind work, project CS-189: "pointAccuracy's unreliable-rotation path over-states the 95% total by √3" (`packages/frames/src/pointAccuracy.ts:341` and `659-668` multiply the RMS sum by the per-axis 2.7955; see section 2 of the note).
