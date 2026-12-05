---
id: CS-1782
title: "Spike: 2.0's engine on a native WebGPU (Deno on wgpu, Node on Dawn): what runs, and the Lab's parity suites against the browser"
kind: work
state: done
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

## Result (2026-12-05, one account after round 3)

Done. Electron, Node on Dawn and Deno on wgpu all ran 2.0, and each host's window says what stops it. Write-up: `spikes/native-webgpu/README.md`.

**Round 1: Electron and a Node probe.** Electron 45 ran a gallery example in a window and the seven Lab parity suites that need no ion token. A Node probe showed the engine's module graph loads and `Engine.create()` stops only for want of a device. A native host needs three engine seams: a GPU handed in, a presentation target and tick loop the host drives, and image decoding without a 2D canvas.

**Round 2: Dawn.** After the owner approved `webgpu@0.6.2` and `electron@45.6.1` (CS-1832):

- Node on Dawn renders 2.0 headless (a box, and the Lab parity scene's eight 2.0 images), with an idle stub Worker, so no content loads yet. Dawn's package has no window.
- Electron 45.6.1 and Node on Dawn give the browser's bytes exactly on the parity scene's 2.0 images (0 pixels differ in all eight).
- Electron 45.6.1 on the seven token-free Lab suites: 405 of 414 numbers match the browser's. The differences are float rounding between two Tint builds (45.6.1 gives exactly 45.0.0's values). One `customShader` case failed in one run and passed in the rerun: it varies from run to run, not between hosts.
- The Dawn run found an engine bug: the GPU timer reads a buffer `engine.destroy()` may already have destroyed (an unhandled rejection, which ends a Node process).
- Install footprint: Electron's `install.js` downloads the binary zip for Electron 45.6.1 from Electron's GitHub releases (github.com/electron/electron/releases), checksum-verified, besides the npm tarball. pnpm 11 skips install scripts, so it was run by hand. The owner confirmed this download (CS-1832, 2026-12-05).

**Round 3: Deno 2.9.6 (CS-1875).** npm's newest `deno` is 2.9.6, and the owner approved that version and source (CS-1875). Earlier text that named 2.9.8 is superseded.

- Deno renders 2.0 headless from a bundle of the engine's source, with its own module workers and nothing stubbed. It draws a box, and the parity scene's eight 2.0 images are the browser's bit for bit (0 pixels differ in all eight), as Dawn's are at the same commit.
- Deno's window surface exists, but a panic came in `raw-window-metal` 1.1.0 when making one over an AppKit window made by hand through FFI, with a plain and a layer-backed view alike. No tick was drawn. The spike doesn't show whether Deno or that hand-made window is at fault.
- Deno's install downloads nothing outside npm: its binary is the npm package `@deno/darwin-arm64` 2.9.6.

**Owner's answers.** Q2 (CS-1876): Node on Dawn for tests first, Electron for desktop apps, and the windowed host after the Deno run. CS-1877 builds the engine seams.

**Recommendation.** Dawn plus a window package for the windowed host, because it keeps one WebGPU implementation from the browser to the tests to the viewer. This rests on that one-implementation reasoning, not on a probe: the spike probed no Dawn binding with a window. Deno stays the alternative if its surface draws from a windowing library's window. Both next probes need a native dependency, so they are the owner's call.

**Open.** Which host carries the windowed viewer. Not decided here.
