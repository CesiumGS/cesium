---
id: CS-1846
title: "Merge CS-1775: Engine.requestRender() leaves the public API; every change that shows wakes the render-on-demand loop by itself, except an overlay's fields"
kind: decision
state: planned
created: 2026-12-04
project: CS-13
decider: owner
---

## Question

Merge CS-1775 into main as a partial? Engine.requestRender() is removed (a major bump for @cesium/core and cesium): every change that can show now wakes the loop by itself through dirty flags (a view's revision, a world's changed views, the engine's named revisions), and wake() stays public for an application's own work. Two parts of the done-when remain and keep the item open: Lab parity on demand against continuous rendering, and 'examples still update on demand with no visible lag', which need a Lab harness mode (a follow-up item for CS-13).

Overlays are the one exception, by a call made in review: the engine never modifies a host's overlay object (frozen, sealed and class instances work), and it fingerprints each overlay's count, version, positions array and color every tick; so changing an overlay outside a tick needs engine.wake(), and positions written in place need version++ (Overlay.version is a new optional field). The changeset, the API moves record and the handbook say so. Also: sunDirection, icrfToFixed, moonPosition and moonAxes are now accessors that copy (an in-place write is a type error; the Moon's copy is noted). Reviews: an Opus review (one Important: the item had closed as done; now in progress) and a scoped Opus re-check (one Important from the fix round: accessors on host overlay objects, replaced by the fingerprint above, checked in the diff). Lab parity, models and translucency are identical to the base commit; train UUUU ran the full suite.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it as a partial: requestRender() is gone; the overlay contract above holds; the item stays open for the on-demand Lab comparison once its harness mode lands.
- B. B. Merge, but overlays wake the loop by themselves: A round brings back automatic overlay wakes some other way (for example a setter API on Overlay instead of plain fields), then it merges on green.
- C. C. Hold it: requestRender() stays public until the on-demand Lab comparison exists.

Recommended: A. Merge it as a partial. It removes a call every host had to remember, the one exception is documented and cheap to meet, and the outstanding comparison is a test harness, not engine work.

If unanswered by 2026-12-07T12:00:00Z: C. Hold it.

## Answer

Recorded in the front matter once answered.
