---
id: CS-1229
title: The Moon map's worker takes a workerUrl-style URL too
kind: work
state: proposed
created: 2026-11-24
project: CS-199
needs: [CS-363]
---

> **Proposal.** Source: CS-363's executor (packaging for pages without a build step), relayed by orch-11 (2026-11-24). Why now: CS-363 adds `Engine.create({ workerUrl })` for content workers only, so pages without a build step still can't host these two. Size: small. Decider: owner. Filed 2026-11-24.

## Done when

- The Moon map's worker loads from a URL the host can set, the same way as `workerUrl`, with a test on a page without a build step.
- The Slang compiler's worker goes with the page-loaded compiler (CS-1403), not here.

## Note (2026-11-29, the WGSL restructure)

Rescoped by the WGSL restructure on 2026-11-29 (CS-1458, docs/design/wgsl-input.md §12): the Moon map's worker only.
