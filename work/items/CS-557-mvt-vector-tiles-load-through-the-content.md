---
id: CS-557
title: MVT vector tiles load through the content-source seam
kind: work
state: planned
created: 2026-11-16
project: CS-191
needs: [CS-552, CS-554, CS-261, CS-1334, CS-1643, CS-1755, CS-1796, CS-1798]
touches: [packages/core/src/**]
tier_override: 1
---

Mapbox Vector Tiles (MVT) load as a source through the seam. Related: CS-261 (wide lines, polygons and decals, with vector sources and vector tiles), which draws what this loads.

## Done when

- An `mvt` kind, a `tree` source on the kit over web Mercator or a declared tile matrix set. Its protobuf decodes on Jobs into `FeatureSink` rows, and it overzooms past the server's last level.
- The vector pipeline (CS-261) draws it, draped on terrain.
- A style in the styling language binds to its tags through its schema, through cesium-runtime. Whether to accept MapLibre style JSON as a front end comes back as a question.
- A pick returns the feature's properties and stable ID.
- Tests use recorded tiles, with no outside service.

## Note (2026-11-23)

`docs/design/styling-runtime.md` (section 13). The owner decided the MapLibre question (CS-1169 A): MapLibre expressions now, as a front end lowering to Cesium IR (CS-1170), and whole style documents later (CS-1171). A label that straddles a tile edge appears once through the runtime's label placement, keyed by the feature's key (section 7, CS-1137).

2026-11-24, from CS-258's plan (`docs/superpowers/plans/2026-11-24-vector-drawing.md`, section 4, on CS-258's branch until it merges): MVT styles draw labels and draped fills, so this item needs labels (CS-259) and vector draping (CS-1334).

2026-11-24, the chief of staff's call (reversible), after the owner's word that vector drawing may land in any alpha: MVT stays in alpha.1 and draws lines and draped fills without labels, so this item no longer needs CS-259. Labels on MVT, and the test that a label straddling a tile edge appears once, move to CS-259 (alpha.3, with CS-499).

## Note (2026-11-29, the name)

CS-1170's front end lowers to cesium-runtime's private tree, not to a public Cesium IR (CS-1458, CS-1539).

Needs CS-1643 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: Its style binds to tags through cesium-runtime, which needs the private tree, column evaluator and writers that CS-1643 builds.

## Note (2026-12-04, transcoding in cesium-runtime)

CS-557 now needs CS-1755, the design for transcoding MVT and other sources into 3D Tiles in cesium-runtime (the owner, in alpha.1). That design decides whether 2.0 reads MVT through the transcoder or keeps this item's direct path, so MVT isn't built twice. This item is rescoped to the owner's answer before it starts.

## Note (2026-12-05, CS-1755's answers)

Rescoped by the owner's answers on CS-1755 (CS-1787, the decoded tile): MVT and PMTiles load through the content-source seam as source kinds over cesium-runtime's jobs, drawing the runtime's decoded tiles through the vector seam. The readers are CS-1798 and the client tiler CS-1796. Its done-when is rewritten to this before it starts.
