---
id: CS-1837
title: Who decodes PNG, JPEG and WebP images in decoded tiles?
kind: decision
state: done
created: 2026-12-04
project: CS-1648
decider: owner
needs: [CS-1836]
answer: "A: split by purpose (Recommended): viewers decode display images (PNG, JPEG, WebP) with their platform's decoder, and the decoded tile carries the bytes plus the media type; the runtime decodes formats with no platform decoder (TIFF and COG, LERC, Basis and KTX2) and images whose pixels it computes on (height-encoded terrain, masks)"
answered_at: 2026-12-05T16:22:48Z
answered_via: question-tool
answered_by: owner
---

> **Source:** CS-1649's design, `docs/design/tile-pipeline-in-cesium-runtime.md`, section 10.4 (and section 5.4).

## Question

Who decodes PNG, JPEG and WebP images in decoded tiles: each viewer with its platform's decoder, or cesium-runtime?

## Options

- **A. Each viewer, with its platform's decoder** (the note's recommendation): the decoded tile carries the bytes and the media type.
- **B. The runtime,** with an image crate under CS-1792's review, so every viewer gets pixels.
- **C. Both:** the runtime decodes only for a host that asks.

Recommended: A (section 5.4). The browser's decoder is already off the page's thread and needs no code shipped; an image crate in the runtime would be a new parser of untrusted input to review and ship; a native engine has its own. The decoded tile's format is a versioned payload (CS-1779), so this is a public commitment.

## Status

Open. Not decided. The owner asked first: "any reason (like tile transcoding) where we'd actually want to create the pixels in the runtime instead of letting the host do it?" Then: "are you sure that the platform decoders are faster? can't rust access gpu acceleration for these? or is the problem the transfer of bytes to the hosts' gpu contexts then?"

Offered "split by purpose, and measure", the owner chose "Measure first". This decision stays open until CS-1836's Dyno comparison lands.

The proposal on the table, split by purpose:

- Display images (PNG, JPEG, WebP) stay bytes plus media type, for the viewer's platform decoder.
- The runtime decodes formats with no platform decoder (TIFF and COG, LERC, Basis and KTX2), and images whose pixels it computes on (height-encoded terrain, masks).

## Answer

The owner chose A, split by purpose, through the question tool on 2026-12-05, after CS-1836's measurement (Dyno run 2026-12-05T09-34-50-017Z-apple-metal-3, Edge on an Apple M2, one run, one image at a time). The platform's decoder was faster on 7 of 8 image sets, by 1.2 to 3.4 times, and tied on terrain tiles; upload to the GPU could not be told apart on 7 of 8; the WebAssembly decoders are 427 to 456 KB uncompressed, 27 to 29 times cesium-runtime's module. Safari and Firefox were not measured: measuring them before deciding was offered as an option and not chosen.
