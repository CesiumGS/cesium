---
id: CS-569
title: Mars is a known body, so a Mars tileset loads on its own ellipsoid instead of refusing
kind: work
state: done
created: 2026-11-17
project: CS-188
claimed_by: orch-11-CS-569
touches: [packages/core/src/scene/Body.ts, packages/frames/src/**, packages/core/src/streaming/**, test/**]
---

Since CS-200 (merged 2026-11-17), a tileset whose `3DTILES_ellipsoid` radii match no known body refuses to load with `TilesetBodyError`, where before it silently used the Earth's ellipsoid. The known bodies are `EARTH` and `MOON` (`src/scene/Body.ts`). So a Mars tileset, like the Cesium Mars tileset on the owner's ion account (kept for second-body testing), now refuses instead of loading wrongly. The owner approved CS-200's merge with this follow-up.

## Done when

- `MARS` is a known body, with its radii from a cited source (the IAU's report on cartographic coordinates and rotational elements, or the tileset's own `3DTILES_ellipsoid`, with the two compared and any difference stated), and `tilesetBody` resolves a Mars tileset to it.
- A Mars tileset loads on Mars's ellipsoid: horizon culling and selection use Mars's radii, as CS-200 made them do for the Moon.
- Where it hangs in the frame tree is stated: a Mars body-fixed reference frame if the frames library can give one, or a refusal that says what's missing, never a silent Earth anchor.
- A test loads a tileset with Mars's radii, and one with radii of no known body still refuses.
- A browser check loads the owner's Mars tileset on a server of the executor's own, never 5190 or 5199, with the ion token from `.env.local` only.

## Status (orch-11, 2026-11-24)

Done on `hitld/CS-569-mars-body`: `MARS` (NAIF 499) with the IAU radii (3,396.19 km, 3,396.19 km and 3,376.20 km, from NAIF's `pck00011.tpc`, which cites the IAU's 2015 report), found by `tilesetBody`; tests that a Mars tileset loads on Mars's ellipsoid and that unknown radii still refuse; `Frames.bodyFixed` refuses Mars by saying the frame tree has no Mars frame or ephemeris. Its `terrainBand` is -11,000 m to 24,000 m: MOLA's extremes (-8,200 m and +21,300 m above the areoid, NASA PDS Geosciences Node) with a margin of about 2.7 km for the areoid's offset from this ellipsoid, which is not cited. It is a margin, not a measured extreme.

The comparison: the Cesium Mars tileset (ion asset 3644333) declares `3DTILES_ellipsoid` with body "Mars" and radii 3,396,190 m, 3,396,190 m and 3,376,200 m. They equal the IAU values to the meter: no difference, and `MARS` uses them.

The browser check, on a dev server of my own on port 4132 under the gpu lock, with a throwaway page that is not committed: the tileset loaded (171 tiles known, 14 loaded after the first 12 s; 5,631 known and 22 loaded after a view 5 km above the equator and another 12 s). It resolves to `MARS` (the body, its ellipsoid and its anchor all `MARS`'s, not the Earth's), and its selection view's ellipsoid is Mars's: it reads a camera 2,000 km and then 5 km above the equator as exactly 2,000,000 m and 5,000 m high, latitude 0°. The only console error is the frame tree's one-time refusal for the Mars anchor (the anchor has no placement, so the view draws it at the render root's origin), plus one 404 for a resource I couldn't name (the page's favicon, most likely). No screenshot was taken or kept. The server is stopped.

After a fresh review (2026-11-24): a view on Mars is lit with the Earth's sun as a placeholder (direction and strength; about 2.3 times too bright), and adding one reports that once (`Engine.errors`, rule `body.placeholderSun`); lighting a view on another body properly is CS-202's (the sun's direction in the body's axes) and CS-1339's ("A view on another body is lit at its own distance from the sun": the strength by distance, and it removes this notice). The crs georeference reader (`parseGeoreference`) and `lineOfSight`'s `DEFAULT_BODIES` still list only the Earth and the Moon, so a 3D Tiles 2.0 georeference on Mars refuses (it needs a Mars geographic CRS), while a `3DTILES_ellipsoid` tileset loads. Rounded radii (3,396.2 km) refuse by design: radii match within 0.01 m per axis. The item's `touches` paths are now in the layout after the move.
