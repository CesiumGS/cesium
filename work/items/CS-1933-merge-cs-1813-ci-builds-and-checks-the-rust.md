---
id: CS-1933
title: "Merge CS-1813: CI builds and checks the Rust runtime the way the owner's machine does"
kind: decision
state: done
created: 2026-12-05
project: CS-10
decider: owner
answer: "A: merge (Recommended): CI runs the runtime checks on every push and pull request, strict about AVX/FMA; a follow-up confirms the first green run on GitHub"
answered_at: 2026-12-05T17:56:48Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1813? It changes .github/workflows/ci.yml's runtime job: one step fetches the crates both Cargo.lock files pin (checksums checked), then the job runs the Rust tests, checks the committed WebAssembly module and C header against their sources, compares the math library's results bit for bit between x86_64 (with AVX and FMA, which the Mac can't test) and WebAssembly, and links and runs the C test program on Linux. Third-party build scripts and proc macros (naga's, serde's, cbindgen's and their dependencies') now run in CI, with read-only contents and no secrets. The job's limit goes from 20 to 30 minutes.

Branch hitld/CS-1813-ci-runtime-job (5e739dccf4), green in merge train UUUUU (full suite and both runtime --check scripts) on 2026-12-05 after an Opus review (its Important: the workflow header now says build scripts run in CI). The runtime job is very likely red today: it builds naga and pxfm offline without fetching them first. Nothing here has run on GitHub yet; a follow-up item confirms the first green run (AVX/FMA paths, the C test under gcc, the wasm byte match). CS-57 (CS-1901) edits the same job: merge CS-1813 first, then CS-57 drops its own fetch step and folds its two naga steps in. Dependabot covers only actions and npm, not the Rust crates (CS-1900 asks about cargo deny).

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge: CI runs the runtime checks on every push and pull request; CS-57 rebases onto it.
- B. B. Merge without the AVX/FMA requirement: A round drops --require-avx-fma, so a runner without the features can't fail the job, and the AVX/FMA paths go untested.
- C. C. Hold: The runtime job stays as it is (likely red).

Recommended: A. Merge. It makes the runtime job meaningful and green, tests what the Mac can't, and keeps the check strict; GitHub's x86_64 runners report both features in practice.

If unanswered by 2026-12-08T12:00:00Z: C. Hold.

## Answer

The owner chose A through the question tool on 2026-12-05. CS-1813 merges, then CS-57 (CS-1901) rebases onto it.
