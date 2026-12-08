---
id: CS-1326
title: Text shaping and label candidates as runtime jobs
kind: work
state: done
created: 2026-11-24
project: CS-190
needs: [CS-1324, CS-1435]
claimed_by: orch-11-CS-1326
---

> **Proposal.** Source: CS-258's plan (`docs/superpowers/plans/2026-11-24-vector-drawing.md`, section 3.11, its item RS), on CS-258's branch until it merges; the design is `docs/design/vector-drawing.md`. Relayed by orch-11 on 2026-11-24. Why now: labels wait on the runtime (Q2), and shaping is its first CPU job; the owner chose the licenses (Q7: "OFL font, permissive crate (Recommended)"). Size: medium. Decider: owner. Filed 2026-11-24.

## Done when

- Text shaping and candidate positions run as runtime jobs on the CPU (CS-1137), with a font under the SIL Open Font License and a Rust shaping crate under a permissive license such as MIT or Apache-2.0, writing `glyphRun` rows: per label its anchor, feature key, candidates and, along a line, its window of up to 16 simplified vertices; per glyph its glyph, offset and advance.
- Before either is added, each is checked for license, maintenance and security, and the report names both for the owner's review.
- The font's glyph outlines go into the glyph table the drawing side reads (the design's section 3.2).
- Tested on fixtures in the runtime's crate and through the WebAssembly package in 2.0.

Planned on 2026-11-29 for CS-1650 (cesium-runtime prepares vector content, alpha.1), on the owner's word.

Needs CS-1435 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: The shaping crate and its WebAssembly package follow the workspace layout and layering check CS-1435 sets, or the crate moves later.

## The crate review (CS-1792), 2026-12-05

The full record is `cesium-runtime/crates/text/README.md`, "The outside pieces"; `cesium-runtime/crates/text/tests/supply.rs` holds the lock to it. In short:

- harfrust 0.16.2 (MIT), pinned with `=`, default features off and `std` alone. Its `wasm` feature (wasmi, which runs shaper code a font carries) is off and must stay off; the test fails if wasmi, or `icu`'s or `libm`'s crates, enter the lock.
- Eleven crates reach the module: harfrust, read-fonts, font-types, bytemuck, smallvec, yoke, stable_deref_trait, zerofrom, foldhash, bitflags and once_cell. Eight more are build-time macros only (bytemuck_derive, yoke-derive, zerofrom-derive, synstructure, syn, quote, proc-macro2, unicode-ident). Every license is permissive (MIT, Apache-2.0, Zlib or Unicode-3.0), and every crate in the module builds for wasm32.
- Unsafe code on the untrusted-font path: none in harfrust or read-fonts (both forbid it); font-types has 4 sites (an unchecked header cast after a length check, and bytemuck impls); bytemuck, smallvec (with `union`), yoke and stable_deref_trait have many, and read-fonts reaches them while parsing. once_cell is built but not called with `std`.
- Advisories: no `cargo audit` has been run, and no advisory database is on this machine. The IDs are recalled, not looked up: smallvec's RUSTSEC-2018-0003, -2019-0009, -2019-0012 and -2021-0003 and once_cell's RUSTSEC-2019-0017, all fixed far below the locked versions. "None known" for the rest isn't a clean audit.
- Fuzzing: read-fonts is in OSS-Fuzz (its source cites OSS-Fuzz cases); harfrust fuzzes shaping and keeps ClusterFuzz cases; for the rest, unknown.
- The glyph table's memory is bounded, not its time: at most 2²² curves and 2²³ outline points per job, refused by name past either. Its real work bound is the glyph count × 10⁶ PostScript charstring operations (read-fonts' per-glyph limit, which a subroutine tree that draws nothing can spend), and a variable composite glyph may draw 2,048 references × 65,536 points before the cap can stop it. Neither job checks the abort signal; the worker watchdog (30 s) is the backstop.
- Caps since the second review: at most 2¹⁶ labels and 2²⁰ glyphs per label job, and 256 MiB per result packet. Peak module memory, measured: 290.5 MiB for a glyph table at the curve cap, 105.4 MiB for a label job at its caps, plus the input packet.

## Questions for the owner

Each is the owner's (`hitld rights who`), and no precedent matches. The full options are in `cesium-runtime/crates/text/README.md`, "Questions for the owner".

1. **Size.** The module grows from 84,435 to 1,023,564 bytes, and each job type compiles all of it. A, one module, as now (no build cost; about 1 MB per job type in every worker). B, the text jobs in a module of their own, loaded on first use (a second build target and asset; the other job types go back to about 84 KB). C, a Dyno size and start-time budget alone (the size stays). Recommended: B, with C's budget for both modules before alpha.1.
2. **The font.** A, ship no default font; the committed Latin subset stays as a test fixture, as an exception to the rule against committing downloaded data (costs the exception; a viewer must pass a font). B, ship this subset as the default (about 29 KB, a public commitment, Latin only). C, remove the binary and make it in the setup store (a download in setup; the tests need the store, so a fresh clone no longer tests with one command). Each of A and B first remakes the subset from a pinned source with its license fields kept. Recommended: A.
3. **Trust.** Merging harfrust and its tree (CS-1792), with advisories not yet checked by a tool. A, merge now and run `cargo audit` as a follow-up (an advisory could be unknown meanwhile; the engine runs no text job yet). B, hold the merge until an audit runs (CS-1328 and CS-1327 wait on a new tool). Recommended: A, with the audit done before any engine path runs a text job.
4. **An advisory check in CI (new).** `cargo audit` or `cargo deny` in cesium-runtime's CI: a new tool and a CI change. A, `cargo deny`, pinned (advisories, licenses, bans and sources; a new tool, a `deny.toml`, a RustSec fetch per run). B, `cargo audit`, pinned (advisories only). C, neither (review by hand, held by `tests/supply.rs`; later advisories go unseen). Recommended: A.

## Follow-up for the main session to file

- Kind work, project CS-190: "The glyph table for requested glyphs only". Build the glyph table only for the glyph ids a request names (a label job's `glyph_id`), so its work is bounded by the request rather than the font's 65,535 glyphs × 10⁶ charstring operations, and a large CJK font no longer passes the 2²² curve cap. The alternative is an operation budget across a job in read-fonts, upstream, which bounds the time but not the CJK limit. Needs CS-1326.

## Owner's answer on size, 2026-12-07

Question 1 above (Size), answered in session by CS-2004's question to the owner: "A: one module, all scripts (Recommended)". The text jobs merge into the one runtime module and keep every script's shaping: no second module and no complex-script cut. CS-1326 merges together with CS-2004 (what makes cesium-runtime's module about 1 MB), after CS-2004's code review.
