---
id: CS-1986
title: NOAA's tidal surfaces load in @cesium/crs through the DataResourceProvider seam, for browsers and Dyno; the GTX helpers become internal
kind: work
state: planned
created: 2026-12-05
project: CS-189
needs: [CS-1745, CS-1951]
---

> **Source:** the owner's answer to CS-1951, 2026-12-05: "A: loader in @cesium/crs". CS-1745 merges with the package README's pointer to `scripts/tidalData.mjs` marked interim; this item moves the loader.

## Done when

- `@cesium/crs` loads NOAA's VDatum tidal surfaces from the downloaded zips by name, through the `DataResourceProvider` seam that PROJ's grids use, with a Node path, so browser hosts and Dyno can load them.
- `parseGtx`, `sampleGtx`, `GtxGrid` and `TIDAL_VERTICAL_CRS` are internal, and `api/surface.txt` shows only what a frame needs.
- The README's interim pointer is gone, and the surfaces still agree with NOAA's station at The Battery within 1 cm.
- The zips stay outside the repository and are never re-hosted (CS-255).
