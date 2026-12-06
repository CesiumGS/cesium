---
id: CS-1972
title: Legal confirms ANISE's MPL-2.0 license for cesium-runtime's shipped module and C library before a release ships them
kind: external
state: dropped
reason: "The owner, 2026-12-05: 'actually no, let's stay away from any MPL code'. ANISE isn't used."
created: 2026-12-05
project: CS-1648
waiting_on: Legal
---

## Waiting on

Legal's reading of the Mozilla Public License 2.0 for ANISE (nyx-space's Rust crate for SPICE kernels), compiled into cesium-runtime's WebAssembly module and C library, which are otherwise Apache 2.0. MPL 2.0 is file-level copyleft: ANISE's own files, and any changes to them, stay MPL with their source available to recipients; the rest of the module keeps its license. Legal confirms what the release must carry (the notice, a pointer to ANISE's source at the pinned version, any patched files published) and whether downstream hosts that ship the module take on anything beyond that.

> **Source:** The owner, 2026-12-05: "for the ANISE thing, let's use it and leave an outside wait item to check with legal before we'd publish a release".

## Done when

- Legal's answer is recorded here with its date, and what a release must carry for ANISE is written into CS-1958's notices.
- No release that ships the runtime's module or C library with ANISE in it goes out before this is done.

## Dropped (2026-12-05)

The owner, 2026-12-05, a few minutes later: "actually no, let's stay away from any MPL code". ANISE isn't used, so there is nothing for legal to read here.
