---
id: CS-1484
title: Merge CS-914, OpenUSD in WebAssembly as a test oracle for the USD source
kind: decision
state: done
created: 2026-11-27
project: CS-191
decider: owner
answer: "A. A. Merge it: It joins the next batch; the oracle runs on demand with OPENUSD_ORACLE=1."
answered_at: 2026-11-28T15:51:16.953Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-914 into main? A test-only oracle runs OpenUSD (built to WebAssembly from the setup store, pinned by tag, commit and checksum) against the engine's USD source on six samples and a set of hostile files, and requires no difference where OpenUSD is right; the oracle tests run only when OPENUSD_ORACLE is set.

Test-only: changes in spikes/, test/ and docs; no package file, no dependency, nothing shipped. Licensing: nothing vendored or downloaded; the build links the store's shallow clone of OpenUSD v26.11.1 (commit 96c19891), with its license (Tomorrow Open Source Technology License 1.0, Apache 2.0 with another trademarks section) and checksums recorded in the store's SOURCES.md, and the oracle's own sha256 now recorded and checked at load. Tests make no network calls. On the six samples no difference is allowed across facts, prim paths, types, authored schemas and errors; on hostile files every verdict goes through one predicate (limitCanExplain), the two cases where OpenUSD is right are pinned, and the test now fails as 'machine too loaded to compare' rather than passing with nothing compared. A last pass gated the oracle tests behind OPENUSD_ORACLE (and an npm script), so plain npm test and every merge batch no longer start two 2 GiB OpenUSD children. Reviews: two rounds closed their Importants; a scoped Opus check today found none. Its decision was lost in an orchestrator restart on 2026-11-24. Changeset empty. Checked by the orchestrator on the replay de3db99695. Under your batch rule, the full suite runs once on the batch before any merge.

Rule basis: security. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next batch; the oracle runs on demand with OPENUSD_ORACLE=1.
- B. B. Hold it: Nothing merges; the USD source has no OpenUSD comparison on main.

Recommended: A. Merge it. Test-only, licensed and pinned, and its checks found no Important.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
