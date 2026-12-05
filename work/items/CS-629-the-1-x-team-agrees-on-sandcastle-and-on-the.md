---
id: CS-629
title: The 1.x team agrees on Sandcastle and on the @cesium/core and @cesium/gltf names
kind: external
state: planned
created: 2026-11-17
project: CS-628
waiting_on: The 1.x team
---

## Done when

- The 1.x team has agreed how `packages/sandcastle` hosts 2.0's examples, and whether 2.0 may use `@cesium/core` and `@cesium/gltf`.

From the owner's release planning on 2026-11-17: `docs/decisions/2026-11-17-release-plan-and-parity.md`.

## Agenda: the `@cesium/core` name clash (from CS-1444)

For the 1.x team's answer on `@cesium/core`: 1.x's registry package of that name (0.1.x) declares an ambient module, `declare module "@cesium/core"`, so once a host's TypeScript program loads it, it shadows 2.0's `@cesium/core` for the whole program, including inside `cesium`'s declarations. At run time, `cesium`'s `browser` export condition keeps a bundler off the bare name. What a host does today is in `docs/hosts/core-name-clash.md`. An agreement on the name (CS-616) is the only fix that removes the clash for types.
