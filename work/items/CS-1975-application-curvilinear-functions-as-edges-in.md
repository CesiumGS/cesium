---
id: CS-1975
title: Application curvilinear functions as edges in cesium-runtime's reference-frame graph, with Jacobians, accuracy and capped Newton inverses
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1974, CS-59, CS-1929, CS-1932, CS-1926]
---

> **Source:** CS-1935's design, `docs/design/application-curvilinear-functions.md`, section 14.1, item 2. Under CS-1926 A.

## Done when

- Application curvilinear functions are edges in cesium-runtime's reference-frame graph, evaluated through the style tree with their Jacobians and accuracy.
- Inverses use Newton's method with a constant iteration cap.
- Refusals name the node index.
