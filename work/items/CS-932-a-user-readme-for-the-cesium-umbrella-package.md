---
id: CS-932
title: A user README for the cesium umbrella package, apart from the repository's developer guide
kind: work
state: done
created: 2026-11-22
project: CS-609
needs: [CS-616]
claimed_by: orch-11-CS-932
touches: [packages/cesium/README.md, tools/dyno/README.md, docs, handbook/src/tabs, test]
---

> **Committed by the owner (2026-12-04),** as a three-way split. CS-1674's review found that the umbrella's README, which ships in the npm package, names Open CASCADE in its setup notes. Asked what should happen to it, the owner answered: "yeah, that's really a dyno setup step, how can we make that split more explicit so the library README is separate from the dyno README?". Offered a three-way split (the library README for package users, Dyno's README for setup and data, the module notes in docs and the handbook, and a test that keeps setup text out of packed READMEs), the owner chose it.

The original proposal:

> **Proposal.** Source: CS-613's review (2026-11-22). Why: `packages/cesium/README.md` is the repository's developer guide, and it ships in the umbrella's tarball. Users installing `cesium` need a README written for them. Needs CS-616's package names. Size: small. Decider: owner. Filed 2026-11-22.

## Done when

- **The library README.** `packages/cesium/README.md` is written for people who install `cesium`: what the package is, how to install it, a first example, its entry points, and links to the documentation. It says nothing about the repository's setup, the data store, Dyno or the dev servers.
- **Dyno's README.** `tools/dyno/README.md` holds the repository's setup and data: `pnpm install` and `npm run setup`, the setup store, the sky pack and its rule, SMLib, Open CASCADE, NIST's STEP samples, the frames data, and the dev servers. Each part keeps what it says today about licenses and what never ships.
- **The module notes.** The engine's developer notes (frames and trajectories, measuring, engineering frames, grids, placement, snapping, the observer, post stages, the builds) move to `docs/` or to the handbook tab that already covers them. Nothing is lost: every paragraph lands somewhere, and links in the repository that pointed into the old README point at the new place.
- **What users need to know** (the owner, 2026-12-05, folding in CS-1073 and CS-1077): the library README states the supported browsers and renderers, known issues, where the examples are, that the `./internal` entry is unsupported, and a prerelease line saying the API may still change, as alpha.1 already promises.
- **The split is enforced.** A test fails when a README that a package's `files` list packs names a setup step (`npm run setup`, `~/.cesium-bench`, `FRAMES_DATA_DIR`), Dyno, the dev servers, or Open CASCADE. It names the README and the line.
- **CS-1674's line.** This meets CS-1674's "nothing in any published package names Open CASCADE" for the README, which CS-1674 leaves as it is.
- The handbook tabs that change get their "checked" date. A changeset names `cesium` (its packed README changes).

## Not decided here

- Whether the library README goes in the other published packages' tarballs too, or each gets its own.
- Any change to the root `README.md`, which is the 1.x repository's.

## Note (2026-12-05, widened)

Widened on the owner's word ("Fold into CS-932") with CS-1073's and CS-1077's user-facing contents. The root README stays 1.x's for now. A top-level CHANGES.md is CS-1819.
