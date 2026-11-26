---
id: CS-1444
title: A browser export condition for @cesium/next, and the @cesium/core name clash documented
kind: work
state: proposed
created: 2026-11-25
project: CS-199
---

> **Proposal.** Source: a host application's report from using 2.0 through a packed set (built at 1e2faf0819), relayed on 2026-11-25. Why now: `@cesium/next`'s default entry re-exports a bare `@cesium/core`, so a host that also has another package of that name (1.x's registry `@cesium/core` 0.1.0 declares an ambient module `@cesium/core`) gets the wrong core under bundlers and TypeScript. `dist/browser` avoids it but isn't named in `package.json`'s exports. Related: CS-616 and CS-629 (the `@cesium/core` name and the 1.x team). Size: small to medium. Decider: owner. Filed 2026-11-25.

## Done when

- The finding is checked first against current main (bf1eaf1192 or later), since later merges may have changed it. If it no longer reproduces, the item closes with the evidence.
- `@cesium/next`'s `package.json` has a `browser` export condition pointing at `dist/browser`, and the packed checks cover it.
- The clash with the other `@cesium/core` is named in CS-629's agenda, and the docs say how a host that has both resolves it.
