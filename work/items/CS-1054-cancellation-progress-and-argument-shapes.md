---
id: CS-1054
title: Cancellation, progress and argument shapes differ between like calls
kind: work
state: dropped
reason: "Dropped on the owner's word, triaging waiting proposals (\"drop all 23\"): its done-when is CS-432 (the API's shape checked: cancelling, async and errors) done as a table, so it overlaps CS-432 and could fold into it; the fixes change public signatures."
created: 2026-11-22
project: CS-437
---

> **Proposal.** Source: the Fable api review (`fable-review-api.md`, finding F9), 2026-11-22. Severity: Important. Land before: beta.1. Decider: owner.

## Done when

- CS-432 runs as a table: every public function that returns a promise, with its signal, progress, options type and failure. Fix by rule.
- The finding's evidence in the review is rechecked first, since the code may have moved.
