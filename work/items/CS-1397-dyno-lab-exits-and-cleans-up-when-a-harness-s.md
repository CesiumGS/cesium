---
id: CS-1397
title: dyno lab exits and cleans up when a harness's run rejects
kind: work
state: planned
created: 2026-11-25
project: CS-199
---

> **Proposal.** Source: CS-654's Lab runs, relayed by orch-11, relayed by orch-11 on 2026-11-25. Why now: `dyno lab` doesn't exit after a harness's run function rejects: lab.mjs's main() has no try/finally, so it prints the page's error and hangs, leaving the browser, the server and the keep-awake behind. It happened twice, and one hang held the gpu lock for the waiter's two-hour limit. On Windows the keep-awake is a PowerShell loop. Size: small. Decider: owner. Filed 2026-11-25.

## Done when

- A rejected harness run closes the browser, the server and the keep-awake, releases its locks and exits non-zero (tested with a harness that rejects).

## Note (2026-12-05, committed)

Committed into CS-485 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
