---
id: CS-1622
title: Merge CS-413, where Dyno's headless runner gets the ion token (the dev server's fallback dropped)
kind: decision
state: done
created: 2026-11-29
project: CS-389
decider: owner
answer: "A. A. Merge it: It joins the next merge train."
rationale: and file empty = none
answered_at: 2026-11-30T03:48:41.824Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-413 into main? Dyno's headless runner reads the ion token from the worktree's own env files, then the main checkout's, then the token remembered in Dyno or the Keychain; an empty VITE_ION_TOKEN in the environment skips the main checkout; every Dyno dev-server page gets no token, enforced by a last plugin; Dyno's frozen trees and snapshots under any .bench folder never get the main checkout's token. Your 'Drop dev fallback' removed the interactive dev server's fallback: a worktree's dev server uses only its own env files. It changes the dyno skill's line on tokens (.claude/skills/dyno/SKILL.md:36, an owner path). One thing to know: VITE_ION_TOKEN= empty does not mean 'no token' on a machine with a remembered token or Keychain item; making it stop the whole chain would be a small separate item, your call.

Three rounds. The first fix round's own code added two Importants (the dev plugin overrode the runner's no-token rule; the .bench exclusion checked only the main checkout); your 'Drop dev fallback' removed the class. The last check found no Important; I fixed its one secret-routing Minor on the branch (the last plugin's config hook takes order post, so a later order-post plugin can't run after it). Tests set aside every VITE_ variable and assert with booleans only. Earlier, one draft test printed real values into an executor's transcript; you chose 'Leave it' (no rotation).

Rule basis: security. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next merge train.
- B. B. Hold it: Nothing merges; the runner keeps today's token order.

Recommended: A. Merge it. Every Important is fixed, no path from the main checkout reaches a dev server, build or frozen tree, and the tests can't print a value.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
