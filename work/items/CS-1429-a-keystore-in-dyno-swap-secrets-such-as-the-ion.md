---
id: CS-1429
title: "A keystore in Dyno: swap secrets such as the ion token from its UI, stored in the OS keystore"
kind: work
state: proposed
created: 2026-11-25
project: CS-389
needs: [CS-413]
---

> **Proposal (the owner, 2026-11-25).** "i'll be swapping that key frequently, so seems like .env.local is the right place for it, no? and maybe eventually a keystore for dyno so i can swap things around in the UI?" Today the ion token lives in the main checkout's `.env.local`, which worktrees read (CS-413). Size: medium. Decider: owner. Filed 2026-11-25.

## Done when

- Dyno has a keystore page where the owner adds, swaps and removes named secrets (the ion token first). Values are stored in the OS keystore (Keychain on macOS) through Dyno's local server, never in the repository, a result, a log or the page after saving. The page shows only a name, a fingerprint and when the secret was set.
- Headless runs and the dev server read a secret from the keystore first, then `.env.local`, and say which source they used without printing the value.
- A canary test shows no saved value appears in any output, log, result, screenshot or build.

## Note (2026-12-05, held)

Kept as a proposal on the owner's word ("Hold it"): tokens stay in .env.local and the session paste for now.
