---
id: CS-1847
title: "Interest regions: non-view clients ask the session for tiles by volume and an error in meters; today's ray queries move onto them; CS-672's physics region of interest uses them"
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1662, CS-1838, CS-672]
---

> **Source:** CS-1649's design, `docs/design/tile-pipeline-in-cesium-runtime.md`, section 11.1, item 10, and section 4.3, with the owner's answer on CS-1838 ("A: interest regions").

## Done when

- A non-view client asks cesium-runtime's session for tiles with an interest region: a volume, an error in meters, a class, a weight and a deadline, beside the views. The session selects for it through the same policy and budget, pins its tiles while it is held, draws nothing for it, and reports whether it is met.
- Today's ray queries (`serveQueries`, for `sampleHeightMostDetailed`) move onto interest regions.
- CS-672's physics region of interest uses them.
- Dyno measures the time until an interest region away from the camera is resident at its error (CS-1741's rockfall scene), with run IDs.
