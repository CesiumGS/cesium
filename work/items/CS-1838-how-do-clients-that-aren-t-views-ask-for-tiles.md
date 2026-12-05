---
id: CS-1838
title: How do clients that aren't views ask for tiles?
kind: decision
state: done
created: 2026-12-04
project: CS-1648
decider: owner
answer: "A: interest regions (Recommended)."
answered_at: 2026-12-05T07:46:36Z
answered_via: question-tool
answered_by: owner
---

> **Source:** CS-1649's design, `docs/design/tile-pipeline-in-cesium-runtime.md`, section 10.5 (and section 4.3).

## Question

Physics needs full-detail tiles where its bodies are, rays where they go, and heights where they're sampled (CS-672, CS-1741), not where the camera looks. How do these clients ask for tiles?

## Options

- **A. Interest regions** (the note's recommendation): a volume, an error in meters, a class, a weight and a deadline, beside the views, selected through the same policy and budget, pinned while held, and drawn by no view. The session reports whether each is met.
- **B. Extra views:** a non-view client makes a camera and a pixel error, and gets drawn tiles it doesn't draw.
- **C. A separate selection** for physics and queries, with its own budget.

Recommended: A. An error in meters is what a collider or a height needs; B makes them guess a camera, and C splits the budget the owner made one. Today's ray queries (`serveQueries`) become one kind of interest.

## Answer (the owner, 2026-12-05)

"A: interest regions (Recommended)".
