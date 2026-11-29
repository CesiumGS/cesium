---
id: CS-1598
title: "CS-413: what happens after a test draft printed real keys, and where the dev server gets its token"
kind: decision
state: done
created: 2026-11-29
project: CS-199
decider: owner
answer: A
answered_at: 2026-11-29T18:57:53.276Z
answered_via: question-tool
answered_by: owner
---

## Question

Two questions came up in CS-413's fix rounds, both about the ion token in development.

1. One failing draft of CS-413's new dev-server test printed real values from `.env.local` (the ion token and a share key) into its executor's tool output, which went into that session's transcript and to the model API. A check that counted matches without printing them found neither value in the branch, its commits, the reports or the log; only that transcript holds one, on one line. The draft was fixed within the hour, with the values set aside and boolean assertions. Rotate the token?
2. Round 1's own code added two Importants. The dev-server plugin's define overrode the headless runner's "no token" rule, so in a fresh worktree Dyno's dev-server pages got the owner's token even for a run that set it empty, while the run's record said "none". And the `.bench` exclusion checked only the main checkout's `.bench`.

## Options and recommendation

1. A. Leave it: no rotation. B. Rotate the token.
2. A. Drop dev fallback: the dev server's fallback to the main checkout's token goes, and with it the plugin. A worktree's dev server uses only its own env files, which executors copy with `cp -p`. Only Dyno's headless runner reads the main checkout's token, under its own rule (CS-1127), and its `.bench` exclusion matches any ancestor `.bench` folder. B. Fix both in place.

Recommended: A on both.

## Answer

Recorded in the front matter once answered.

The owner answered both in orch-11's session through the question tool, on 2026-11-29: "Leave it" on the first, and "Drop dev fallback (Recommended)" on the second. Fix both in place was passed over.

## What follows

CS-413's round 2 drops the fallback. CS-1599 proposes a guard so a test can't print such a value again.
