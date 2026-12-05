# Decoded tiles: three ways in (CS-1794)

A decision tool for CS-1787: every viewer takes cesium-runtime's decoded tile, a glTF-shaped tile in buffers with a float64 origin. Is reading it in place the fastest way into 2.0? The spike decodes recorded MVT tiles and a large GeoJSON file three ways, checks that they produce the same tiles, and measures each way's decode time, memory and records built in Dyno.

1. **In place.** A Rust reader built to WebAssembly decodes into a decoded tile in its memory, and the page reads it as typed-array views. A variant copies each buffer out, as a worker must before transferring it when the module's memory isn't shared (cesium-runtime's job types share none).
2. **glb round trip.** The reader's tile packed as a glb by a minimal writer, then 2.0's own glTF parse (`parseGltf`), as content takes a tile today.
3. **TypeScript decoder.** MVT's protobuf or GeoJSON's `JSON.parse` into the same decoded tile, with JavaScript strings for string columns.

Nothing here ships: the readers, the writer and the decoder are throwaway. The reader is a Cargo workspace of its own, outside cesium-runtime's, and adds nothing to any `Cargo.toml`, `Cargo.lock` or `package.json` outside this folder. Nothing fetched or built is in the repository: it all stays in the spike's store, `~/.cesium-bench/tile-decode-spike` (or `TILE_DECODE_SPIKE_DIR`).

## Run it

```sh
node spikes/tile-decode/fetch.mjs     # the inputs, into the store (about 47 MB)
node spikes/tile-decode/build.mjs     # the reader, for wasm32-unknown-unknown, into the store
node spikes/tile-decode/check.mjs     # the three ways compared on every input (Node; no timing)

# The measurement, through Dyno: the spike's own server, then the Lab harness against it.
node spikes/tile-decode/serve.mjs --port <your port> &
npx @cesium/dyno measure start lab tileDecode --url http://127.0.0.1:<your port> --caller <you>
```

Opened by hand on that server, `/spikes/tileDecode.html` has a Run button.

## Inputs

- **MVT:** 22 tiles around one city center (sixteen at zoom 14, one at each of zooms 6, 8 and 10 to 13), about 6.7 MB, from OpenFreeMap's public instance at the planet build `20261122_124456_pt`. OpenStreetMap data under the ODbL 1.0, in the OpenMapTiles schema; attribution "OpenFreeMap © OpenMapTiles Data from OpenStreetMap". Read 2026-12-05.
- **GeoJSON:** Natural Earth's 1:10m admin-1 states and provinces (`ne_10m_admin_1_states_provinces.geojson`, about 41 MB) from nvkelso/natural-earth-vector at commit `ca96624a`. Public domain. Read 2026-12-05.

`data/sources.json` in the store records the same.

## The decoded tile here

Per source layer, a property table (float64 columns with NaN for no value, or UTF-8 string columns with UINT32 offsets) and up to three primitives: points (glTF mode 0), lines as a segment list (mode 1) and triangles (mode 4), each with float32 positions relative to the origin, UINT32 indices and a feature ID per vertex. An MVT tile's positions are Web Mercator meters from the tile's center; the GeoJSON file is read as one tile, in degrees from (0, 0). The glb carries the same buffers: a node per primitive with the origin as its translation, `_FEATURE_ID_0`, and the tables in `EXT_structural_metadata`.

It is simpler than CS-1789's vector drafts: lines are segment lists rather than `LINE_STRIP` with primitive restart (2.0's parse doesn't read restart), polygons carry no `EXT_mesh_polygon` outlines, and there's no float64 source column. All three ways build the same structure, so the comparison holds.

## Results (Dyno run `2026-12-05T07-37-19-104Z-apple-metal-3`, 2026-12-05)

One Lab run through `dyno measure` (handle `m-2026-12-05T07-36-23-871Z-7a8c`), on an Apple M2 laptop in headless Edge, under Dyno's default quiet bars: 15 timed repetitions over the 22 MVT tiles and 7 over the GeoJSON file, after warm-up, in rotating order. The values stay in Dyno's store; here are ratios and words. It is one run on one machine, so read small ratios (a few percent) as noise.

**Same tiles.** All three ways produce the same tiles on all 23 inputs, in Node (`check.mjs`) and again on the page:

- The origin, every layer's features and every property value agree.
- So does every drawn vertex and feature ID.
- The glb round trip leaves out only the point primitives (116 across the MVT tiles), which 2.0's parse doesn't draw yet.
- The TypeScript decoder's earcut 3.0.2 triangulates some polygons differently from the earcut crate, over the same vertices.
  - On the MVT tiles, per feature, the triangle counts differ by up to 47 and the areas agree to better than a ten-millionth.
  - On the GeoJSON file, 24 of 4,596 features differ in area by more than a millionth, the largest by about two parts in ten thousand. These are polygons that the two earcut versions cut differently, not a difference in the decoded data.

**Decode time** (the median, as a multiple of reading in place):

| Way                        | MVT, 22 tiles     | GeoJSON, 41 MB    |
| -------------------------- | ----------------- | ----------------- |
| In place                   | 1 (tied)          | 1 (tied)          |
| In place, then copied out  | about 1.04 (tied) | about 1.01 (tied) |
| TypeScript decoder         | about 2.0         | about 1.4         |
| glb round trip (2.0 parse) | about 6.5         | about 3.0         |

Reading the decoded tile in place is tied with copying the buffers out for a transfer (the difference, 0.5 to 4 percent, is within noise), and both are the fastest of the ways on both inputs, ahead of the TypeScript decoder and the glb round trip. The glb round trip is the slowest by far: packing the glb and parsing it again costs more than decoding the source.

**Records built.**

- In place, the page builds no JavaScript values for properties: columns stay as typed arrays over the module's memory.
- The glb round trip builds one JavaScript value per property per feature: about 25 per feature on the MVT tiles and 121 (every column) on the GeoJSON file. 2.0's parse also unwelds triangles without normals, so it holds about 1.8 times the vertices on the MVT tiles and about 3 times on the GeoJSON file.
- The TypeScript decoder builds about 23 and 91 property values per feature, as JavaScript numbers and strings.

**Memory.**

- In place, the decoded tile stays in the module's memory.
  - On the MVT tiles, the module grew by about 1.4 times the bytes the tiles hold.
  - On the GeoJSON file, it grew by about 5.6 times, mostly the GeoJSON parse's working memory, which a WebAssembly memory never gives back. Every way that runs the reader shares that growth.
- Copying out moves the same bytes into JavaScript.
- The glb round trip holds about 1.2 times (MVT) and 1.9 times (GeoJSON) the in-place bytes in JavaScript buffers.
- The TypeScript decoder's buffers come to about 0.8 to 0.9 times, but its string columns are JavaScript strings that those bytes don't count.

The JavaScript heap figures (`performance.memory` before and after, with gc) came out negative for some ways, so they are noise at this size and aren't used here.

**For CS-1787:** the measurement supports the decoded tile read in place as the way into 2.0. Nothing faster turned up, and copying out for a worker's transfer costs little.

## Crates (the CS-1792 review, read 2026-12-05)

Each read from its own repository, crates.io and RustSec's advisory database on 2026-12-05. "Unsafe" counts lines with `unsafe` in the crate's `src/` (comments excluded), in the parts this spike builds. The reader itself uses `unsafe` only at its C interface and to view a column's bytes.

| Crate (pinned)                         | License                                           | Maintenance                                                                                   | Advisories and open robustness issues                                                                                                                                                                                                                      | Unsafe                                                                                             |
| -------------------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| geozero 0.15.1 (`with-mvt` only)       | MIT OR Apache-2.0                                 | GeoRust; 36 releases, 0.15.1 on 2025-12-11; pushed 2026-12-04; 80 open issues; no fuzz target | No RustSec advisory. Three open RustSec alerts (zstd-sys, zstd-safe) reach only its GeoPackage and other database features, not built here. Its MVT reader indexes the command stream unchecked and panics on some malformed tiles (found in this review). | 1 line in the MVT path (`unsafe impl PtrRead` for its tag deduplication); the rest is in GDAL code |
| prost 0.14.6 (through geozero)         | Apache-2.0                                        | tokio-rs; 0.14.6 on 2026-11-12; 255 open issues; has a fuzz target                            | RUSTSEC-2020-0002 (fixed in 0.6.1). Open: #1269, a reachable assertion (a panic) in varint decoding found by fuzzing; #1413, generated `Oneof::merge` panics on unexpected tags.                                                                           | 12 lines, unchecked reads in its varint decoder                                                    |
| geojson 1.0.0 (default features off)   | MIT OR Apache-2.0                                 | GeoRust; 50 releases, 1.0.0 on 2026-03-16; pushed 2026-12-02; 26 open issues; no fuzz target  | No RustSec advisory. Open #283: a panic on empty positions, in its geo-types conversion, which this spike doesn't build (it reads positions with checked access).                                                                                          | 2 lines, in its serializer (not called here)                                                       |
| serde_json 1.0.154 (`float_roundtrip`) | MIT OR Apache-2.0                                 | serde-rs; 1.0.154 on 2026-10-11; 262 open issues; has a fuzz target                           | No RustSec advisory.                                                                                                                                                                                                                                       | 13 lines                                                                                           |
| earcut 0.4.12                          | MIT OR Apache-2.0 (crate); ISC upstream algorithm | GeoRust; 18 releases, 0.4.12 on 2026-11-02; 3 open issues; no fuzz target                     | No RustSec advisory. Documents panics on bad hole indices and on node storage past `u32` offsets.                                                                                                                                                          | 8 lines, unchecked node access by offset                                                           |

Transitive crates the module links: bytes 1.12.2 (RUSTSEC-2026-0007 fixed in 1.11.1), base64 0.22.1 (forbids unsafe code; RUSTSEC-2017-0004 fixed in 0.5.2), dup-indexer 0.4.5, tinyvec 1.13.3 (forbids unsafe code), memchr, itoa, zmij, serde_core, num-traits, log, thiserror. prost-build and its dependencies are build-time only: geozero ships its generated protobuf code, so no `protoc` runs. None of the five has an open RustSec advisory that reaches this build. All five are widely used; geozero, geojson and earcut have no fuzz target of their own, so a shipped reader would want fuzzing of its own and a worker or sandbox around it, as CS-1792 says.

The other MVT crate considered, mvt-reader 2.5.0 (MIT, one maintainer, prost with generated code), wasn't used.

## Files

| File                     | What                                                                                                                                         |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `reader/`                | The Rust reader: geozero's MVT reader, the geojson crate, earcut; the decoded tile, its directory, and the glb writer (`reader/src/lib.rs`). |
| `decoded.ts`             | The decoded tile's types, and the first way: the reader's module and its tile read in place.                                                 |
| `roundTrip.ts`           | The second way: the glb through 2.0's `parseGltf`, and what the parse built seen as a decoded tile.                                          |
| `tsDecoder.ts`           | The third way: an MVT and GeoJSON decoder in TypeScript, following the reader's rules (geozero's geometry rules, column typing, placement).  |
| `compare.ts`             | Each way against the tile read in place: origin, property values, and geometry as drawn (each index's vertex and feature ID).                |
| `check.mjs`              | The comparison on every recorded input, in Node.                                                                                             |
| `serve.mjs`              | The spike's dev server: the repository's Vite config plus read-only routes to the store.                                                     |
| `fetch.mjs`, `build.mjs` | The inputs and the reader, into the store.                                                                                                   |
| `../tileDecode.ts`       | The Lab page (`dyno lab tileDecode`): the check, then decode time, memory and records built per way.                                         |

## Limits

- **Triangulation.** The TypeScript decoder uses 2.0's earcut 3.0.2; the reader uses the earcut crate, a port that tracks a later earcut. Where they make other triangles over the same vertices and feature IDs, the comparison counts the primitive as retriangulated, not different, and reports the largest triangle count and area differences per feature beside it.
- **Memory figures.** The JavaScript heap's figures are too noisy at this size: the module's growth and the bytes each way holds are the ones to read.
- **Points** don't survive the glb round trip: 2.0's parse doesn't draw points yet, so the round trip's check covers lines and triangles, and its time includes no point work.
- **Hostile input.** The reader trusts its inputs more than a shipped one may: geozero's MVT reader indexes its command stream without bounds checks and panics on some malformed tiles. Built with `panic = "abort"`, a panic in WebAssembly is a trap, so a shipped MVT reader needs bounds-checked command parsing, its own fuzzing and the worker sandbox (CS-1792); CS-1795 carries this finding.
- **Where it runs.** Every way runs on the page's main thread, one after another. In a viewer they'd run in a worker; the comparison between them holds.
