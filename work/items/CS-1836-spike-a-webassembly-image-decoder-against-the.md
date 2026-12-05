---
id: CS-1836
title: "Spike: a WebAssembly image decoder against the platform's decoder for PNG, JPEG and WebP tiles, the GPU upload included, measured in Dyno"
kind: work
state: planned
created: 2026-12-04
project: CS-1648
---

> **Source:** the owner's answer on CS-1837 (CS-1649's decision 10.4), 2026-12-05: "Measure first". CS-1837 stays open until this lands. Design: `docs/design/tile-pipeline-in-cesium-runtime.md`, sections 5.4 and 10.4.

## Done when

- Dyno compares, on recorded imagery and texture tiles, a WebAssembly decoder (such as zune-jpeg, or a png crate reviewed under CS-1792) against `createImageBitmap` with `copyExternalImageToTexture`, the GPU upload included, for PNG, JPEG and WebP.
- It reports decode time per tile, the upload's time, bytes copied, and the module's size and start, with run IDs, and says which is faster at each step and by how much, or "can't tell".
- The result goes back to the owner on CS-1837, with the split by purpose on the table: display images stay bytes plus media type for the viewer's platform decoder, and the runtime decodes formats with no platform decoder (TIFF and COG, LERC, Basis and KTX2) and images whose pixels it computes on (height-encoded terrain, masks).
