---
id: CS-1855
title: The Lab's parity harnesses run on demand as well as continuously, to compare the two for the gallery's interactive pages
kind: work
state: planned
created: 2026-12-04
project: CS-13
needs: [CS-1775]
---

> **Source:** CS-1775's report (2026-12-05), relayed by orch-11. With `requestRender()` gone, on-demand rendering decides by itself when to draw, so the gallery's interactive pages should be compared on demand against continuously.

## Done when

- The Lab's parity harnesses run a page in on-demand mode as well as continuously, and compare the two runs' images for the gallery's interactive pages.
- A page whose on-demand images differ from its continuous ones fails, naming the page and the step.
