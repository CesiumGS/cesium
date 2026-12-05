---
id: CS-1099
title: Example captures without the host's warning banner
kind: work
state: planned
created: 2026-11-23
project: CS-389
needs: [CS-394]
---

> **Proposal.** Source: CS-395's executor (2026-11-23). Why: the host's "Frames data didn't load" banner shows in every example capture, so reference images and sweeps include it. Size: small. Decider: owner. Filed 2026-11-23.

## Done when

- Example captures run with the frames data loaded, or with the banner hidden for capture only, and say which.
- A capture test fails if the banner appears in a reference image.

## Note (2026-12-05, committed)

Committed into CS-479 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
