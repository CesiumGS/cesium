---
id: CS-1905
title: "In browsers, who creates the GPU device the runtime's executor shares: the host, or the executor?"
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "A: host creates, hands in (Recommended): 2.0 creates its device and hands it to the executor through a small wgpu addition proposed upstream (wgpu issue 4067), carried as a patched, separately reviewed pin until upstream takes or refuses it (CS-1916)"
answered_at: 2026-12-05T16:31:05Z
answered_via: question-tool
answered_by: owner
---

> **Source:** CS-1853's design, `docs/design/styling-pipeline.md` (merged 2026-12-05 at e36b19c3e8), relayed by orch-11. Section 11, decision 2. Checked with `hitld rights who` (decider: owner) and `hitld precedent match` (no candidates). Basis: blast radius (architecture across 2.0 and the runtime), with a security part in option A's patched dependency.

## Question

In browsers, who creates the GPU device that cesium-runtime's executor shares with 2.0: the host, handing it in, or the executor, handing it to the host? It moves the ownership of 2.0's device, its startup and its recovery after a lost device (the note's sections 4.1 and 10.1).

## Options and recommendation

- **A (recommended):** the host creates the device and hands it in, through a small wgpu addition that wraps a host's `GPUDevice`, proposed upstream (wgpu issue 4067) and carried as a patched, separately reviewed pin until upstream takes or refuses it (CS-1916).
- **B:** the executor creates the device through wgpu as released. 2.0 gives up its own adapter facts and its own recovery, and loads wgpu on every page.
- **C:** a split: 2.0's own device until the first style that needs the GPU path, then B's device through 2.0's recovery path.

## Answer

The owner chose A through the question tool on 2026-12-05. So CS-1916 (the wgpu addition) moves from proposed to planned, and CS-1910 (the executor) needs it.
