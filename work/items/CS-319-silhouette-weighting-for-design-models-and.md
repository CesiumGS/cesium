---
id: CS-319
title: Silhouette weighting for design models, and pixel coverage as tile importance
kind: work
state: planned
created: 2026-11-13
project: CS-194
needs: [CS-1662]
---

## Done when

Design models' silhouettes weigh in selection, and pixels covered per tile from the depth pyramid become its importance.

Detail: `docs/design/tile-selection-and-memory.md`, "Visual quality signals beyond geometric error".

## Note (2026-12-05, CS-1649's design)

Built in cesium-runtime's session (CS-1843) as benefit terms. Coverage is measured by the engine and crosses in the tick's feedback (the design's section 4.2).

Needs CS-1662 (`Budgeted` as built in the session). Source: `docs/design/tile-pipeline-in-cesium-runtime.md`, section 11.2.
