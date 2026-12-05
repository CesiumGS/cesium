---
id: CS-1782
title: "Spike: 2.0's engine on a native WebGPU (Deno on wgpu, Node on Dawn): what runs, and the Lab's parity suites against the browser"
kind: work
state: planned
created: 2026-12-04
project: CS-1456
needs: [CS-1778]
---

> **Proposal.** Source: CS-1457's design note and CS-1778's answer (the owner, 2026-12-04: our native viewer is 2.0 on a native WebGPU). Why: it lets native apps and OS binaries use the 2.0 renderer without a browser. Size: medium. Decider: owner. Filed 2026-12-04.

## Done when

- 2.0's engine runs a gallery scene headless and in a window on a native WebGPU: Deno on wgpu, and Node on Dawn, or says what stops each.
- The Lab's parity suites run there and are compared with the browser, with any difference explained.
- The report says what a native host needs that the browser gave for free (workers, fetch, canvases, fonts, the WebAssembly loader) and what 2.0 would change for it.
- Electron needs nothing new: it already runs 2.0 through its own Chromium. The spike says so with one run.
- Options for the native host, with a recommendation, come back to the owner. A Rust viewer on wgpu is the fallback if neither works.

## Note (2026-12-05, committed)

Committed into CS-1786 in alpha.1 on the owner's word ("yes", asked whether to commit the three cesium-runtime follow-ups into alpha.1).
