---
id: CS-1714
title: "Dyno opens a tileset sample where it draws: a named place when the sample has one, else framed where its tiles pass the screen-space error"
kind: work
state: planned
created: 2026-12-01
project: CS-199
---

## Done when

- Dyno's sample list (`ION_ASSETS` and the tileset samples, `bench/suite/views/viewerHost.ts`) can name a starting place per sample (a camera position, heading and pitch, in a named reference frame). New York City buildings gets one at street level, and the others that need one get one too.
- A tileset sample without a place opens framed where its tiles draw: it fits the view to the tileset, then moves in until the root's children pass the screen-space error, so the first frame requests tiles. A test covers a tileset whose root alone is under the error from the fitted distance.
- NYC buildings, as the owner opens it (`#/viewer?asset=75343`), draws buildings with no zoom, and CS-1702's time-to-first-pixel run measures it before and after, with run IDs.
- Checked on the executor's own server, never 5190, with no token visible.

## Notes

From CS-1702: NYC buildings opened framed from about 86 km, where all 6,245 tiles are under the screen-space error, so it requested no tile in 20 s, which is probably the owner's black screen. Asked how Dyno should frame a tileset on open, the owner chose "Both": a place where a sample names one, else framed where its tiles draw.

Not decided here: the engine's own `frame`/fly-to behavior for hosts; tile selection (CS-1662).
