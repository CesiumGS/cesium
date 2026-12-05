---
id: CS-1040
title: Wall-clock assertions in the unit suite fail under load and train reruns
kind: work
state: dropped
reason: "Dropped on the owner's word, triaging waiting proposals (\"drop all 23\"): a duplicate of CS-1490 (the remaining wall-clock limits in tests become counted bounds, planned under CS-1646), with the specific files already covered by CS-1507, CS-1508, CS-1509, CS-1570 and others; recommend dropping it in favor of CS-1490."
created: 2026-11-22
project: CS-199
---

> **Proposal.** Source: the Fable evidence review (`fable-review-evidence.md`, finding 14), 2026-11-22. Severity: Minor. Land before: beta.1. **Items:** CS-928, CS-948. Decider: owner.

## Done when

- Replace time limits with operation counts or complexity checks (calls made, nodes visited). Where time is the claim, measure it in Dyno.
- The finding's evidence in the review is rechecked first, since the code may have moved.
