---
id: CS-1831
title: Batch stitch draws with their holder
kind: work
state: proposed
created: 2026-12-04
project: CS-17
---

> **Proposal.** Source: CS-1734's review (2026-12-05), relayed by orch-11. Why: watertight seams draw each stitch as its own draw; batching stitches with the tile that holds them would cut draw calls. Size: small to medium. Decider: the main session. Filed 2026-12-05.

## Done when

- Stitch draws batch with their holder tile's draw where the renderer allows, measured in Dyno (draw count and tick time on the Zermatt suite) against CS-1734's per-seam stitches, with run IDs.
