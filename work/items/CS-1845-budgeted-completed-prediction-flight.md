---
id: CS-1845
title: "Budgeted completed, prediction: flight destinations as view inputs, deadlines in earliest-deadline-first order, and a velocity prior, measured on a flight with a destination (flight-philadelphia-tokyo)"
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1662]
---

> **Source:** CS-1649's design, `docs/design/tile-pipeline-in-cesium-runtime.md`, section 11.1, item 9, and sections 4.3 and 7.3, with the owner's answers on 2026-12-05. CS-320 is retargeted separately; this item holds what CS-320 doesn't.

## Done when

- `Budgeted` in cesium-runtime's session predicts: flight destinations cross as view inputs (a flight's end camera and arrival time), tiles get deadlines along the predicted motion and are requested in earliest-deadline-first order, and a velocity prior extrapolates the camera.
- Dyno measures it on a flight with a destination (`flight-philadelphia-tokyo`) against `Budgeted` without it: FLIP at 250 ms and 1 s, and time to settle, with run IDs.
