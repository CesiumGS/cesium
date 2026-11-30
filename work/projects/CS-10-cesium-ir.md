---
id: CS-10
title: "Shading and styling input: WGSL, Slang and cesium-runtime's private lowering"
kind: project
state: planned
created: 2026-11-13
owner: owner
plan: docs/design/wgsl-input.md
---

## Summary

**Shading and styling input** (`docs/design/wgsl-input.md`, which supersedes the plan `docs/superpowers/plans/2026-11-13-cesium-ir.md` and parts of `docs/design/core-ir.md`). WGSL is the engine's input for styling and shading, and Slang is the authoring format (CS-1458 A, CS-1460 A). The engine validates page WGSL, links by name and writes each renderer's code, with naga in a lazily loaded shader module. cesium-runtime lowers the styling languages to a small, private Rust tree and hands the engine WGSL, declarations and data. There is no public, versioned format, and the name "Cesium IR" is retired (CS-1539 A). The route compiler keeps its own private TypeScript IR (CS-1535 C), and its items moved to the transform graph (CS-17).

## Note (2026-11-29, the WGSL restructure)

Retitled from "Cesium IR" (CS-1539 A), with `docs/design/wgsl-input.md` as its plan. Section 12 of the note gave every item its disposition, applied on 2026-11-29.
