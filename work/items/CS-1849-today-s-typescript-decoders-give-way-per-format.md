---
id: CS-1849
title: Today's TypeScript decoders give way, per format, once the runtime's decoders show no regression in Dyno, and io/gltfParse.ts's payload paths go
kind: work
state: planned
created: 2026-12-04
project: CS-1648
needs: [CS-1662, CS-1844]
---

> **Source:** CS-1649's design, `docs/design/tile-pipeline-in-cesium-runtime.md`, section 11.1, item 12 (the decoders' half; selection's half is CS-1662's), with the owner's answer on CS-1839 ("A: Stepwise first").

## Done when

- Today's TypeScript payload decoders give way, per format, once CS-1844's decoders and CS-1662's terrain decoders show no regression in Dyno beyond its noise band, with run IDs.
- `io/gltfParse.ts`'s payload paths go, and the engine takes decoded tiles from the runtime's decode jobs only.
