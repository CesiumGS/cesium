---
id: CS-1368
title: Registered decoders' replies carry a structured failure
kind: work
state: proposed
created: 2026-11-25
project: CS-16
needs: [CS-145]
---

> **Proposal.** Source: CS-145's review (the fetch layer), relayed by orch-11 on 2026-11-25. Why now: `WorkerDecoders.run` (`io/workerDecoders.ts`) replies without a structured failure, so a decoder's request timeout reaches Jobs as a plain Error. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- Registered decoders' replies carry the fetch layer's structured failure, and Jobs sees a timeout as one (tested).
