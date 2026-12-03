---
id: CS-1737
title: How does the browser read USD's BrepArray? (CS-576)
kind: decision
state: done
created: 2026-12-02
project: CS-193
decider: owner
answer: "Subset reader + adapter (Recommended): A: in the browser, Dome's case refused by name; offline conversion for the tiler; ask writers for UV trim curves."
answered_at: 2026-12-03T03:12:44Z
answered_via: question-tool
answered_by: owner
---

## Question

From CS-576's spike: the subset reader plus a TypeScript adapter (21.1 KiB Brotli, no dependency) read Plate and Flange with a projection error up to about 5 millionths of a model unit, and refused Dome ("projecting an edge onto face 6 failed (a pole on its path)"), the known limit on a sphere's seam into its pole.

## Options and recommendation

- A. The subset reader plus an adapter in the browser, offline conversion for the tiler, and asking writers for UV trim curves.
- B. OpenUSD in WebAssembly: about 1.7 MB Brotli, needs cross-origin isolation, and usd-brep's reader has never been built for WebAssembly.
- C. Offline conversion only.

Recommended (orch-11): A.

## Answer

A, in the front matter.
