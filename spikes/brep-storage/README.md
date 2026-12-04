# B-rep tile storage spike (CS-576)

A decision tool for two of the open questions in [breps-and-geometry-queries.md](../../docs/design/breps-and-geometry-queries.md): store a b-rep's free-form surfaces and curves in tiles as **pre-split rational Bézier patches** (BENTLEY_brep today) or as **NURBS split on the client**, and **read USD's B-reps without building OpenUSD**. The note with the findings and the decision is [brep-tile-storage-spike.md](../../docs/design/brep-tile-storage-spike.md).

Nothing here is part of a package, and it adds no dependency. Nothing downloaded is in the repository: usd-brep's samples and everything setup fetches stay in the store.

## Run it

```sh
# usd-brep's BrepArray samples and schema, at the commit setup pins for SMLib (Apache 2.0),
# into the store (a sparse, blob-less clone; about 4 MB):
D=~/.cesium-bench/brep-storage-spike/usd-brep-3fd5b954
git clone --filter=blob:none --no-checkout --sparse https://github.com/NVIDIA-Omniverse/usd-brep.git $D
git -C $D sparse-checkout set --no-cone '/TestFiles/brep_validator/*.usda' '/TestFiles/brep_validator/coverage_limits/' \
  '/proposals/UsdSolid/' '/source/BREP_USD_DATA/' '/.agents/skills/usd-brep-schema/' '/LICENSE' '/README.md'
git -C $D checkout 3fd5b9548d19aa8c12c29bc9637a96d42a06f8a5

# The deterministic facts (bytes per tile with gzip and Brotli, the samples read, code sizes); no timing:
node spikes/brep-storage/report.mjs          # writes ~/.cesium-bench/brep-storage-spike/report.json

# The measurement, through Dyno (needs npm run setup's OCCT, SMLib and NIST models; takes the gpu lock):
npx @cesium/dyno measure start lab brepStorage --port <your port> --caller <you>

# The tests (hermetic: every model is built in the test):
npx vitest run test/brepStorageSpike.test.ts
```

Opened by hand on your own dev server, `/spikes/brepStorage.html` has a Run button.

## Files

| File                      | What                                                                                                                                                                                                                                                                                                       |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `record.ts`               | Keeps the NURBS each converter gave `BrepBuilder`, beside the form it built, by wrapping the builder's methods while `recordNurbs` runs. No engine change.                                                                                                                                                 |
| `tile.ts`                 | The two storages: `encodeBezier` (BENTLEY_brep as `gltf.ts` writes it) and `encodeNurbs`; `decodeBezier` (the engine's reader) and `decodeNurbs` (the same reader, then the split, its output charged to the content budget first). `formDifference` compares forms array by array.                        |
| `decompose.ts`            | NURBS to Bézier in one pass per row (The NURBS Book, A5.6), so the NURBS arm isn't judged by the engine's knot-at-a-time split.                                                                                                                                                                            |
| `usdBrep.ts`              | USD's `BrepArray` (usd-brep's schema) to the render form, from a stage the subset reader composed: topology, NURBS and analytic surfaces, NURBS, line, circle and ellipse edges, UV trim curves when the file has them, and when it doesn't, each edge projected onto its faces as cubic pieces in (u, v). |
| `usdWrite.ts`             | A form as `BrepArray` text, with or without UV trim curves: SMLib's solids, laid out as usd-brep's writer would, so the USD path is timed on more than usd-brep's small samples.                                                                                                                           |
| `models.ts`               | The models: NIST's four STEP files through OCCT, three SMLib solids, and the USD round trip.                                                                                                                                                                                                               |
| `report.ts`, `report.mjs` | The deterministic report: bytes, the samples, code sizes.                                                                                                                                                                                                                                                  |
| `../brepStorage.ts`       | The Lab page (`dyno lab brepStorage`): bytes, decode and split times, the GPU's time for both decoded forms, and the USD path's read times.                                                                                                                                                                |

## Limits

- **The USD reader** refuses vertex loops, wire edges and point shells, and a loop it can't close. Without UV trim curves it projects edges, which fails where a sphere's seam meridian runs into its pole (the SMLib Dome without UV curves) and where a full-period face doesn't repeat its seam edge (usd-brep's own `coverage_limits/cylinder_without_repeated_edge.usda`). It doesn't run usd-brep's validator rules (extents, radial chains, faceuse pairing): of the validator's 107 deliberately broken files, it refuses 66 and reads 41.
- **The prim's transform and materials** aren't read; the form is in the stage's meters (`metersPerUnit`, USD's default 0.01 when unset).
- **Crate files:** the subset reader reads them, but no BrepArray sample is in crate form, so that path isn't exercised.
- **Hostile input:** the subset reader's work budget bounds parsing and composing; the adapter's loops are bounded by constants, but its projection work isn't charged to a budget yet, and `decodeNurbs` checks only what it reads.
