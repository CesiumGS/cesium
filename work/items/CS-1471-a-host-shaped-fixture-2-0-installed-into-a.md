---
id: CS-1471
title: "A host-shaped fixture: 2.0 installed into a small host app under common bundlers, and a host-scale feature corpus in Dyno"
kind: work
state: in-progress
created: 2026-11-27
project: CS-199
claimed_by: orch-11-CS-1471
---

> **Proposal** (CS-686). Source: the chief of staff's review of a host application's findings, asked for by the owner on 2026-11-28 ("do they point to architectural shortcomings we should address?"). Why now: the rest of the findings are integration and scale problems a host hit first:

- CS-1444 and CS-1448: an export condition, and a type declaration clash with 1.x's package;
- CS-1445: worker assets broken by Vite's pre-bundling;
- CS-1442: thousands of one-feature primitives in one tile, each declaring the full table.

Our tests install nothing into a real app and use small feature tables. Related: CS-1446 (packed sets through a local registry) and CS-338 (per-element overrides at scale). Size: medium. Decider: the owner (new CI work). Filed: 2026-11-28.

## Done when

- **A host fixture:** a small app outside the workspace installs the packed set (through CS-1446's local registry, once it lands), builds with Vite and with webpack, and runs a smoke test in a browser: create, load a tileset, pick, destroy. It runs in CI and before a release.
- **A host-scale corpus in Dyno:** synthetic content shaped like hosts' content. That means tiles of thousands of one-feature primitives that each declare the full table, tables of tens of thousands of rows, and millions of features across a tileset. Picks, styles and loads are measured on it, with budgets.
- CS-1442's shape is the corpus's first case.

## Note (2026-12-05, committed)

Committed into CS-621 (alpha.1) on the owner's word, triaging host-found proposals: "Commit all three (Recommended)".

## Progress (2026-12-05, orch-11-CS-1471, partial)

Landed on this branch, all offline and hermetic:

- `test/hostInstall.ts` installs the packed set into a small host folder outside the checkout, as `npm install --offline` with the `@cesium` scope pointed at an unreachable address.
- `test/hostFixture.test.ts` bundles that host under Vite and under esbuild (the repository's own, so the host needs neither), checks the Vite output holds the workers' scripts and wasm and no source-condition leak, and runs the host's code from the installed set on the fake GPU: create, load a tileset, pick, destroy.
- `test/hostCorpus.ts` and `test/hostScale.test.ts` hold the host-scale feature check: a tile of 3000 one-feature primitives that each declare 50,000 rows, and 40 tiles of such tables (two million declared rows). They count keys computed (work), never time.

Not done, and why (each is for the main session to file or decide):

- **webpack:** it is not in the lockfile, so a webpack build needs a new dev dependency (the owner's merge).
- **A browser run** of the host (`test/hostFixture/page.js` is the page): needs the `gpu` lock and a browser tool the repository doesn't have a command for; the Node run stands in.
- **esbuild asset URLs (unverified):** esbuild may not rewrite `new URL("../assets/worker-*.js", import.meta.url)`, so an esbuild host would copy the assets itself. The esbuild test proves only that the bundle builds, not where workers load from.
- **CS-1445's dev-server pre-bundling case:** not covered; the fixture runs built output only.
- **Running in CI and before a release**, and CS-1446's local registry (the fixture installs from file tarballs instead).
- **The Dyno corpus with budgets:** picks, styles and loads measured as Dyno runs. `test/hostCorpus.ts` is the data for it; the suite and budgets are a Dyno change.
