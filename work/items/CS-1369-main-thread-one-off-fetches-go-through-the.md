---
id: CS-1369
title: Main-thread one-off fetches go through the fetch layer
kind: work
state: proposed
created: 2026-11-25
project: CS-16
needs: [CS-145, CS-810]
---

> **Proposal.** Source: CS-145's report (the fetch layer), relayed by orch-11 on 2026-11-25. Why now: main-thread one-off fetches bypass the fetch layer's timers and structured failures. Related: CS-88 (one-off engine loads onto Jobs) moved some loads onto Jobs; this item is about the fetch layer, and ion's endpoint stays with CS-150. Size: medium. Decider: owner. Filed 2026-11-25.

## Done when

- layer.json, imagery metadata, the iTwin export, fullDetail, cityLight, ShaderBindings and the decoder WebAssembly go through the fetch layer, each with its timers and structured failures (tested).
- Where CS-88 already moved a load onto Jobs, it keeps that path and gains the fetch layer's timers.

## Note (2026-11-29, from CS-146)

These fetches should also feed and read origin health (CS-146): the globe imagery's own tile fetch and the tileset JSON fetched on the page don't yet.
