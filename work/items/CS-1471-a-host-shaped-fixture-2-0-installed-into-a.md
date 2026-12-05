---
id: CS-1471
title: "A host-shaped fixture: 2.0 installed into a small host app under common bundlers, and a host-scale feature corpus in Dyno"
kind: work
state: planned
created: 2026-11-27
project: CS-199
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
