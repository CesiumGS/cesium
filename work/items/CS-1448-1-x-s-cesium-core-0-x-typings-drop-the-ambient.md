---
id: CS-1448
title: 1.x's @cesium/core 0.x typings drop the ambient declare module
kind: external
state: planned
waiting_on: CesiumJS 1.x
created: 2026-11-25
project: CS-19
---

> **For the 1.x team (project CS-19, follow-ups for other teams).** Source: a host application's report from installing a 2.0 packed set, relayed on 2026-11-25. The owner, 2026-11-26, kept the `@cesium/core` name for 2.0 (CS-616, CS-880) and asked that the 1.x side fix this at its source.

## Done when

- 1.x's next `@cesium/core` 0.x release ships typings without an ambient `declare module "@cesium/core"`, declaring only real modules. Today the ambient declaration is global in TypeScript, so a host whose compile loads 0.1.x's typings sees them collide with 2.0's `@cesium/core` types, even when the two majors install side by side.
- The release is checked by compiling a scratch project that depends on both 1.x tooling and 2.0's `@cesium/core`.
- First, the published 0.1.1 tarball is read to confirm the ambient declaration, since this comes from the host's report.
