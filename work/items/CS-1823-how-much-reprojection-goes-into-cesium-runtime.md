---
id: CS-1823
title: "How much reprojection goes into cesium-runtime?"
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "One engine, batched (Recommended): proj4rs plus closed forms for the 3D cases in the runtime, used by its readers and by 2.0's @cesium/crs in batches; PROJ only for EPSG lookups and grids behind CS-882's seam; tested against PROJ"
answered_at: 2026-12-05T07:26:40Z
answered_via: question-tool
answered_by: owner
---

## Question

The readers handle their formats' coordinate systems; 2.0 has PROJ in @cesium/crs. What does the runtime carry? (11.3) Source: `docs/design/cesium-runtime-shared-math.md` (CS-1783, on main), section 11.

## Options

- A. None beyond each format's own.
- B. Closed forms the readers need.
- C. PROJ through the proj crate.
- D. proj4rs, pure Rust, 2D only.

## Answer (the owner, 2026-12-05)

Asked first: "Why not use proj4rs and have 2.0 use that too for when the data based stuff isn’t needed? Would love to not duplicate code here. What’s a smarter approach?" Offered a split of math from data, the owner chose "One engine, batched (Recommended)": the projection math lives once, in the runtime (proj4rs after its security review, plus closed forms for geocentric and ellipsoidal heights), and 2.0's @cesium/crs calls it in batches. EPSG lookups and grid-based datum shifts stay with PROJ in 2.0, behind CS-882's seam, loaded only when needed; the runtime takes the resolved definition from the host. Results are tested against PROJ's on a corpus, and differences are stated.
