---
id: CS-1449
title: May Cesium IR's CI run Z3, Kani and cargo-fuzz?
kind: decision
state: done
created: 2026-11-25
project: CS-10
decider: owner
answer: A
answered_at: 2026-11-26T03:06:03.367Z
answered_via: question-tool
answered_by: owner
---

## Question

May Cesium IR's CI run Z3 (to prove the rewrite and constant-folding rules exact in binary64), Kani (model checking) and cargo-fuzz (fuzzing) on the Rust checking reader? They run in CI only, never in builds, and cargo-fuzz needs nightly Rust in CI. Raised by CS-1438's design note (build or reuse across the Cesium IR stack), relayed by orch-11 on 2026-11-26. It is a security and CI change with no precedent.

## Options and recommendation

- A. All three, in CI only.
- B. cargo-fuzz only.
- C. None for now.

Recommended: A.

## Answer

Recorded in the front matter.
