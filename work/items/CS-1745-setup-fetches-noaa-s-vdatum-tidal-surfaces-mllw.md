---
id: CS-1745
title: Setup fetches NOAA's VDatum tidal surfaces (MLLW, MHW and others) as an optional dataset, so engineering frames can use them
kind: work
state: planned
created: 2026-12-04
project: CS-189
---

## Done when

- NOAA's terms for VDatum's grids are read and recorded, with the date read, in `handbook/src/sources.ts` or the data catalog, before anything is fetched. If the terms forbid it, stop and report.
- Setup fetches the surfaces from NOAA to the setup store (outside the repository) as an optional dataset, off by default, with a flag to turn it on. The download is pinned by hash and size, with the stall-based timeout and retries (CS-1728). Nothing is committed or re-hosted.
- Engineering frames on MLLW, MHW and the other tidal datums resolve when the dataset is present, with a stated accuracy from NOAA's published uncertainty, and say "unavailable, run setup with its flag" when it isn't.
- Tests with a small fixture grid, and `npm run test:data` since it's under `packages/crs`.

## Notes

The owner answered CS-255 on 2026-12-04: "Fetch from NOAA in setup".
