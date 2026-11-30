---
id: CS-1660
title: handbookData.mjs writes the API reference from packages/cesium, not the repository root, so it isn't empty
kind: work
state: planned
created: 2026-11-29
project: CS-199
---

## Done when

- `handbookData.mjs` passes `writeReference` the package it documents (`packages/cesium`), not the repository root, and the handbook's API reference lists the umbrella's exports again.
- A test fails if the reference comes out empty.

## Notes

Found by CS-269's executor (2026-11-30); seen at the base commit too. Related: CS-619 (the API reference for every package).
