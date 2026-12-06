---
id: CS-2002
title: The runtime's C interface exports the feature-table input, the result columns and a decoded tile's property tables as Arrow C Data Interface arrays, with a test that reads each through nanoarrow
kind: work
state: proposed
created: 2026-12-05
project: CS-1648
needs: [CS-1941]
---

> **Proposed.** Source: CS-1941's decisions, 2026-12-05. The owner answered 7.1 "B: C export, per content (Recommended)" and, on when to build it, "When a host asks (Recommended)". Start condition: only when a native host asks for Arrow. Unblocks: a C++, C# or Python host reading the runtime's tables with its own Arrow tools and no binding of its own. Decider: owner. Filed 2026-12-05.

The design is `docs/design/arrow-and-geoarrow-for-runtime-payloads.md` (CS-1941), section 7. Arrow buys interop for native hosts, not speed or safety; the cost is a second export path to keep in step with the runtime's own formats.

## Done when

- The C interface exports the feature-table input, the result columns and a decoded tile's property tables as `ArrowSchema` and `ArrowArray`, beside the runtime's own formats, which stay primary.
- A test in the C crate reads each export through nanoarrow and checks it against the runtime's own form.
- The item's first step decides 7.4, which code makes the export: written from the specification (the note's recommendation) or arrow-rs's `ffi` feature after a CS-1792 review. The owner left this "Decide when built".

## Not decided here

- Arrow-compatible layout as a rule: none (7.2 B). Each payload chooses the layout its use needs.
- GeoArrow: none now (7.3 A).
- The harness's native arm: its own follow-up, after this.
