---
id: CS-1796
title: "The client tiler in cesium-runtime: a geographic tile tree for untiled sources, clipping with a buffer, simplification per level, and overzoom past a tiled source's last level"
kind: work
state: done
created: 2026-12-04
project: CS-1648
needs: [CS-1795]
claimed_by: orch-11-CS-1796
---

> **Source:** CS-1755's design note, `docs/design/outside-sources-in-cesium-runtime.md`, build item 3, rescoped to the owner's answers on 2026-12-05: CS-1787 (one interface, the decoded tile), CS-1788 (all time data in a side channel; writing tiles to files is a non-goal), CS-1789 (Cesium's vector drafts), CS-1790 (imagery and terrain move in stages), CS-1791 (1.x is the second viewer, after CS-1439), CS-1792 (battle-tested crates, each reviewed for security, readers sandboxed), and the one-pipeline direction (3D Tiles and transcoded sources share selection, cache, budget and request queue).

## Done when

- A geographic tile tree for untiled sources, from 2.0's quadtree as an explicit root, and explicit trees for Web Mercator sources.
- Clipping with a buffer, simplification per level, dropping small features per level, and overzoom past a tiled source's last level.
- Tests on recorded data: tile edges match, features don't vanish between levels, and overzoomed tiles match their parent's clipped content.

## Result (2026-12-05)

Built as `cesium-runtime/crates/tiler` (`cesium-tiler`), with no third-party crate; its README is the account, and `docs/design/outside-sources-in-cesium-runtime.md` section 7.2.1 records where it settles or differs from section 7. `tests/tiler.rs` holds it, on generated data, to: every tile's content equals cutting the whole source there, bit for bit; neighbors hold the same source positions where they overlap and cross their shared edge within 10⁻¹¹ degrees; a feature inside a tile is in one of its children; an overzoomed tile matches its parent's content clipped to its box. Not built here: point thinning per grid cell, writing decoded tiles from a tile's content (the readers', CS-1799 first), and job types.

The index charges what it holds at once, so a city's 600,000 positions build in 115 MiB of the job's 1 GiB and 1.5 million in 289 MiB; its coarse level stays the same across the whole source (an adaptive one is CS-1683's). Simplified rings can cross themselves, clipped rings can run along a tile's edge with no area, and winding is the input's: the README says so for CS-1799's triangulator. The antimeridian isn't handled.

**Deviation:** "tests on recorded data" isn't met. The tests run on seeded generated data, with cases for repeated positions and holes touching their outer ring, because no reader exists yet to hand the tiler a recorded file. Recorded-data tests go with the first reader, CS-1799.
