---
id: CS-1548
title: Merge CS-1496, registry tests that read each branch's rows from a fragment of its own
kind: decision
state: done
created: 2026-11-29
project: CS-199
decider: owner
answer: "A. A. Merge it: It joins the next merge train; from then on a branch adds its registry rows as a fragment."
answered_at: 2026-11-29T16:39:05.047Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-1496 into main? The four registry tests (threadProtocol, handbookData, layerKnowledge, apiMoves) read their rows from fragment files under test/registry/, one per item or module, assembled when the test runs; the thread protocol's rows leave packages/core/src/thread/protocol.ts, which keeps its kinds and checks. A branch adds its own fragment and never edits a shared table, so sibling merges stop sending branches back for rounds that change nothing real.

Started past your pause at your word in orch-11. The rows moved byte for byte (dumped before and after: the handbook's rows identical; 1000 protocol rows and 1202 member rows the same set), and a test merges two branches that each add a fragment, in both orders, with no conflict. Its review found no Important; two rounds fixed its Minors: the loader throws on a file that isn't .ts, a subfolder or a missing folder (ignoring dotfiles such as Finder's .DS_Store), an unknown move list throws, and the Compare tab's banner is right. A merge round moved the rows main added since (CS-1206, CS-28 and others) into fragments, with the same set before and after. Follow-up filed: CS-1519 (importBoundary's tables). Checked by the orchestrator on the replay (a squash onto main).

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next merge train; from then on a branch adds its registry rows as a fragment.
- B. B. Hold it: Nothing merges, and sibling merges keep conflicting in the four shared tables.

Recommended: A. Merge it. It ends the conflicts that sent CS-556 and CS-507 back for rounds, and its rows moved unchanged.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
