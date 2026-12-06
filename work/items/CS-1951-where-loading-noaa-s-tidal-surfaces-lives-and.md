---
id: CS-1951
title: Where loading NOAA's tidal surfaces lives, and how much of it is public (CS-1745)
kind: decision
state: done
created: 2026-12-05
project: CS-189
decider: owner
answer: "A: loader in @cesium/crs"
answered_at: 2026-12-06T01:50:58Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1745 lets engineering frames use NOAA's VDatum tidal surfaces (MLLW, MLW, MHW, MHHW). Where should the loader that reads the downloaded surfaces live, and which of its pieces are public?

CS-1745 (branch hitld/CS-1745-vdatum-tidal-setup) has setup fetch NOAA's regional VDatum zips as an optional dataset, pinned by SHA-256, stored outside the repository and never re-hosted, as CS-255 decided. A frame takes the surfaces as tidalSurfaces on its definition, built with tidalSurfaces(). Its accuracy is PROJ's and NOAA's figure combined. Checked against NOAA's tide station at The Battery, every datum agrees within 1 cm. As built, the loader that reads the zips (loadTidalSurfaces) is in scripts/tidalData.mjs, which is Node-only and repository-only, yet the package README points users at it. Browser hosts, Dyno included, can't load the surfaces. CS-808 already has reference data read by name through a DataResourceProvider, with a Node path inside the package, which is how PROJ's grids work. The branch also makes four low-level helpers public: parseGtx, sampleGtx, GtxGrid and TIDAL_VERTICAL_CRS. The frame-facing additions (tidalSurfaces on a definition, EngineeringFrame.tidal, tidalSurfaces(), and the TidalSurfaces, TidalOffset and TidalDatum types) are what the item needs.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. A loader in @cesium/crs, helpers internal: Merge CS-1745 with the README's pointer marked interim, then a follow-up moves the loader into @cesium/crs, reading the zips by name through the DataResourceProvider seam with a Node path, so browser hosts and Dyno can load them. parseGtx, sampleGtx, GtxGrid and TIDAL_VERTICAL_CRS become internal.
- B. B. As built: The loader stays a repository script for Node use, and the four helpers stay public.
- C. C. Hold the tidal API: CS-1745 waits for a short design pass on the loader's home and the exports.

Recommended: A. A loader in @cesium/crs, helpers internal. It follows the seam PROJ's grids already use, lets browser hosts use the surfaces, and keeps the public surface to what a frame needs. The frame-facing API can merge now.

If unanswered by 2026-12-12T12:00:00Z: A. A loader in @cesium/crs, helpers internal.

## Answer

The owner, 2026-12-05, through the question tool: "A: loader in @cesium/crs (Recommended)". CS-1745 merges with the README's pointer marked interim; a follow-up moves the loader into @cesium/crs, reading the zips through the DataResourceProvider seam with a Node path; parseGtx, sampleGtx, GtxGrid and TIDAL_VERTICAL_CRS become internal.
