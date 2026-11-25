---
id: CS-1398
title: Examples import the public API by package name, not by path into package sources
kind: work
state: proposed
created: 2026-11-25
project: CS-437
---

> **Proposal.** Source: CS-433's report (promotions and demotions), relayed by orch-11 on 2026-11-25. Why now: 127 example files import by path into package sources (86 in the frames explorer); AGENTS.md says examples use the public API only. CS-431's and CS-433's tests both read example imports and could share one detector. Size: medium. Decider: owner. Filed 2026-11-25.

## Done when

- Examples import the public API by package name, never by a path into a package's src/. A test ratchets the count of path imports down to zero, sharing one detector with CS-431's layer test.
