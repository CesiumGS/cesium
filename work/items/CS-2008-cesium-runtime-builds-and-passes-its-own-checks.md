---
id: CS-2008
title: cesium-runtime/ builds and passes its own checks from a copy of the folder alone, and the move list in docs/orchestration/cesium-runtime-move.md is checked against it
kind: work
state: done
created: 2026-12-07
project: CS-1648
claimed_by: orch-11-CS-2008
---

> **Planned** by the owner on 2026-12-07: "what else from the runtime work can we do? we don't need to do all of it before we move to the other machine, but if there's anything that might be useful, lets do it". Source: the owner's plan to move cesium-runtime into its own repository (CS-1779's answer: "Own repo, before outside use"). Why now: the move should be a copy of one folder plus a known list of 2.0's files to change, not a hunt. Unblocks: CS-2009 and the new repository's first commit.

`cesium-runtime/README.md` says nothing in the folder reads a file outside it, and `test/runtimeWorkspace.test.ts` checks imports both ways. Nobody has yet built and checked the folder with nothing around it.

## Done when

- A copy of `cesium-runtime/` alone, in a scratch folder outside any git repository, builds and passes every check it has. That means `cargo test --workspace` with the pinned toolchain, `scripts/build.mjs --check`, `scripts/build-shader.mjs --check`, `scripts/header.mjs --check`, `scripts/ctest.mjs` where a C compiler exists, and `scripts/math-vectors.mjs`. Each command and its result goes in the report.
- Every gap is fixed inside the folder, or listed with the reason it can't be. A gap is anything the copy needs from the repository root: a Node package, a root script, a lint or prettier config, a file under `test/` or `bench/`, the CI job's setup, or the workspace's `pnpm` entry.
- The checks that live outside the folder but test only the runtime get a home inside it, or are listed as moving. One example is `test/runtimeLayering.test.ts`, which reads each crate's `Cargo.toml`.
- `docs/orchestration/cesium-runtime-move.md`'s file list is corrected to what this item found: what moves, what stays in 2.0, and what 2.0 replaces.
- The CI job's steps for the runtime (`.github/workflows/ci.yml`, an owner path) are listed as the new repository's CI. This repository's CI is not changed here.

## Not decided here

- How 2.0 consumes a release after the move, and removing `cesium-runtime/` from this repository: CS-2009.
- The new repository's name, license, history and publishing: the owner, when it's created.
