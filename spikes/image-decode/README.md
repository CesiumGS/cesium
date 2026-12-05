# PNG, JPEG and WebP: the platform's decoder or a WebAssembly decoder (CS-1836)

A decision tool for CS-1837 (CS-1649's decision 10.4, `docs/design/tile-pipeline-in-cesium-runtime.md` sections 5.4 and 10.4): who decodes PNG, JPEG and WebP images in decoded tiles? Each viewer with its platform's decoder, or cesium-runtime? The owner asked to measure first: "are you sure that the platform decoders are faster? can't rust access gpu acceleration for these? or is the problem the transfer of bytes to the hosts' gpu contexts then?"

The spike decodes recorded imagery tiles, terrain tiles and glTF textures, in PNG, JPEG and WebP, two ways, and uploads each to a WebGPU texture. Dyno's Lab measures each step:

1. **Platform.** `createImageBitmap` on the image's bytes and media type, then `queue.copyExternalImageToTexture`, as 2.0 does today (`io/gltfParse.ts` in its worker, `render/world/contentResources.ts` on upload).
2. **WebAssembly.** A Rust decoder (zune-jpeg, png, image-webp) built to WebAssembly decodes into RGBA8 in its memory, and `queue.writeTexture` uploads straight from that memory. It is built twice, without and with WebAssembly SIMD (`+simd128`, which every current browser runs).

Each way also runs in a worker, as a viewer's decode job does. The platform's worker transfers its `ImageBitmap` to the page. The WebAssembly worker copies the pixels out of the module's memory and transfers the copy, as a runtime job's output must when the module's memory isn't shared (cesium-runtime's job types share none). Then the page uploads.

Nothing here ships. The decoder is a Cargo workspace of its own (`decoder/`, with its own `Cargo.lock`), outside cesium-runtime's, and adds nothing to any `Cargo.toml`, `Cargo.lock` or `package.json` outside this folder. Nothing fetched or built is in the repository: it all stays in the spike's store, `~/.cesium-bench/image-decode-spike` (or `IMAGE_DECODE_SPIKE_DIR`).

## Run it

```sh
node spikes/image-decode/fetch.mjs   # the images, into the store (about 29 MB; needs cwebp)
node spikes/image-decode/build.mjs   # the decoder, twice, for wasm32-unknown-unknown, into the store
node spikes/image-decode/check.mjs   # every image decoded in Node; SIMD = scalar; lossless WebP = its PNG

# The measurement, through Dyno: the spike's own server, then the Lab harness against it.
node spikes/image-decode/serve.mjs --port <your port> &
BENCH_URL=http://127.0.0.1:<your port> npx @cesium/dyno measure start lab imageDecode --caller <you>
```

Opened by hand on that server, `/spikes/imageDecode.html` has a Run button. `IMAGE_DECODE_QUICK=1` on `dyno lab imageDecode` (or `?quick=1` on the page) runs one repetition, a smoke run that isn't cited.

**Downloads.** `fetch.mjs` downloads only the images below. `build.mjs` runs `cargo build --locked`, which downloads the crates in `decoder/Cargo.lock` from crates.io (index.crates.io and static.crates.io) on the first build. One crate has a build script: crc32fast's runs `rustc --version` to pick its intrinsics, and downloads nothing. Nothing runs at install. The CS-1792 review below also made downloads by hand: a shallow clone of `rustsec/advisory-db` from github.com, and reads of crates.io's API, GitHub's API and raw.githubusercontent.com (OSS-Fuzz project files).

## Inputs

Recorded on 2026-12-05 into the store; `data/sources.json` there records the same.

| Set                     | Images                       | From                                                                                          | License                                                                                                                             |
| ----------------------- | ---------------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `imagery-jpeg`          | 24 × 256² JPEG, zoom 16      | The USGS National Map's "USGS Imagery Only" tile service, around CS-1794's city center        | Public domain (a US government work); credit "USDA, USGS The National Map: Orthoimagery"                                            |
| `terrain-png`           | 16 × 256² PNG, zoom 13       | Terrain Tiles on AWS (Mapzen and Tilezen's Terrarium height encoding), the same center        | Open data; US tiles from USGS 3DEP, public domain; the attribution the project asks for is in tilezen/joerd's `docs/attribution.md` |
| `texture-png`           | 4 PNG (3 × 2048², 1 × 1024²) | The Flight Helmet's textures, KhronosGroup/glTF-Sample-Assets at `e124e8d8`                   | CC0 1.0                                                                                                                             |
| `texture-jpeg`          | 6 × 2048² JPEG               | A Beautiful Game's textures (chessboard and white king: base color, normal, ORM), same commit | CC BY 4.0: © 2020 ASWF (MaterialX Project), © 2022 Ed Mackey                                                                        |
| `imagery-webp`          | 24 lossy WebP                | `imagery-jpeg` through cwebp 1.6.0, `-q 80`                                                   | As its source                                                                                                                       |
| `texture-webp`          | 6 lossy WebP                 | `texture-jpeg` through cwebp, `-q 80`                                                         | As its source                                                                                                                       |
| `terrain-webp`          | 16 lossless WebP             | `terrain-png` through cwebp, `-lossless -exact`                                               | As its source                                                                                                                       |
| `texture-webp-lossless` | 4 lossless WebP              | `texture-png` through cwebp, `-lossless -exact`                                               | As its source                                                                                                                       |

## Settings

- Dyno's Lab in headless Edge 158 (Chromium), on an Apple M2 laptop (Metal 3), under Dyno's default quiet bars, with `--js-flags=--expose-gc`.
- `createImageBitmap` with `colorSpaceConversion: "none"` and `premultiplyAlpha: "none"`, as 2.0's parse calls it. The WebAssembly decoder does no color management and gives straight alpha, so both ways should produce the same pixels.
- Every image is decoded to RGBA8 and uploaded to an `rgba8unorm` texture, made before timing and reused per size. WebGPU has no three-channel 8-bit format, so the WebAssembly decoder adds alpha inside its decode.
- Each repetition runs every way over a whole set, one image at a time, in a rotating order, after a forced garbage collection that isn't timed. Tile sets get 15 timed repetitions after 3 warm-up ones; texture sets get 9 after 2. A figure is the median, over repetitions, of the repetition's mean per image.
- **Decode** is `createImageBitmap`'s promise, or the module's call including the copy of the image's bytes into its memory. In a worker, it is the worker's own time. **Upload** runs from the upload call to `queue.onSubmittedWorkDone()`. **Total** runs from the start (in a worker, the page's request) to the upload done.
- "Which is faster" divides the slower median by the faster one. It says "can't tell" when the repetitions' 10th to 90th percentile ranges overlap (with 9 repetitions, for the texture sets, the full range). Against the platform, the WebAssembly figure is the faster of the two builds by decode time.
- The worker always uses the SIMD build, though the scalar build decoded faster on terrain PNG, terrain WebP and texture PNG, which tilts the worker ratios slightly toward the platform.
- The decoder is built at `opt-level = 3` with fat LTO and `panic = "abort"`.
- No shader runs. The page only uploads textures and, in its check, reads one back.

## Results (Dyno run `2026-12-05T09-34-50-017Z-apple-metal-3`, 2026-12-05)

One Lab run through `dyno measure` (handle `m-2026-12-05T09-32-24-064Z-e5fb`), with no console errors. The run file is in `bench/results` (gitignored, kept on the measuring machine); Lab runs reach Dyno's results store with CS-401. Here are ratios and words. It is one run on one machine and one browser engine, so read a ratio under about 1.1 as no clear difference even where the ranges don't overlap.

**Same pixels.** The platform's pixels, read back from the texture, match the WebAssembly decoder's exactly on every PNG, every lossless WebP and every lossy WebP (70 images). On the 30 JPEG images they differ by at most 3 in 255 per channel, on about 1 percent of the channels in the imagery tiles and 0.4 percent in the textures. That is two decoders rounding their inverse transforms and chroma upsampling differently, not a fault. The two WebAssembly builds give the same pixels on every image, in Node (`check.mjs`) and on the page.

**Decode, per image.** The platform is faster on 7 of 8 sets and can't tell on the last:

| Set                     | Decode               | Upload                  | Total on the page | Total in a worker |
| ----------------------- | -------------------- | ----------------------- | ----------------- | ----------------- |
| `imagery-jpeg`          | platform, about 1.3× | can't tell              | can't tell        | can't tell        |
| `imagery-webp`          | platform, about 2.0× | can't tell              | platform, 1.6×    | platform, 1.6×    |
| `terrain-png`           | platform, about 1.2× | can't tell              | can't tell        | can't tell        |
| `terrain-webp`          | can't tell (1.05)    | WebAssembly, about 1.6× | can't tell        | can't tell        |
| `texture-jpeg`          | platform, about 1.8× | can't tell              | platform, 1.7×    | platform, 1.7×    |
| `texture-webp`          | platform, about 3.4× | can't tell              | platform, 2.9×    | platform, 3.1×    |
| `texture-png`           | platform, about 1.4× | can't tell              | platform, 1.3×    | platform, 1.5×    |
| `texture-webp-lossless` | platform, about 1.3× | can't tell              | platform, 1.2×    | platform, 1.3×    |

- **Decode is where the WebAssembly decoder loses.** The gap is widest for lossy WebP and for large JPEG textures. On 256² JPEG and PNG tiles it is small, and on small lossless WebP tiles there is no clear difference.
- **The upload isn't the problem.** `writeTexture` from the module's memory and `copyExternalImageToTexture` from an `ImageBitmap` take about the same time from the call to the work done: can't tell on 7 of 8 sets, and `writeTexture`'s median is the lower on 7 of 8. On the page's thread, `copyExternalImageToTexture`'s call is a quarter to a seventh of `writeTexture`'s for a 256² tile and about twice it for a 2048² texture. Both are small beside a decode.
- **Moving the bytes to the GPU's side costs the runtime one more copy, not a slower upload.** Out of a worker, the WebAssembly way copies the pixels once more (out of the module's memory before the transfer), so it writes about 1.7 to 2 times the platform's bytes per image: the image's bytes, then 4 bytes per pixel twice instead of once. Bytes copied are counted by rule (the image's bytes in, the pixels into the texture, plus one more pixel copy for the WebAssembly worker), not measured; the browser's internal copies aren't counted. On textures, the worker way's total can't be told from the page way's (ratios 1.02 to 1.12, ranges overlapping).
- **SIMD** helps zune-jpeg (about 1.25× to 1.3× faster) and image-webp's lossy decode (about 1.1× to 1.2×). It makes no clear difference to PNG, and on lossy WebP tiles; it is about 1.2× on lossy WebP textures. The scalar build on lossless WebP tiles is about 1.1× (at the edge of what one run shows).
- **Terrain, the pixels the runtime computes on,** is where the WebAssembly decoder comes closest: end to end there is no clear difference from the platform on Terrarium PNG and lossless WebP tiles, on the page and in a worker.
- **The page's thread.** On the page, `createImageBitmap` decodes off the page's thread and the module decodes on it. In a worker, neither blocks the page, and the totals keep the same order.

**The module.**

- Size (bytes on disk, uncompressed and gzip, the three decoders in one module): 427,475 and 164,121 without SIMD; 455,685 and 174,510 with it. That is 427 to 456 KB uncompressed, about 27 to 29 times cesium-runtime's 15,716-byte module (both uncompressed; design note section 8.1), and 164 to 175 KB gzip. It is also about 1.5 times Draco's decoder and about 0.9 times the Basis transcoder (about 280 and 490 KiB, section 5.3). The platform's decoder ships no code.
- Start, each repetition from new bytes, so nothing is reused from an earlier compile: on the dev server (Vite serving the worker's modules, not a bundled worker), compiling the module takes about as long as one warm decode of a 256² JPEG tile (the median; one repetition of nine took about six times that), and instantiating it is under the timer's step. The engine compiles each function on its first call, so the first decode on a new instance (a 256² JPEG tile) takes about 3.5 to 4.5 times a warm decode of the same tile. A new worker, with the compiled module sent to it, answers in about the time of 5 to 6 warm tile decodes. All of this is paid once per worker, not per tile.

**Can't tell, from this run.**

- Other browsers (Safari, Firefox), other GPUs, Windows, and phones. Chromium's decoders and upload paths aren't WebKit's or Gecko's.
- Decoding on the GPU. Neither way decodes on the GPU here. A WebAssembly module can't reach a hardware image decoder, and none of these formats has one the web exposes. Decoding JPEG with compute kernels of our own would be new work this spike doesn't measure.
- Throughput with many images in flight. The browser may decode several `createImageBitmap` calls at once on its own threads; a runtime would need a pool of workers to match. Here every way runs one image at a time.
- A shipped decoder's size. A build tuned for size (`opt-level = "z"`, as cesium-runtime ships), or with one decoder per module, would be smaller and possibly slower.

## For CS-1837

The measurement supports the split by purpose on the table:

- **Display images (PNG, JPEG, WebP) stay bytes plus media type** for the viewer's platform decoder (option A). The platform's decoder is 1.2 to 3.4 times faster to decode on 7 of 8 sets, can't tell on the last, and never slower. Its upload can't be told apart from `writeTexture`'s on 7 of 8 sets; on lossless WebP terrain tiles `writeTexture` was about 1.6× faster. It ships no code, against 164 to 175 KB gzip of WebAssembly. And it isn't a new parser of untrusted input for the runtime to review.
- **The runtime decodes what has no platform decoder** (TIFF and COG, LERC, Basis and KTX2) **and images whose pixels it computes on** (height-encoded terrain, masks). On terrain tiles the WebAssembly decoder can't be told from the platform end to end, so decoding those in the runtime, where its terrain code reads the heights, costs little.
- The owner's question about bytes moving to the GPU: the upload is not where the runtime loses. Its cost is one more copy of the pixels out of a worker, and the decode itself.

10.4 stays the owner's: CS-1837 decides it.

## Crates (the CS-1792 review, read 2026-12-05)

Each read from crates.io, its repository, RustSec's advisory database (`rustsec/advisory-db` at `7720381b`, 2026-12-05) and OSS-Fuzz's project list on 2026-12-05. "Unsafe" counts lines with `unsafe` in the crate's `src/` (comments excluded), and says which of them this build compiles. The decoder itself uses `unsafe` only at its C interface (the input block and the input slice).

| Crate (pinned)                          | License                   | Maintenance                                                                                                                           | Advisories | Unsafe                                                                                                                                | Fuzzing                                                                                                                           |
| --------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| zune-jpeg 0.5.15 (default features off) | MIT OR Apache-2.0 OR Zlib | etemesi254/zune-image; 60 versions, 0.5.15 on 2026-10-19 (0.5.16-rc3 since); pushed 2026-12-03; 86 open issues; 189 million downloads | None       | None in this build: with its `x86` and `neon` features off, the crate forbids unsafe code. Its 79 lines are in the x86 and NEON paths | cargo-fuzz targets in its repository (`decode_apis`, `decode_buffer`, `decode_incremental`, `fuzz_idct`); not an OSS-Fuzz project |
| zune-core 0.5.4 (default features off)  | MIT OR Apache-2.0 OR Zlib | Same repository; 0.5.4 on 2026-11-29                                                                                                  | None       | None                                                                                                                                  | Through zune-jpeg's targets                                                                                                       |
| png 0.18.1 (default features off)       | MIT OR Apache-2.0         | image-rs; 61 versions, 0.18.1 on 2026-02-14; pushed 2026-09-23; 81 open issues; 354 million downloads                                 | None       | None: it forbids unsafe code                                                                                                          | cargo-fuzz targets (`decode`, `buf_independent`, `roundtrip`); in OSS-Fuzz (project `image-png`)                                  |
| image-webp 0.2.5 (default features off) | MIT OR Apache-2.0         | image-rs; 10 versions, 0.2.5 on 2026-12-02 (three days before this read); pushed 2026-12-02; 31 open issues; 128 million downloads    | None       | None: it forbids unsafe code                                                                                                          | cargo-fuzz targets (`decode_still`, `decode_animated`); not an OSS-Fuzz project of its own                                        |

Transitive crates the module links:

- **fdeflate 0.3.7** (png's inflate; image-rs; forbids unsafe code; cargo-fuzz targets, one checking it against miniz_oxide).
- **simd-adler32 0.3.10** (fdeflate's checksum). Its WebAssembly SIMD path, compiled only in the SIMD build, has 3 unsafe lines (unaligned loads and a transmute); the scalar build uses its scalar path. Its other unsafe lines are x86 and NEON paths, not built.
- **crc32fast 1.5.6** (png's chunk checksums). It denies unsafe code outside its x86 and aarch64 specializations, which aren't built for WebAssembly.
- **flate2 1.1.11, miniz_oxide 0.9.1 and 0.8.9, adler2 2.0.1.** These are png's encoder and its compressed text chunks, which the decoder doesn't call for pixels. miniz_oxide and adler2 forbid unsafe code, and miniz_oxide is in OSS-Fuzz. flate2 runs on miniz_oxide here; its unsafe lines are its C zlib bindings, not built, and its buffer handling.
- **byteorder-lite 0.1.0, quick-error 2.0.1, bitflags 2.13.2, cfg-if 1.0.5.**

None of the crates in the tree has a RustSec advisory. Open issues weren't triaged past their counts: the GitHub API's limit for unauthenticated reads ran out during this review. All three decoders are widely used, are pure Rust in this build, and have fuzz targets. As CS-1792 says, a shipped decoder of untrusted images would still want fuzzing of its own build and a worker or sandbox around it. The other crates considered, zune-png and the `image` crate's wrappers, weren't used: `image` adds a layer over the same decoders.

## Files

| File                     | What                                                                                                                          |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `decoder/`               | The Rust decoder: zune-jpeg, png and image-webp into RGBA8, behind a C interface (`decoder/src/lib.rs`).                      |
| `decoder.ts`             | The decoder as the page and the worker call it: bytes copied in, pixels as a view over the module's memory.                   |
| `worker.ts`              | The decode worker: `createImageBitmap` with the bitmap transferred, or the module with its pixels copied out and transferred. |
| `check.mjs`              | Every image decoded in Node: SIMD = scalar, and each lossless WebP = the PNG it was made from.                                |
| `serve.mjs`              | The spike's dev server: the repository's Vite config plus read-only routes to the store.                                      |
| `fetch.mjs`, `build.mjs` | The images and the decoder, into the store.                                                                                   |
| `../imageDecode.ts`      | The Lab page (`dyno lab imageDecode`): the pixel check, then each way's steps, the comparisons and the module's start.        |

## Limits

- **One engine.** Chromium's `createImageBitmap` and its upload path, on Metal. The result for WebKit, Gecko and a native engine's own decoders: can't tell.
- **One image at a time.** No way here runs several decodes at once; see "Can't tell" above.
- **Timer resolution.** The page isn't cross-origin isolated, so `performance.now()` is coarse (0.1 ms steps here). Per-image figures are means over a set, which averages that out, but single short calls (instantiation, an upload call) read as "under a step".
- **Hostile input.** The decoder bounds an image's side (16,384) and its pixel bytes (256 MiB) before allocating, and refuses what it can't decode. It panics into a trap (`panic = "abort"`) on anything its crates panic on. A shipped one needs the review and sandbox CS-1792 names.
