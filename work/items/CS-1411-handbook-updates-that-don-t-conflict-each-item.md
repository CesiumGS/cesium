---
id: CS-1411
title: "Handbook updates that don't conflict: each item's update in its own fragment, assembled at build time"
kind: work
state: planned
created: 2026-11-25
project: CS-389
---

> **Committed by the owner (2026-11-25), through "Yes, merges first".** The Work tab showed 43 items done on branches and not on main, 27 of them with approved merge decisions waiting up to 43 hours. The commonest reason a branch stops applying is a conflict in a handbook tab: every feature updates its tab's prose, "checked" date and status in the same file (`handbook/src/tabs/*.tsx`), so any two branches that touch one tab conflict, and each needs a round to merge main back in.

## Done when

- A branch updates the handbook without editing a file another branch also edits. For example, each tab's sections, or each item's update, live in their own fragment files, which the tab assembles at build time. A tab's "checked" date and status are derived from its fragments, not typed into one shared line.
- Every existing tab is moved over, and the built handbook is unchanged (compared byte for byte, or by its rendered text).
- A test plays two branches that each update the same tab and merges them with `git merge`, with no conflict.
- `handbook/DESIGN.md` and the AGENTS.md handbook rules say how a feature adds its update.
