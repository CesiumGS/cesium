---
id: CS-1932
title: Built-in curvilinear kinds as non-rigid edges in cesium-runtime's graph, evaluated on the CPU with their Jacobians, checked against 2.0's transform-graph CPU forms
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1929, CS-1827, CS-1926]
---

> **Source:** CS-1880's design, `docs/design/frames-graph-in-cesium-runtime.md`, section 12.1, relayed by orch-11.

## Done when

- The built-in curvilinear kinds are non-rigid edges in cesium-runtime's graph, evaluated on the CPU with their Jacobians and accuracy.
- A route returns an application function's edge as a step for its viewer.
- They are checked against 2.0's transform-graph CPU forms.

## Notes

Item 6. CS-1926 was answered A on 2026-12-06. Under it, the done-when's second bullet (a route returns an application function's edge as a step for its viewer) holds only until application functions become runtime edges, when the runtime evaluates that edge itself. Its hand-written forms are the built-ins' reference.
