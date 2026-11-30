---
id: CS-1326
title: Text shaping and label candidates as runtime jobs
kind: work
state: planned
created: 2026-11-24
project: CS-190
needs: [CS-1324, CS-1435]
---

> **Proposal.** Source: CS-258's plan (`docs/superpowers/plans/2026-11-24-vector-drawing.md`, section 3.11, its item RS), on CS-258's branch until it merges; the design is `docs/design/vector-drawing.md`. Relayed by orch-11 on 2026-11-24. Why now: labels wait on the runtime (Q2), and shaping is its first CPU job; the owner chose the licenses (Q7: "OFL font, permissive crate (Recommended)"). Size: medium. Decider: owner. Filed 2026-11-24.

## Done when

- Text shaping and candidate positions run as runtime jobs on the CPU (CS-1137), with a font under the SIL Open Font License and a Rust shaping crate under a permissive license such as MIT or Apache-2.0, writing `glyphRun` rows: per label its anchor, feature key, candidates and, along a line, its window of up to 16 simplified vertices; per glyph its glyph, offset and advance.
- Before either is added, each is checked for license, maintenance and security, and the report names both for the owner's review.
- The font's glyph outlines go into the glyph table the drawing side reads (the design's section 3.2).
- Tested on fixtures in the runtime's crate and through the WebAssembly package in 2.0.

Planned on 2026-11-29 for CS-1650 (cesium-runtime prepares vector content, alpha.1), on the owner's word.

Needs CS-1435 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: The shaping crate and its WebAssembly package follow the workspace layout and layering check CS-1435 sets, or the crate moves later.
