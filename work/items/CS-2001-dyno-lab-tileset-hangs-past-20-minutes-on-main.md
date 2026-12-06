---
id: CS-2001
title: dyno lab tileset and instances hang past 20 minutes on main, with no result file
kind: work
state: proposed
created: 2026-12-05
project: CS-195
---

> **Proposed.** Source: orch-11's Lab runs, 2026-12-05. Why now: every rendering merge's Lab check has to leave the tileset and instances suites out until it's fixed; it was left out of CS-218's and CS-1511's checks. Unblocks: tileset parity checks on rendering merges again. Decider: owner. Filed 2026-12-05.

`dyno lab tileset` hung past 20 minutes on main at 376f1ad559, and on CS-218's branch alike, with no result file; the 20-minute cap stopped it. The parity suite hung once the same way on 84226572db, during CS-1645's Lab, and `dyno lab instances` hung the same way on 2061806ddf, during CS-1511's Lab (orch-11, 2026-12-05).

## Done when

- The cause of each hang is found and fixed (one cause or several), and `dyno lab tileset` and `dyno lab instances` each finish with a result on main.
- A hung suite writes a result that says it hung and where, rather than no file.
- Until then, the tileset and instances suites are left out of Lab checks for merges, and the dyno skill says so.
