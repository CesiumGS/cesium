---
id: CS-2011
title: Vite's dev server answers the styling runtime's scale job URL, which ends in .wasm, with a 500
kind: work
state: proposed
created: 2026-12-07
project: CS-1648
---

> **Proposed.** Source: CS-2004's executor, relayed by orch-11 on 2026-12-07. Why now: the styling runtime's scale job can't load on a dev server, which hides the path in local work and in examples. Unblocks: the styling runtime on `npm run dev` and the Dyno dev server. Decider: owner. Filed 2026-12-07.

## Done when

- A request for the scale job's module URL, which ends in `.wasm`, gets the module from Vite's dev server instead of a 500.
- A test loads the job through the dev server's path, and fails without the fix.
- The fix sits in the dev server's configuration or in how the URL is formed, never in the runtime folder, which moves to its own repository (CS-2008).
