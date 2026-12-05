---
id: CS-1925
title: "Where do cesium-runtime's ephemerides come from: embedded, a separate optional data package, or the host?"
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "B: separate data package (Recommended): the engine's ephemeris packs as a separate optional data package per runtime release with its own NOTICE, known to the runtime by hash as its default; a host may bind another ephemeris, and every answer names the one it used"
answered_at: 2026-12-05T17:33:55Z
answered_via: question-tool
answered_by: owner
---

> **Source:** CS-1880's design, `docs/design/frames-graph-in-cesium-runtime.md`, relayed by orch-11. Section 11.2. Checked with `hitld rights who` (decider: owner) and `hitld precedent match` (no candidates) on 2026-12-05. Basis: budget, a public commitment and conflicting evidence.

## Question

CS-1824 embeds Earth orientation, leap seconds and the series in cesium-runtime. Ephemerides (DE440's Earth, Moon and Sun, and the Moon's orientation) aren't covered. The engine's own 2000 to 2050 packs are 2.84 MB in all; the full kernels are tens of megabytes (`de440s.bsp` 32.7 MB, Moon orientation 12.9 MB). Are they embedded in the module, shipped beside it, or supplied by the host? The note's sections 4.3 and 5.3.

Two rulings pull different ways:

- **2026-11-08** (`docs/design/reference-data.md`): reference data ships as a separate optional data package with its own NOTICE, not in the main package, so the Apache 2.0 core takes on no third-party data duties; which ephemeris to use is a provider's choice; legal confirms the license reading before shipping. An excerpted NAIF kernel counts as modified, attributed to whoever last changed it. Air-gapped use can't download data at runtime, so the data should be available bundled.
- **2026-12-05** (CS-1824): "embed everything": Earth orientation, leap seconds and the series embedded in the runtime and refreshed each release. It names no ephemeris, but it put in the module data that the 2026-11-08 shape had placed in the separate package.

## Options and recommendation

- **A:** the 2000 to 2050 packs embedded in the module and refreshed each release, like the EOP. The runtime's Apache 2.0 package then carries third-party data and its NOTICE; the packs would be most of the module, paid by every viewer, a globe-only one included; the ephemeris becomes the runtime's choice per release. Legal confirms before the module ships.
- **B (recommended):** the 2026-11-08 shape: the packs as a separate optional data package per runtime release, with its own NOTICE, which the runtime knows by hash as its default. A host may bind another ephemeris instead, and every answer names the ephemeris it used. Analytic stand-ins are embedded and state their accuracy until data arrives. Costs: a second file to host each release; the host fetches it, since the runtime does no I/O; air-gapped hosts ship it themselves. Legal confirms before the data package ships.
- **C:** supplied by the host from its own store, as `@cesium/frames` does today, with any span; the runtime ships no ephemeris data. Each host finds, hosts and refreshes kernels; viewers agree only by chance; no default.

The note recommends B because the 2026-11-08 ruling names ephemerides and CS-1824 doesn't. If "embed everything" was meant to reach ephemerides, A is the answer and the 2026-11-08 shape changes with it.

## Answer

The owner chose B through the question tool on 2026-12-05. The 2026-11-08 ruling (`docs/design/reference-data.md`) stands for ephemerides; CS-1824's "embed everything" covers Earth orientation, leap seconds and the series. Legal confirms the license reading before the data package ships.
