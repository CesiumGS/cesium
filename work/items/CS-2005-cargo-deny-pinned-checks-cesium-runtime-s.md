---
id: CS-2005
title: "cargo deny, pinned, checks cesium-runtime's crates in CI: RustSec advisories, licenses (no MPL), banned crates and sources"
kind: work
state: done
created: 2026-12-07
project: CS-1648
needs: [CS-1900]
claimed_by: orch-11-CS-2005
---

> **Planned** by the owner on 2026-12-07, answering CS-1900 "A: cargo deny, pinned (Recommended)". The owner's CS-1897 answer ("A: merge, audit later") makes this a gate: it runs before any engine path runs a text job.

Today nothing checks cesium-runtime's crates against advisories: the crate reviews are done by hand, `tests/supply.rs` holds the reviewed set, and Dependabot covers only GitHub Actions and npm.

## Done when

- cargo deny, at one pinned version, runs in the runtime's CI job (an owner path: `.github/`), with a checked-in `deny.toml`.
- It checks RustSec advisories, licenses (refusing MPL in what ships, links or is vendored, with build tools that only generate files allowed, per AGENTS.md), banned crates and allowed sources.
- It passes on main, and a planted advisory or an MPL crate in a test fixture fails it.
- The crate-review practice (CS-1792) names it, and the reviews no longer recall advisory IDs from memory.
