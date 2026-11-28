---
id: CS-1468
title: Merge CS-1324, the styling runtime's Rust workspace and its WebAssembly package, loaded as job types
kind: decision
state: done
created: 2026-11-27
project: CS-190
decider: owner
answer: "A. A. Merge it: It joins the next batch and merges with merge-item.sh once the batch's full suite passes; the next push runs CI's new runtime job."
answered_at: 2026-11-28T05:17:54.522Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1324 into main? A self-contained Rust workspace (cesium-runtime/, pinned toolchain 1.100.0, no third-party crates) builds a 15.7 KB WebAssembly module that core ships in its own tarball and loads as worker job types (one trivial job, scale, with transferred buffers); CI gains a runtime job.

Owner paths, as the item planned: .github/workflows/ci.yml gains a runtime job (rustup installs the pinned toolchain from rust-toolchain.toml, then cargo test --offline --locked and build.mjs --check; no secrets, no new permissions, actions pinned to the same SHAs, persist-credentials false, its only network step the toolchain install, no push or publish); package.json gains runtime scripts and the workspace; pnpm-workspace.yaml and the lockfile follow; packages/core/package.json pins @cesium/runtime-wasm exactly as a devDependency its build copies into dist. The built module is committed, as generated shaders are, and build.mjs --check rebuilds and compares bytes, failing closed. Risk to know: byte identity between this Mac's build and CI's Linux build is unverified (nothing runs CI from here); if it differs, the runtime job goes red on the first push after merge, and the design note names the fallback (compare exports and a behavior check). The job types load only through the page's fetch (context.fetch, the page's provider, the job's scope), the module's URL is pinned in the job types' own URL so a payload can't choose a module, errors carry no URL, @cesium/runtime-wasm is in the changesets ignore list, and checkBundle keeps the job types' code out of a globe-only Viewer. Reviews: Opus found no Important; one pass of Minors; a Sonnet scoped check found no new Important (notes: the shared module load takes the first job's signal, so a canceled first job fails the others waiting once and the next job reloads; the unsigned-pointer read and the compile-time version stop have no regression test). Dyno: the stylingRuntime Lab harness ran at the first commit (2026-11-25T09-29-40-107Z-apple-metal-3); a rerun after the fetch change is queued for quiet (m-2026-11-25T17-09-33-576Z-6b5a). Your answer to whether the runtime package is published on its own, 'Inside @cesium/core', is what the branch does: the module ships only inside @cesium/core's tarball, private, with no public name or version, and out of changesets. Overlap: CS-363 (packaging) also changes WorkerPool.ts and checkBundle.mjs; whichever merges second runs checkBundle and checkNoBuildPages on its replay. Handbook: the architecture tab's 'The styling runtime'. Changeset: @cesium/core patch. At your word, cesium-runtime/README.md opens by saying the directory is designed to move to its own repository (shipping only inside @cesium/core, no public name or version, no imports from the rest of this repository, enforced by test/runtimeWorkspace.test.ts and importBoundary's BUNDLED_ASSETS exception), and the top-level README notes it. A gate round made StylingRuntime's declaration published (it is in no entry point), so WorkerPool's published type compiles. Checked by the orchestrator on the replay d17ee4ab6d (changed lines identical to the branch's). Under your batch rule, the full suite runs once on the batch before any merge. CS-1458 makes Cesium IR a private lowering inside cesium-runtime, so CS-1459 may rename or fold this workspace's IR crate; the workspace, the wasm build, CI's Rust step, the worker job types and the size and start-time measurements stand as they are.

Rule basis: security. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next batch and merges with merge-item.sh once the batch's full suite passes; the next push runs CI's new runtime job.
- B. B. Hold it: Nothing merges; the styling runtime stays a design.

Recommended: A. Merge it. It meets the done-when, the CI job adds no secret, permission or network beyond the pinned toolchain, and both reviews found no Important; the Linux byte-identity risk fails closed with a named fallback.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
