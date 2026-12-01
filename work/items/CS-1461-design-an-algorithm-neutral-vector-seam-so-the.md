---
id: CS-1461
title: "Design: an algorithm-neutral vector seam, so the engine can draw marks with different algorithms while the styling language stays the same"
kind: work
state: done
created: 2026-11-27
project: CS-190
needs: [CS-258, CS-1458]
claimed_by: orch-11-CS-1461
touches: [docs/design, handbook/src/tabs]
---

> **Committed by the owner (2026-11-28):** "how might we design this system to give us flexibility in the engine to render vectors with different algorithms and innovate under the hood, while maintaing the styling expressivity in the language?", with "maybe there's a different representation that a different rendering algorithm would want (SDFs, for example?)" and "i'm very interested in what of this can live in the GPU". The owner answered "Yes, file it" to filing this design.

`docs/design/vector-drawing.md` (CS-258) already has quadratic curve pieces, records and streams per kind, a cull, expand and cover interface, and coverage functions for draping (section 6). It also already draws some kinds by more than one method: fills by triangulation or by the coverage kernel, and glyphs by the coverage kernel or a distance-field atlas (CS-1333). This design makes that into a seam: the language says what to draw, and the engine's algorithms decide how.

## Done when

- **A design note** in `docs/design/`, extending `vector-drawing.md`, gives three layers:
  - **What the language and cesium-runtime hand over** (CS-1458), in terms of geometric meaning only. That means paths, strokes (width with units, joins, caps, dashes), fills (winding rule), clips, layers and order, and paint. It never uses pixels, atlases or triangles.
  - **The neutral contract:** records with each mark's exact geometry and its coverage function, and paint as WGSL functions that read a fixed set of vector inputs. The inputs: position in paint space, coverage, signed distance to the edge, distance along a stroke, and the feature row. This is the vector counterpart of CustomShader's fragment input, and the note says how it versions.
  - **The algorithms, private to the engine.** Each implements cull, expand and cover for the kinds it handles, and declares which vector inputs it provides exactly, which approximately and within what bound. The note covers at least:
    - analytic coverage per pixel (the coverage kernel);
    - signed or multi-channel distance fields;
    - triangulation with antialiased edges (the WebGL 2 fallback);
    - compute binning and rasterization (prior art: Vello).

    It says which exist today and which are proposals.
- **Curves and patches, not just lines** (the owner, 2026-11-28: "make sure that seam allows for curve types in addition to lines too, would be good to support various curves and patches, maybe leaning on our b-rep stuff").
  - Records carry each mark's exact curve type as its source:
    - line segments;
    - quadratic and cubic Béziers;
    - rational curves, so circular arcs and conics are exact;
    - NURBS curves;
    - patches (Bézier and NURBS surfaces, and trimmed faces) for marks that are surfaces.
  - Each algorithm declares which types it takes directly and which it converts: to quadratic pieces with their error measured (as `breps-and-geometry-queries.md` does after placement), to segments, or to triangles. Each conversion is bounded by a screen-space error.
  - The exact source is kept for snaps, measurements and picks.
  - The note reuses the B-rep design's curve and trim contracts (`breps-and-geometry-queries.md`, CS-309) rather than defining new ones, and says what the B-rep side and the vector side share: curve evaluation, refinement by screen error, and trims through the coverage kernel.
- **How the engine chooses an algorithm per record:** by what its paint reads, the device, and the mark's size on screen. Also what happens when no algorithm provides an input exactly: a stated approximation, or a refusal that names the input.
- **CPU and GPU.** For each stage of the path, the note says where it runs and why.
  - The proposal to check: cull and show by feature (from the CPU's show table, so picks agree), curve refinement, stroke expansion, dashes, widths and colors driven by data, animated styles, coverage and label collision run on the GPU.
  - Text shaping (for example the Rust crates `rustybuzz` or `swash`), geometry that changes shape (offsets, buffers, boolean operations, generalization), discrete style results, and building records run on the CPU in cesium-runtime.
  - Each placement states its reason (picks without readback, determinism, measured cost).
- **A Lab parity suite** is specified: the same records drawn by each algorithm and compared against a high-resolution reference, with each algorithm's stated accuracy. Changing algorithms then comes with evidence.
- **CS-1333 (the glyph spike)** is framed as one choice under this seam, and the note says what the spike's result changes.
- **Styles are Slang** (CS-1462). The note says how a Slang style's paint functions and discrete results meet the seam, with the CPU path from CS-1463's spike.
- **Decisions for the owner** come back as decision items, and the note settles none of them.
- **The handbook's vector tab** is updated in the same change, with its "checked" date and status.

Overlap noted on 2026-11-30 (the owner's overlap pass (2026-11-30: "Resolve, show me after")): CS-261 builds the vector path first; this seam design wraps it and shouldn't rebuild it.

## Note (2026-11-30, runs before CS-261's V4)

The owner asked whether cesium-runtime, not the engine, prepares vector content and hands the engine a renderer-agnostic format, and how the engine supplies the runtime's inputs. Asked "Should the vector seam design run before CS-261's V4?", the owner chose "CS-1461 first (Recommended)": "CS-1461 (Opus, design) takes the next free slot; V4 needs it and waits, so records are built to the contract you settle, not reworked later."

Added to the done-when: the note says whether records are built from feature rows (V4's `FeatureBatch` records, their precision splits and picks) in cesium-runtime or in the engine, and what crosses between them, in the terms of the viewer inputs (CS-1206) and the runtime's output primitives (`docs/design/styling-runtime.md`, section 4.4).

The "Styles are Slang" bullet above is superseded by CS-1671 A: styling is declarative for content and third parties, and Slang is only for trusted code. The note says how a declarative style's paint and discrete results meet the seam, and how trusted Slang or WGSL paint does.

Not decided here:

- What moves into cesium-runtime for tile selection and decoding, and the seam to it (CS-1649).
- The relationship with Cesium Native (CS-1457).
- The declarative styling language itself (CS-1672).
- Label shaping, candidates and collision (CS-1650's items).
- Draping's mechanism (CS-654).
