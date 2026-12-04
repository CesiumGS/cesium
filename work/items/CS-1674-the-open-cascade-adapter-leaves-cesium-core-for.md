---
id: CS-1674
title: The Open CASCADE adapter leaves @cesium/core for the examples, plugged in through the kernel seam as a host's own module
kind: work
state: done
created: 2026-11-30
project: CS-193
needs: [CS-617]
claimed_by: orch-11-CS-1674
---

## Done when

- `packages/core/src/brep/occt.ts` moves out of `@cesium/core` into the examples, and `kernelHost.ts` and `kernelProtocol.ts` lose their Open CASCADE cases. Nothing in any published package names Open CASCADE, and CS-617's build guard still passes.
- The CSG example (the kernel switch between SMLib and Open CASCADE) registers the adapter through the kernel seam's public API, the same way a host would register its own kernel: no internal import, no special case in core.
- Where that is awkward or impossible today, the seam is fixed so it isn't: a host can plug in a modeling kernel as cleanly as the example does. What changed is recorded for the API review.
- `npm run surface` is rerun and `api/surface.txt` committed; the B-rep and CSG tests pass, and the example's Lab or Dyno checks match the previous commit.

## Notes

The owner, 2026-11-30: "move the adapter to the examples, also a good test of how hosts might plug modular code like this into the engine in a seamless way." It follows CS-310 (Open CASCADE never ships; examples load it via setup). CS-617's executor found the adapter in core: it holds no Open CASCADE code, but calls a library loaded at run time.

Not decided here: SMLib's place (it stays in core), or the kernel interface's wider design (`docs/design/breps-and-geometry-queries.md`).

## Note (2026-12-04)

The README part of done-when bullet 1 is met by CS-932 (the owner's three-way README split: a user README for packages/cesium, setup and data notes, Open CASCADE included, in tools/dyno/README.md, module notes in docs/ and the handbook, and a test that refuses setup text, Dyno and Open CASCADE in any packed README). CS-1674 leaves packages/cesium/README.md's wording to it.
