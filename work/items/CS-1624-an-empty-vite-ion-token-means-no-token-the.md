---
id: CS-1624
title: "An empty VITE_ION_TOKEN means no token: the headless runner then skips the remembered token and the Keychain too"
kind: work
state: planned
created: 2026-11-29
project: CS-199
needs: [CS-413]
---

> **Planned** by the owner on 2026-11-30, answering CS-1622 (merge CS-413): "Merge, and file empty = none".

After CS-413, an empty `VITE_ION_TOKEN` in the environment skips only the main checkout's env files. On a machine with a token remembered in Dyno or a Keychain item, the headless runner still finds one, so a run that sets it empty to mean "no token" still gets the owner's token.

## Done when

- `VITE_ION_TOKEN` set and empty, in the environment or the worktree's env files, means no token: the headless runner reads neither the main checkout, nor the remembered token, nor the Keychain, and the run's record says "none, set empty".
- An unset `VITE_ION_TOKEN` keeps today's order.
- Tests cover both with fake stores and a fake Keychain, asserting with booleans only, never a value; the dyno skill's token line says the same.
