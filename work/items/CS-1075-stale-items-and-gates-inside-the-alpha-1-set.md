---
id: CS-1075
title: Stale items and gates inside the alpha.1 set
kind: work
state: dropped
reason: "Dropped on the owner's word, triaging waiting proposals (\"drop all 23\"): partly stale: CS-270 is done and alpha.1's milestones were shaped with clauses on 2026-12-04; what's left overlaps CS-679 (stale records) and CS-680 (triage), and it is main-session tracker work rather than an executor item."
created: 2026-11-22
project: CS-609
---

> **Proposal.** Source: the Fable alpha1-path review (`fable-review-alpha1-path.md`, finding 7), 2026-11-22. Severity: Important. Land before: alpha.1. **Items:** as listed, plus CS-679 and CS-680, which already cover stale records and triage. Decider: owner.

## Done when

- one tracker pass by the main session after the current batch merges (not while items are in flight): close or answer CS-629, check and close CS-412, fold CS-361 and CS-362 into CS-613's merge, reword CS-270, rewrite `touches` by the move's path map, shape the alpha.1 milestones' clauses, and have the owner check and close CS-414, CS-561 and CS-751.
- The finding's evidence in the review is rechecked first, since the code may have moved.
