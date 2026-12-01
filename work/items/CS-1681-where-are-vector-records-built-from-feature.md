---
id: CS-1681
title: "Where are vector records built from feature rows: in the engine or in cesium-runtime?"
kind: decision
state: done
created: 2026-11-30
project: CS-190
decider: owner
answer: "engine jobs to start. maybe in the runtime if we can sort out the design well there as tile decoding moves in. also need to be aware of potential performance bottlenecks with this design as well, if we have really large vector counts (like 10M or more), how will this design remain efficient and enable the engine to do smart things about memory management and gpu use?"
answered_at: 2026-12-01T00:35:43Z
answered_via: question-tool
answered_by: owner
---

## Question

From CS-1461's design (`docs/design/vector-seam.md`, sections 9 and 14). Where are vector records built from feature rows: in the engine or in cesium-runtime? It sets the boundary for CS-1648's vector preparation, and what the runtime's C interface hands other engines (CS-1129 A). The owner asked it first (2026-11-30: "didn't we decide that cesium-runtime is where all of the vector generation stuff was going to happen and that a renderer agnostic format would come out of that and be ingested by the engine?").

## Options and recommendation

- A. The engine's jobs. The runtime hands over output-primitive rows in geometric meaning; precision splits and algorithms' forms stay the engine's.
- B. cesium-runtime. It builds records and hands them over, so its output and its C interface follow this engine's storage.
- C. The engine now, moving into the runtime with CS-1649 if tile decoding moves there.

Recommended: A, for section 9's reasons: records hold engine-private things (float32 splits under float64 anchors, arena ranges, device-dependent forms), and rows are the smaller form to send across. The builder is a pure function of rows and can move.

## Answer

The owner answered in their own words (front matter): the engine's jobs to start, and maybe the runtime later if its design works out as tile decoding moves in. That is closest to C, left open rather than tied to CS-1649. CS-261's V4 builds records in the engine's jobs.

The owner's concern about very large vector counts (10 million features or more: memory management and GPU use) is filed as CS-1683.
