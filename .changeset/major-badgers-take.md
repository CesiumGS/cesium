---
"@cesium/core": minor
---

Read USD's B-reps in the browser with the experimental `BrepSource.fromUsd`: it reads NVIDIA's usd-brep BrepArray from a composed stage into the B-rep form, bounded by a content budget, reports the validator's findings on each form, and runs an optional healer, such as the new `toleranceHealer`, on each one. `validateBrep` takes an optional content budget to charge its work to. `fromUsd` requires the stage's `metersPerUnit` (pass USD's fallback, 0.01, when the stage sets none), refuses a missing or invalid value with a `TypeError`, and reports the value it used.
