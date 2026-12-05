---
id: CS-1836
title: "Spike: a WebAssembly image decoder against the platform's decoder for PNG, JPEG and WebP tiles, the GPU upload included, measured in Dyno"
kind: work
state: done
created: 2026-12-04
project: CS-1648
claimed_by: orch-11-CS-1836
---

> **Source:** the owner's answer on CS-1837 (CS-1649's decision 10.4), 2026-12-05: "Measure first". CS-1837 stays open until this lands. Design: `docs/design/tile-pipeline-in-cesium-runtime.md`, sections 5.4 and 10.4.

## Done when

- Dyno compares, on recorded imagery and texture tiles, a WebAssembly decoder (such as zune-jpeg, or a png crate reviewed under CS-1792) against `createImageBitmap` with `copyExternalImageToTexture`, the GPU upload included, for PNG, JPEG and WebP.
- It reports decode time per tile, the upload's time, bytes copied, and the module's size and start, with run IDs, and says which is faster at each step and by how much, or "can't tell".
- The result goes back to the owner on CS-1837, with the split by purpose on the table: display images stay bytes plus media type for the viewer's platform decoder, and the runtime decodes formats with no platform decoder (TIFF and COG, LERC, Basis and KTX2) and images whose pixels it computes on (height-encoded terrain, masks).

## Result (2026-12-05)

Dyno run `2026-12-05T09-34-50-017Z-apple-metal-3` (Lab, `imageDecode`; one run, Apple M2, headless Edge, default quiet bars). `spikes/image-decode/README.md` has the details; the run file is in `bench/results` (gitignored, kept on the measuring machine), and Lab runs reach Dyno's results store with CS-401.

- Same pixels: the two ways match exactly on all 70 PNG and WebP images; on the 30 JPEG images they differ by at most 3 in 255 per channel.
- Decode: the platform's decoder is faster on 7 of 8 sets, by about 1.2 to 3.4 times (widest for lossy WebP and 2048² JPEG textures), and can't tell on lossless WebP terrain tiles.
- Upload: `writeTexture` from the module's memory and `copyExternalImageToTexture` can't be told apart on 7 of 8 sets. The runtime's extra cost in a worker is one more copy of the pixels (about 1.7 to 2 times the platform's bytes written; bytes copied are counted by rule, not measured, and the browser's internal copies aren't counted).
- End to end, on the page and in a worker: no clear difference on 256² JPEG, PNG and lossless WebP tiles; the platform is 1.2 to 3.1 times faster on lossy WebP and on textures.
- The module (zune-jpeg, png, image-webp): 427 to 456 KB uncompressed, about 27 to 29 times cesium-runtime's 15,716-byte module (both uncompressed); 164 to 175 KB gzip.
- For CS-1837: the measurement supports the split by purpose (display images as bytes plus media type for the platform's decoder; the runtime decodes formats with no platform decoder and pixels it computes on). The owner decides 10.4 on CS-1837.
