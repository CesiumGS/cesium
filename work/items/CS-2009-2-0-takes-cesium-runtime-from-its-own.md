---
id: CS-2009
title: "2.0 takes cesium-runtime from its own repository: one pinned release, cesium-runtime/ removed, and the checks that read the folder retargeted"
kind: work
state: proposed
created: 2026-12-07
project: CS-1648
needs: [CS-2008]
---

> **Proposed.** Source: the owner's plan to move cesium-runtime into its own repository, 2026-12-07 (CS-1779's answers: own repository before outside use, and 2.0 pins one exact runtime release until 1.0). Why now: once the new repository has a release, this repository holds a second copy until 2.0 switches. Unblocks: one source of truth for the runtime. Decider: owner. Filed 2026-12-07.

## Done when

- 2.0 takes one exact cesium-runtime release and still ships it only inside `@cesium/core`'s tarball, with `@cesium/runtime-wasm` private as today. The release carries the built module, the shader module, the job types, the decoded tile's reader and the vector records 2.0's tests read.
- `cesium-runtime/` is removed from this repository, along with its `pnpm-workspace.yaml` entry, the `runtime*` scripts in `package.json`, and the runtime job in `.github/workflows/ci.yml`.
- The checks that read the folder are retargeted to the pinned release, or move to the new repository, as CS-2008's list says. These include `test/runtimeWorkspace.test.ts`, `test/importBoundary.test.ts`'s `BUNDLED_ASSETS`, the record tests (`runtimeMathRecord`, `runtimeTimeRecord`, `runtimeEphemerisRecord`, `runtimeTimeChannelRecord`, `test/evidence/runtimeRecord.test.ts`), `test/affected.ts`'s inputs, `scripts/checkBundle.mjs` and the Lab pages under `bench/`.
- The handbook's architecture, scene and shading tabs say where the runtime lives.

## Not decided here

- How the release is delivered: a git tag, a tarball from the new repository's CI, or a registry package. That is the owner's call when the new repository publishes.
