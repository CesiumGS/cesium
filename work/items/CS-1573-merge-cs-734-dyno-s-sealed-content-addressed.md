---
id: CS-1573
title: Merge CS-734, Dyno's sealed, content-addressed results store, local first
kind: decision
state: done
created: 2026-11-29
project: CS-389
decider: owner
answer: "A. A. Merge it: It joins the next merge train, and the Minors follow as their own item."
answered_at: 2026-11-29T17:24:45.683Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-734 into main? Dyno's benchmark results get a sealed, content-addressed store, local first: each run is written once into blobs named by their hash, through an outbox, and is never rewritten. The store sits inside the folder you chose for results (BENCH_RESULTS) or under ~/.cesium-bench by default. Triage is saved as events, so a stale page can no longer overwrite newer triage: a stale post is answered with the entries it skipped, and the page says what wasn't saved. Old results folders are still read. The dev server serves run files only by a stamped run ID, and refuses names outside the results folder, symlinks out of it, and the store's raw blobs. This is bench tooling, not a published package.

Three reviews and three fix rounds. The first review's two Importants were fixed: the store's place escaped the chosen folder, and saving whole triage objects let a stale view win. The scoped check of the last round (the merge with CS-1410's busy-machine verdicts) found no Important. It confirmed the merge keeps both sides, and that serving refuses traversal, encoded separators and symlinks out of the folder. Its three Minors are filed as a follow-up: on macOS's case-insensitive disk the blob exclusion is matched by case, which is defense in depth only since the same data is already reachable through the store; the exclusion test checks the predicate, not the handler; and one comment misstates how an equal timestamp is handled. Gates: a related run of 480 files on the branch. This merge files a decision rather than merging on green (CS-1567) because it serves files from disk to a browser.

Rule basis: security. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next merge train, and the Minors follow as their own item.
- B. B. Hold it: Nothing merges, and Dyno keeps writing results as loose files.

Recommended: A. Merge it. Every Important is fixed and checked, serving is refused outside the folder by name, lexical prefix and real path, and the Minors are defense in depth.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
