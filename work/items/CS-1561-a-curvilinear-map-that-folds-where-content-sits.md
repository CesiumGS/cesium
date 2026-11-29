---
id: CS-1561
title: "A curvilinear map that folds where content sits is caught: its Jacobian determinant is checked over each draw's bounds"
kind: work
state: planned
created: 2026-11-29
project: CS-17
---

> **Planned** at the owner's word on 2026-11-29 ("we should check that condition 1 thing and either toss an error or warning"). Source: the transform graph's requirement that a curvilinear map be a local diffeomorphism wherever content sits (`docs/design/transform-graph.md`).

Today the engine checks invertibility only on a route down (`route.ts` throws when the Jacobian is singular there). It doesn't check that a map keeps an invertible Jacobian where content sits. A map that folds there draws wrongly, with flipped or undefined normals, and says nothing.

## Done when

- The engine checks the sign and size of each curvilinear step's Jacobian determinant over each draw's bounds, through the interval evaluation the graph already uses for selection bounds.
- A determinant whose interval contains zero, or changes sign, is reported: a warning in `Engine.errors` naming the map and the draw, or a refusal where the map is declared strict. The note says which by default.
- The check costs nothing on ticks where neither the route nor its parameters changed.
- Tests: a bend past a half turn and a lattice that folds are reported, and maps that stay invertible aren't.
