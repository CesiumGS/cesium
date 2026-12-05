---
id: CS-1375
title: Build CS-1293's crack fix within the 176-byte draw record, or measure the growth first
kind: work
state: dropped
reason: "Dropped on the owner's word, triaging waiting proposals (\"drop all 23\"): duplicate: CS-1293 chose watertight seams (C), and CS-1734 (planned, in CS-1639) already has 'the record goes back to 176 bytes, or its growth is measured in Dyno' in its done-when. Drop."
created: 2026-11-25
project: CS-17
needs: [CS-1293]
---

> **Proposal.** Source: CS-1292's review, relayed by orch-11 on 2026-11-25. Why now: the spike grew every draw record from 176 to 192 bytes, and that growth was never measured. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- CS-1293's chosen fix is built within today's 176-byte draw record, or the growth to 192 bytes is measured first in Dyno and the cost reported, cited by run ID.
