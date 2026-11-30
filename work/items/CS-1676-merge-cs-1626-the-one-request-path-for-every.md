---
id: CS-1676
title: Merge CS-1626, the one request path for every engine fetch
kind: decision
state: done
created: 2026-11-30
project: CS-191
decider: owner
answer: "A. A. Merge it: It joins the next train and merges if green; CS-1629 starts at the next free slot."
answered_at: 2026-11-30T23:44:21.978Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1626 into main? It builds docs/design/request-path.md (CS-1617, merged): every engine fetch, ion's moved code included, goes through one function that applies the format's inheritance (same origin plus a template's own {s} hosts), credentials scoped by origin, one bounded retry through the host's onAuthFailure hook, no-referrer, and one display rule, so no keyed URL is kept or shown. It adds AuthAnswer, AuthFailure and ScopedFetch to the public API (experimental), refuses ambiguous headers rather than dropping them (Viewer.addTileset with an ion asset's or a resolver's reference), and a planted test per fetch path proves none bypasses it.

Two executor rounds, an Opus security review of each, a merge of main by an Opus agent (20 conflicts, mostly CS-269's ion move, each fetch in the moved code re-routed through the path), and an Opus check of that merge; every Important found was fixed with a test (defineResolver keeps its hook, the hook's answer is checked by Credential's brand, a template without {s} on another host inherits nothing, URL headers stay on their own origin). Your answer 'Keep both' (2026-11-30) is written in: the bare-proxy strip by name list is a stated limit, and layer.json's tile hosts inherit the root's query. Stable IDs for ion tiles change once, as the changesets say. Lab parity, globe, tileset, models and heights matched base; imagery was within its run-to-run spread over five alternating runs a side. Deferred Minors are listed for CS-1564. Merging it lets CS-1629 (virtual-time runs) start, as you ordered.

Rule basis: security. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next train and merges if green; CS-1629 starts at the next free slot.
- B. B. Hold it: Nothing merges; fetches stay on today's paths and CS-1629 waits.

Recommended: A. Merge it. It is the request path's owner the credentials work needed, built as designed, with every review's Importants fixed and its Lab checks clean.

If unanswered by 2026-12-02T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
