---
id: CS-1940
title: Does the default ephemeris package ship as NAIF SPK and PCK excerpts instead of cesium-chebyshev-pack files?
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "A: SPK/PCK excerpts (Recommended): the default ephemeris package is SPK and binary PCK excerpts, read by CS-1928's readers, with provenance in DAF's comment area"
answered_at: 2026-12-05T21:06:11Z
answered_via: question-tool
answered_by: owner
---

> **Source:** the owner, 2026-12-05, asked: "are there any other places in our overall design where we've reinvented something that an open standard would apply to and replace/make better?" A survey of the design notes found this case, and the owner asked for it to be filed. Basis: public commitment (a format others will read). Not yet checked with `hitld rights who` or `hitld precedent match`.

## Question

CS-1925 B makes the engine's ephemeris packs the default data package for each cesium-runtime release. The packs are our own binary format: `cesium-chebyshev-pack/1` (`packages/frames/src/ephemeris/pack.ts`), with the magic "CPK1", a JSON manifest (the source kernel, its SHA-256 and the span), then float64 type-2 Chebyshev records copied out of NAIF kernels. The 2026-11-05 plan (`docs/superpowers/plans/2026-11-05-frames-1-time-ephemerides.md`) said "Packs are never distributed"; CS-1925 changes that. Meanwhile CS-1928 ports the DAF, SPK and PCK readers into the runtime, because a host may bind another ephemeris, and such a host's ephemeris comes as NAIF kernels. Should the default package be NAIF-format excerpts too, so the runtime has one reader?

## Options and recommendation

- **A (recommended):** the default package is SPK and binary PCK excerpts of DE440 and the lunar orientation kernel, for the same span, read by CS-1928's readers. Provenance (source, SHA-256, span, "derived") goes in DAF's comment area, which NAIF's tools read. Outside tools (SPICE, jplephem, Skyfield, Astropy) can check the package. The license duty is unchanged: an excerpt is a modified kernel either way (`docs/design/reference-data.md`). Costs: the excerpts must be written, with NAIF's `spkmerge` for the SPK or a DAF writer of our own; whether a NAIF tool excerpts a binary PCK hasn't been checked. Size is expected to stay near today's 2.84 MB (the same records plus DAF's 1 KiB headers), not measured.
- **B:** keep `cesium-chebyshev-pack/1` as the default package's format. The runtime carries two readers for the same records, and nothing outside reads the package.
- **C:** ship both: packs as the default, with SPK/PCK excerpts beside them for outside tools. Two formats to publish per release.

## Answer

The owner chose A through the question tool on 2026-12-05. CS-1928 reads the default package with the same readers as a host's kernels; how the excerpts are written (NAIF's tools or a DAF writer of our own) is CS-1928's to find, including the binary PCK.
