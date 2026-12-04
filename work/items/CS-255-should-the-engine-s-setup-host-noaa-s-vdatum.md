---
id: CS-255
title: Should the engine's setup host NOAA's VDatum surfaces (MLLW, MHW)?
kind: decision
state: done
created: 2026-11-13
project: CS-189
decider: owner
answer: "Fetch from NOAA in setup (Recommended): An optional setup dataset downloaded from NOAA to each machine, like PROJ's grids; terms checked first (likely US public domain); nothing re-hosted by us."
answered_at: 2026-12-04T20:47:06Z
answered_via: question-tool
answered_by: owner
---

## Question

NOAA's tidal surfaces are not in PROJ-data, so 4b reports them as unavailable. It blocks nothing. Source: `docs/design/bodies-frames-and-engineering-coordinates.md`, "Held for the owner, still open"; `docs/superpowers/plans/2026-11-07-frames-4b-placement-and-geoids.md`.

## Options and recommendation

- **Self-host** them, with their terms checked.
- **Leave them unavailable,** as today.

The source makes no recommendation.

## Answer

Fetch from NOAA in setup, in the front matter.
