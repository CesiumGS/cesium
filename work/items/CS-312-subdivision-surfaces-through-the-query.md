---
id: CS-312
title: Subdivision surfaces through the query interface and the GPU path
kind: work
state: planned
created: 2026-11-13
project: CS-193
needs: [CS-300, CS-577, CS-1242, CS-1306]
---

**Proposal** (CS-686). Source: later, a copy of the follow-up list in `docs/design/breps-and-geometry-queries.md`, "Subdivision surfaces" and "Order", step 11, made by the 2026-11-13 plan migration. Why now: Nothing committed needs it; no release on the ladder names it. It also waits on CS-300, CS-577. Rough size: large, a project of its own. Decider: the owner. Filed: 2026-11-13.

## Done when

Subdivision surfaces as another representation, drawn on step 5's patch path.

Detail: `docs/design/breps-and-geometry-queries.md`, "Subdivision surfaces" and "Order", step 11.

## Note (2026-11-29, OpenSubdiv only, loaded lazily)

The owner's CS-1242 answer: "opensubdiv only, and it should lazy load only when required". This item builds on OpenSubdiv in WebAssembly only, with no TypeScript conversion route. Done-whens this adds:

- The OpenSubdiv module loads lazily, only when a subdivision surface is first drawn; `checkBundle` shows it only in a lazy chunk, and a page with no subdivision surface never fetches it.
- The build pins OpenSubdiv's release by its verified git object IDs (the release has no checksum or signature, per CS-577), builds it with the approved toolchain, and records its license (TOST 1.0) where the package lists third-party licenses.

## Note (2026-12-04, rc.1)

Committed into CS-1768 for 2.0.0-rc.1 on the owner's word, triaging proposals left waiting: "let's add them to the rc.1 release, i want to see them in the roadmap, can reorder their releases as needed once i can read all of them". It stays there until the owner reads it and moves it, and it doesn't start before then.
