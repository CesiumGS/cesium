---
id: CS-1445
title: Worker assets survive Vite's pre-bundling, or a tested recipe for hosts
kind: work
state: planned
created: 2026-11-25
project: CS-199
---

> **Planned at the owner's word (2026-11-25, "plan both"): tiles fail silently for a host, which can't diagnose it.** Proposal text follows. Source: a host application's report from using 2.0 through a packed set (built at 1e2faf0819), relayed on 2026-11-25. Why now: Vite's pre-bundling of `@cesium/next` breaks its worker URLs (`new URL("../assets/worker-*.js", import.meta.url)`). Nothing is reported, and tiles never load. Size: small to medium. Decider: owner. Filed 2026-11-25.

## Done when

- The finding is checked first against current main (bf1eaf1192 or later), since later merges may have changed it. If it no longer reproduces, the item closes with the evidence.
- Either the worker assets survive pre-bundling (for example, referenced so bundlers keep them), or the docs give a tested recipe: exclude `@cesium/next` from `optimizeDeps` and allow its folder in `server.fs.allow`.
- An example app on Vite's dev server loads tiles with the default config or with the documented recipe, in a test.
