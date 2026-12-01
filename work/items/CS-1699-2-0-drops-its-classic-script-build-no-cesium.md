---
id: CS-1699
title: "2.0 drops its classic-script build: no cesium-next.js and no global; pages without a build step use the browser ES modules"
kind: work
state: done
created: 2026-11-30
project: CS-615
claimed_by: orch-11-CS-1699
---

## Done when

- The classic-script build is removed: `scripts/build/classic.mjs`, `classic.d.mts`, `classicEntry.ts`, its step in `scripts/build.mjs` and `scripts/build/browser.mjs`, and `dist/browser/cesium-next.js`. No 2.0 build sets a page global.
- Its tests and checks go or change with it: `test/classicScriptUrl.test.ts`, the classic page in `scripts/checkNoBuildPages.mjs`, and the classic case in `test/occtGuard.test.ts`. The browser ES module files (`cesium.mjs` and `cesium-*.mjs`) keep their no-build-step check.
- Docs for pages without a build step (`docs/hosts/`, the package READMEs, the handbook's Docs page, CS-1276's record of CS-363's packaging) say to load `cesium.mjs` with `<script type="module">`, and that 2.0 has no global, so 1.x's `Cesium` global can share a page with it.
- A changeset names the umbrella and says the classic build is gone. A fresh clone builds and tests with one command.

## Notes

The owner, 2026-11-30, asked how Dyno shows two 1.x viewers side by side. It loads 1.x as the page global `Cesium`, one build per page, and 2.0 as ES modules with no global. Asked what the classic build and its global (`cesium-next.js`, `CesiumNext`) should become after the umbrella's rename (CS-1697), the owner chose "Drop the classic build": "2.0 ships ES modules only (plus the browser .mjs files); no global at all."

Runs before the bundle: the owner, 2026-11-30, "pull the classic build drop into the bundle, too". It runs after CS-1697 (the rename) and beside or after CS-1696 (the ion entry), whichever touches `scripts/build/browser.mjs` last merges main first.

Not decided here: the umbrella's name (CS-1697, done); the browser build's ion entry (CS-1696).
