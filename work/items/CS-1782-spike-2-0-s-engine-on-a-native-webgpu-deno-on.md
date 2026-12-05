---
id: CS-1782
title: "Spike: 2.0's engine on a native WebGPU (Deno on wgpu, Node on Dawn): what runs, and the Lab's parity suites against the browser"
kind: work
state: in-progress
created: 2026-12-04
project: CS-1456
needs: [CS-1778]
claimed_by: orch-11-CS-1782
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

## Result (2026-12-04)

Partial. Done: the Electron run (a gallery example in a window and the seven Lab parity suites that need no ion token) and the Node probe. Outstanding: the Deno run, the Node-on-Dawn run, their parity comparisons against the browser, and Q2's decision (which host ships). The outstanding runs need the owner's install decision (Q1): Deno and Dawn's `webgpu` package aren't installed on the machine. Write-up: `spikes/native-webgpu/README.md`. Electron 45 ran a gallery example in a window and the seven Lab parity suites that need no ion token. All cases passed, and 410 of 414 numbers match the browser's exactly; the four that differ are most likely float rounding between two Chromium versions' Dawn and Tint builds, not run-to-run noise (a browser on Electron's Chromium version would confirm it). So neither ran. In Node, the engine's module graph loads and `Engine.create()` stops only for want of a device. A native host needs three engine seams: a GPU handed in, a presentation target and tick loop the host drives, and image decoding without a 2D canvas. Recommended: Deno on wgpu for the native viewer, Electron for desktop apps now, Node on Dawn for headless use; a Rust viewer on wgpu stays the fallback. Not decided here: which host ships.
