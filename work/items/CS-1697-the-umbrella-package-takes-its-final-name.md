---
id: CS-1697
title: "The umbrella package takes its final name: @cesium/next becomes cesium (2.0.0), with its subpaths and browser files renamed to match"
kind: work
state: done
created: 2026-11-30
project: CS-615
claimed_by: orch-11-CS-1697
---

## Done when

- `packages/cesium/package.json` is named `cesium`, at the set's shared version. Its subpaths keep their shape: `cesium/time`, `cesium/frames`, `cesium/crs`, `cesium/measure`, `cesium/ui`, `cesium/gpu`, `cesium/ion`.
- The browser build's files take the name: `cesium.mjs` and `cesium-{time,frames,crs,measure,ui,gpu}.mjs`, and `cesium-ion.mjs` once CS-1696 adds it. Its header comment, the packed checks and `docs/hosts/packed-builds.md` say so.
- Every live reference moves: examples, handbook snippets and tabs, Dyno, tests (`test/importBoundary.test.ts` among them), live design notes, AGENTS.md and the skills. Dated records (decisions, plans, changesets already released) keep the name they had, and `git grep '@cesium/next'` outside `work/` lists only those.
- `scripts/packSet.mjs` packs the umbrella as `cesium-2.0.0-poc.0-<commit>.tgz`. Its manifest's `install` fragment names `cesium` with an override, so a host never gets 1.x's `cesium` from the public registry, and `docs/hosts/packed-builds.md` says the override is mandatory for `cesium` too.
- `npm run surface` and `api/surface.txt`, and a changeset naming the packages, in the same change.
- A fresh clone builds and tests with one command, and the packed set passes `node scripts/packSet.mjs --verify`.

## Notes

CS-835 made `@cesium/next` "the umbrella's development name until CS-616's names are final". CS-616 settled them, with `cesium@2.0.0` as the umbrella (the release plan, `docs/decisions/2026-11-17-release-plan-and-parity.md`), but no item did the rename. The owner, 2026-11-30, asked "didn't we get rid of cesium/next in the package restructuring?" and chose "Now, with CS-1696 (Recommended)": "One item renames @cesium/next to cesium (imports become cesium, cesium/ion and so on; browser files cesium.mjs), and CS-1696 adds the ion entry to the renamed package; both land before the bundle and the host re-pins once."

It runs before the bundle, during the pause. CS-1696 needs it.

Not decided here: the other packages' names (CS-616, done); publishing (the release process); the 1.x line's `cesium` package, which stays at 1.x on the registry.
