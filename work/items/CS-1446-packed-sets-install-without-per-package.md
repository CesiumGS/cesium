---
id: CS-1446
title: Packed sets install without per-package overrides, and list their license
kind: work
state: proposed
created: 2026-11-25
project: CS-609
needs: [CS-938]
---

> **Proposal.** Source: a host application's report from installing packed set bf1eaf1192, relayed on 2026-11-25. Why now: each pack depends on its siblings at an exact, unpublished version (2.0.0-poc.0). The host needed 18 scoped pnpm overrides, renamed for every new set. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- A packed set installs from its folder without per-package overrides. That can be siblings depending on each other by a range or `file:` path within the set, or one bundled install entry, as `scripts/packSet.mjs` chooses. The set is tested by installing it into a scratch project with npm and pnpm.
- The manifest lists the license, or the set folder holds one copy (every tarball already ships LICENSE.md).
