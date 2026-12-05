---
id: CS-1819
title: A top-level CHANGES.md for 2.0, gathered from the changesets at each release, as 1.x keeps one
kind: work
state: planned
created: 2026-12-04
project: CS-609
---

> **Source:** the owner, 2026-12-05: "also probably want a toplevel CHANGES.md like 1.x or whatever that file is called". 1.x keeps its release notes in a root CHANGES.md (today the branch's root file is still 1.x's, last entry 1.147). 2.0 records changes as changesets per package (AGENTS.md, "A changeset per change").

## Done when

- At each release, `npm run release:version` also writes 2.0's notes into a top-level CHANGES.md, newest release first, grouped by package, from the changesets that release consumes, in the style of 1.x's file.
- The packages' own CHANGELOG.md files and the top-level file agree, and a test checks that the release record and CHANGES.md name the same changes.
- The release item for alpha.1 (CS-530) produces the first entry.

## Not decided here

- What happens to 1.x's entries in today's root CHANGES.md: kept below 2.0's, moved to a pointer to 1.x's own branch, or removed. It comes to the owner as a decision before the first 2.0 entry is written.
