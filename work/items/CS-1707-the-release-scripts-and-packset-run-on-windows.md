---
id: CS-1707
title: "The release scripts and packSet run on Windows: npm and pnpm spawned without a shell"
kind: work
state: done
created: 2026-12-01
project: CS-615
claimed_by: orch-11-CS-1707
---

**Proposal** (CS-686). Source: CS-1705's executor, 2026-12-01, while fixing the Docs path's spawns. Why now: a host's setup guide tells newcomers to build the packed set themselves (`node scripts/packSet.mjs`), and some of them are on Windows. Rough size: small. Decider: the owner. Filed: 2026-12-01.

## Done when

- `scripts/packSet.mjs` and the release scripts (`scripts/release/stage.mjs`, `record.mjs`, `stageTarballs.mjs`, `version.mjs`) run on Windows: every `npm` or `pnpm` spawn runs as `node <the tool's script>`, or with a shell and fixed arguments, the way CS-1705 fixed `scripts/build/pack.mjs`.
- Tests check the command each builds per platform, through the same injected platform builders CS-1705 uses.
- `node scripts/packSet.mjs` on a fresh Windows clone produces a set that `--verify` passes. Where only macOS can run it, the report says what was read and not run.

Not decided here: whether releases are cut on Windows at all (the release process).

Committed by the owner on 2026-12-02 ("Commit CS-1707").
