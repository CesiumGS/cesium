---
id: CS-1895
title: "CS-304: what fromUsd assumes when the caller gives no metersPerUnit"
kind: decision
state: planned
created: 2026-12-05
project: CS-193
decider: owner
---

## Question

When a caller doesn't pass metersPerUnit to BrepSource.fromUsd, what should the reader do? When the file omits it, 0.01 (centimeters) is USD's own fallback and right; but when the caller omits the option, the stage's real value is unknown, and today the reader assumes 0.01, so a stage in meters reads 100 times too small with nothing flagging it.

CS-304 (branch hitld/CS-304-brep-from-usd, 934acc10b8), green in train NNNNN. The tolerance scales with the same factor, so a mis-scaled model still validates.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Keep the 0.01 default: Callers that forget the option get USD's centimeter fallback silently.
- B. B. Require metersPerUnit: The caller applies USD's fallback when the file omits it, and UsdBrepResult reports the value used; one more argument for every caller.

Recommended: B. Require metersPerUnit. A forgotten option otherwise scales a model by 100 with nothing to flag it; there are no hosts to keep compatible yet.

If unanswered by 2026-12-08T12:00:00Z: A. Keep the 0.01 default.

## Answer

Recorded in the front matter once answered.
