---
id: CS-1563
title: glTF nodes as named parts with overrides, and animation per item on the scene clock
kind: work
state: done
created: 2026-11-29
project: CS-191
claimed_by: orch-11-CS-1563
---

> **Proposal** (CS-686). Source: CS-572's scene-model design, which proposed it as an amendment to CS-556 (now merged), relayed by orch-11 on 2026-11-29.

## Done when

- A glTF file's nodes are named parts of its item, with overrides (show, look, transform) per part.
- glTF animation plays per item on the scene clock.
- Tests for both, and the note on glTF 2.1's draft references (`scene-items.md`) followed when Khronos publishes.

## Note (2026-12-05, committed)

Committed into CS-560 on the owner's word, triaging proposals: "Commit all four (Recommended)".

## Decision (2026-12-05, CS-1889 C)

The owner answered CS-1889 with C: merge with the names as built, but a `ModelAnimation` takes scene-model.md's literal `timeOffset` (scene seconds on the world's scene clock) in place of a settable `time`. There is no read-only `time` either, since scene-model.md items 6 and 8 name only play, pause, a rate and a time offset.

## Not met here (2026-12-05)

The third done-when's note on glTF 2.1's draft references (`scene-items.md`) waits on Khronos publishing glTF 2.1: there is nothing to follow yet. It is CS-556's follow-up, not this branch's. The parts and animations and their tests are done.
