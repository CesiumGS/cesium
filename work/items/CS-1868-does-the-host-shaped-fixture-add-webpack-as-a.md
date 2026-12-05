---
id: CS-1868
title: "Does the host-shaped fixture add webpack as a dev dependency?"
kind: decision
state: done
created: 2026-12-05
project: CS-199
decider: owner
answer: "Add webpack, pinned (Recommended): a pinned dev dependency, after a security review as for other new dependencies (CS-1792); its manifest change is the owner's merge"
answered_at: 2026-12-05T08:29:13Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1471 (the host-shaped fixture) builds a small host from packed tarballs with Vite and esbuild, offline. webpack isn't in the lockfile, so building with it needs a new dev dependency. Options: (a) add webpack, pinned; (b) rspack as a webpack-compatible stand-in; (c) skip webpack. Source: CS-1471's report, relayed by orch-11.

## Answer (the owner, 2026-12-05)

"Add webpack, pinned (Recommended)". CS-1869 builds it.
