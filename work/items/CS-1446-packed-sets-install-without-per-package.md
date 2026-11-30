---
id: CS-1446
title: Packed sets install without per-package overrides, and list their license
kind: work
state: planned
created: 2026-11-25
project: CS-609
needs: [CS-938, CS-617]
---

> **Planned at the owner's word (2026-11-26): keep `@cesium/core` (CS-616), and make packed sets install as a published release would, through a local npm registry.** Proposal text follows. Source: a host application's report from installing packed set bf1eaf1192, relayed on 2026-11-25. Why now: each pack depends on its siblings at an exact, unpublished version (2.0.0-poc.0). The host needed 18 scoped pnpm overrides, renamed for every new set. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- A packed set is published to a local npm registry (for example Verdaccio, run locally and outside the repository), so a host installs plain versions with no name overrides, exactly as from npm. 1.x's own `@cesium/core` 0.x then keeps resolving for 1.x tooling in the same tree. The new tool is named as a dependency for the owner's yes before it lands.
- The set is tested by installing it into a scratch project that also depends on 1.x tooling, with npm and pnpm, and both majors of `@cesium/core` resolve.
- The manifest lists the license, or the set folder holds one copy (every tarball already ships LICENSE.md).

Needs CS-617 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: Packed sets depend on siblings at an exact version; the lockstep scoped set and umbrella from CS-617 are what the local registry publishes.
