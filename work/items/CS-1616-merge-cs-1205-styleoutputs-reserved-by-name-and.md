---
id: CS-1616
title: Merge CS-1205, StyleOutputs reserved by name and order, with room only for the outputs a draw uses (restated at its tip)
kind: decision
state: done
created: 2026-11-29
project: CS-10
decider: owner
answer: A
answered_at: 2026-11-29T21:28:07.792Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1205 into main? This restates CS-1386 on 2026-11-29 against its tip after its merge round (aba4e2db89), which rebuilt it on CS-1459's WGSL design (CS-1597 A); the earlier text, about a fixed six-float reservation, no longer describes it.

- StyleOutputs' names, types and order (color, opacity, show, size, offset) are reserved, and `test/styleOutputs.test.ts` fails if they change.
- The composition order is style, then custom shader, then engine.
- There is no fixed reservation between the engine's stages: a draw gives named-value room only to the style outputs it uses that cross to the fragment stage. The 16 locations are 9 engine varyings, 4 named slots and 3 built-ins.
- FeatureStyle's error names the property that found no slot.
- Its merge round's check found no Important, and its changeset has the current wording.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. Merge it: It joins the next train; StyleOutputs and the composition order are reserved, with no fixed cost to custom shaders.
- B. Hold it: Nothing merges; the style stage has no reserved names or order.

Recommended: A. Merge it. The merge round's check found no Important, and the reservation now costs a draw only what its style uses.

## Answer

Recorded in the front matter once answered.

The owner answered this text through the question tool on 2026-11-29, before it was filed under its own ID: "Merge it (Recommended)". CS-1386 asked the earlier question and is dropped as superseded.
