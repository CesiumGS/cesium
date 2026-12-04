---
id: CS-373
title: "Slang ahead of time for apps: a CLI and a bundler plugin"
kind: work
state: planned
created: 2026-11-13
project: CS-10
needs: [CS-61]
---

**Proposal** (CS-686). Source: later, a copy of the follow-up list in `docs/design/shaders.md`, "Later (with the 2.0 package's tooling)", made by the 2026-11-13 plan migration. Why now: Nothing committed needs it; no release on the ladder names it. It also waits on CS-61. Rough size: large, a project of its own. Decider: the owner. Filed: 2026-11-13.

## Done when

- `npx @cesium/next slang` and a Vite or Rollup plugin compile an app's Slang at the engine's pinned version into WGSL and `CustomShader` declarations, reporting version mismatches in the author's terms.
- WESL modules link in the same plugin, into plain WGSL beside Slang's output.

Detail: `docs/design/shaders.md`, "Later (with the 2.0 package's tooling)".

## Note (2026-11-25)

~~Under the owner's CS-1400, the CLI and bundler plugin emit Cesium IR, not WGSL, through CS-1401's Slang front end.~~ Struck on 2026-11-29: CS-1458 supersedes it. The output is WGSL and declarations, as first written, and WESL modules link in the same plugin (`docs/design/wgsl-input.md`, sections 3.3 and 7).

## Note (2026-12-04, alpha.1)

Committed into CS-1771 (cesium-runtime styling and shading: the later work) in alpha.1, on the owner's word, triaging proposals left waiting.

What exists already: `scripts/slangShader.mjs` compiles an app's Slang custom shader stages to WGSL at build time, as a script with typed attributes, metadata and uniforms. This item adds the CLI under the package's name, the bundler plugin and WESL linking around it, and reuses that script rather than starting again.
