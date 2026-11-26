---
id: CS-1430
title: CS-569's placeholder-sun notice moves to SupportNotices.limit
kind: work
state: proposed
created: 2026-11-25
project: CS-8
needs: [CS-507, CS-569]
---

> **Proposal.** Source: CS-507's report (silent fallbacks become support notices), relayed by orch-11 on 2026-11-25. Why now: CS-569's placeholder-sun notice predates CS-507's SupportNotices. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- CS-569's placeholder-sun notice goes through `SupportNotices.limit`: it warns once, and throws under strict mode, like the other limits (tested).
